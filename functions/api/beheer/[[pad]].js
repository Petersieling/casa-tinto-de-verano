import { db, json, veilig, vandaag, tekst, getal, overlapt, agendaSleutel, Melding, adresBlok, nieuweCode, factuurLink } from "../../../src/lib.js";
import { maakGastmail } from "../../../src/gastmail.js";
import { zorgVoorLinks, dagelijks, linkVoor } from "../../../src/registratie.js";
import { isDatum, nachten, naarTijd, naarIso, AANBETALING, RESTANT_DAGEN, BORG_TERUG_DAGEN, KWH_PRIJS, kwhInbegrepen, BTW_TARIEF, btwDeel, MAX_PERSONEN, HOND_TOESLAG } from "../../../src/prijzen.js";

// Korting bij een boeking: een bedrag in euro's en een korte omschrijving voor op de factuur. Leeg of 0 = geen korting.
function leesKorting(b) {
  const bedrag = Math.round(Math.max(0, +b.korting || 0) * 100) / 100;
  if (!bedrag) return { bedrag: 0, omschrijving: "" };
  if (bedrag > (+b.huur || 0)) throw new Melding("De korting gaat van de huur af en kan niet hoger zijn dan de huur.");
  return { bedrag, omschrijving: tekst(b.korting_omschrijving, 80) };
}

// Beheer-API: boekingen, blokkades, klanten, facturen en instellingen. Alleen bereikbaar na inloggen.
const INSTELLINGEN = ["afzender_naam", "afzender_adres", "afzender_email", "afzender_telefoon", "afzender_nummer", "iban", "iban_naam", "btw_regel", "betaal_tekst", "btw_regel_en", "btw_regel_iva", "btw_regel_iva_en", "betaal_tekst_en", "verblijf_adres"];
const datumEn = (iso) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
const datumNl = (iso) => new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));

// Volwassenen en kinderen uit het formulier; het totaal wordt het aantal personen.
function leesGezelschap(b) {
  const heeft = (v) => v !== "" && v != null;
  const volwassenen = heeft(b.volwassenen) ? Math.max(0, Math.trunc(+b.volwassenen) || 0) : null;
  const kinderen = heeft(b.kinderen) ? Math.max(0, Math.trunc(+b.kinderen) || 0) : null;
  const personen = volwassenen == null && kinderen == null ? Math.trunc(+b.personen) || null : (volwassenen || 0) + (kinderen || 0);
  if (personen > MAX_PERSONEN) throw new Melding(`Het penthouse is voor maximaal ${MAX_PERSONEN} personen (volwassenen en kinderen samen).`);
  return { volwassenen, kinderen, personen, leeftijden: tekst(b.leeftijden, 60) };
}

function leesPeriode(b) {
  if (!isDatum(b.aankomst) || !isDatum(b.vertrek)) throw new Melding("Vul een aankomst- en vertrekdatum in als dag-maand-jaar, bijvoorbeeld 04-07-2027.");
  if (nachten(b.aankomst, b.vertrek) < 1) throw new Melding("De vertrekdatum moet na de aankomstdatum liggen.");
}

// Volgend factuurnummer in de doorlopende reeks van dit jaar, bijvoorbeeld 2026-004.
async function volgendNummer(d, datum) {
  const jaar = datum.slice(0, 4);
  const laatste = await d.prepare("SELECT nummer FROM facturen WHERE nummer LIKE ? ORDER BY nummer DESC LIMIT 1").bind(jaar + "-%").first();
  return `${jaar}-${String((laatste ? +laatste.nummer.slice(5) : 0) + 1).padStart(3, "0")}`;
}

async function klantVoor(d, boeking) {
  if (boeking.klant_id) return boeking.klant_id;
  if (boeking.email) {
    const k = await d.prepare("SELECT id, adres FROM klanten WHERE lower(email) = lower(?)").bind(boeking.email).first();
    if (k) {
      // Bekende klant zonder adres: het adres uit de aanvraag overnemen.
      if (!k.adres && adresBlok(boeking)) await d.prepare("UPDATE klanten SET adres = ? WHERE id = ?").bind(adresBlok(boeking), k.id).run();
      return k.id;
    }
  }
  const r = await d.prepare("INSERT INTO klanten (naam, email, telefoon, adres, aangemaakt) VALUES (?, ?, ?, ?, ?)")
    .bind(boeking.naam || "Onbekende gast", boeking.email || "", boeking.telefoon || "", adresBlok(boeking), new Date().toISOString()).run();
  return r.meta.last_row_id;
}

export const onRequest = veilig(async ({ request, env, params, waitUntil }) => {
  const d = await db(env);
  const m = request.method;
  const [deel, idTekst, actie] = Array.isArray(params.pad) ? params.pad : [params.pad];
  const id = Math.trunc(+idTekst) || 0;
  const b = m === "POST" || m === "PUT" ? await request.json().catch(() => ({})) : {};

  // ---- Alles in één keer ophalen ----
  if (deel === "overzicht" && m === "GET") {
    await zorgVoorLinks(d);
    // Elke factuur krijgt een persoonlijke link voor de gast.
    for (const { id: fid } of (await d.prepare("SELECT id FROM facturen WHERE token IS NULL").all()).results)
      await d.prepare("UPDATE facturen SET token = ? WHERE id = ? AND token IS NULL").bind(nieuweCode(), fid).run();
    if (waitUntil) waitUntil(dagelijks(env, d));
    const [bo, kl, fa, ins, gb, rg] = await d.batch([
      d.prepare("SELECT * FROM boekingen ORDER BY aankomst"),
      d.prepare("SELECT * FROM klanten ORDER BY naam COLLATE NOCASE"),
      d.prepare("SELECT * FROM facturen ORDER BY id DESC"),
      d.prepare("SELECT * FROM instellingen"),
      d.prepare("SELECT * FROM gastenboek ORDER BY id DESC"),
      d.prepare("SELECT boeking_id, token, ingevuld, herinnerd1, herinnerd2, ses_doorgegeven FROM registraties")
    ]);
    const u = new URL(request.url);
    return json({
      vandaag: vandaag(),
      boekingen: bo.results,
      klanten: kl.results,
      gastenboek: gb.results,
      registraties: Object.fromEntries(rg.results.map((r) => [r.boeking_id, { ...r, link: linkVoor(r.token, (bo.results.find((x) => x.id === r.boeking_id) || {}).taal) }])),
      facturen: fa.results.map((f) => { const g = JSON.parse(f.gegevens || "{}"); return { ...f, gegevens: g, link: f.token ? factuurLink(f.token, g.taal) : "" }; }),
      instellingen: Object.fromEntries(ins.results.map((r) => [r.sleutel, r.waarde])),
      agendaUrl: `${u.origin}/api/agenda?sleutel=${await agendaSleutel(env)}`,
      // Versturen vanuit het beheer kan pas als het domein bij Resend is gekoppeld en MAIL_VAN is ingesteld.
      mailVersturen: !!(env.RESEND_API_KEY && env.MAIL_VAN)
    });
  }

  // ---- Gastgegevens van één boeking (voor SES.Hospedajes) ----
  if (deel === "registratie" && id && m === "GET") {
    const r = await d.prepare("SELECT gegevens, ingevuld FROM registraties WHERE boeking_id = ?").bind(id).first();
    return json({ ingevuld: r?.ingevuld || null, gegevens: r?.gegevens ? JSON.parse(r.gegevens) : null });
  }

  // Bijhouden dat de gegevens in SES.Hospedajes zijn gezet (of dat weer ongedaan maken)
  if (deel === "registratie" && id && actie === "ses" && m === "POST") {
    const op = b.doorgegeven ? vandaag() : null;
    const r = await d.prepare("UPDATE registraties SET ses_doorgegeven = ? WHERE boeking_id = ?").bind(op, id).run();
    if (!r.meta.changes) throw new Melding("Deze boeking heeft geen gastregistratie.");
    return json({ ok: true, ses_doorgegeven: op });
  }

  // ---- Mail aan een gast versturen ----
  if (deel === "mail" && m === "POST") {
    if (!env.RESEND_API_KEY || !env.MAIL_VAN) throw new Melding("Versturen vanuit het beheer is nog niet ingesteld.");
    const aan = tekst(b.aan, 200), onderwerp = tekst(b.onderwerp, 200), inhoud = String(b.tekst || "").slice(0, 10000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(aan)) throw new Melding("Het mailadres van de gast klopt niet.");
    if (!onderwerp || !inhoud.trim()) throw new Melding("Vul een onderwerp en een bericht in.");
    const { html, text } = maakGastmail(inhoud, b.taal);
    const kopie = env.MAIL_KOPIE || env.MELDING_EMAIL;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_VAN, to: [aan], subject: onderwerp, html, text,
        reply_to: env.MAIL_ANTWOORD || "info@casatintodeverano.com", ...(kopie ? { bcc: [kopie] } : {}) })
    });
    if (!r.ok) throw new Melding("De mail kon niet worden verstuurd. Probeer het via je mailprogramma.");
    return json({ ok: true });
  }

  // ---- Boekingen en blokkades ----
  if (deel === "boeking" && m === "POST" && !id) {
    leesPeriode(b);
    const blokkade = b.soort === "blokkade";
    if (await overlapt(d, b.aankomst, b.vertrek)) throw new Melding("Deze periode overlapt met een bestaande boeking of blokkade.", 409);
    const naam = tekst(b.naam, 100);
    if (!blokkade && !naam && !b.klant_id) throw new Melding("Vul de naam van de gast in of kies een klant.");
    let klantId = null, gast = { naam, email: tekst(b.email, 150), telefoon: tekst(b.telefoon, 40), adres: tekst(b.adres, 150), postcode: tekst(b.postcode, 20), plaats: tekst(b.plaats, 80), land: tekst(b.land, 60) };
    if (!blokkade) {
      if (b.klant_id) {
        const k = await d.prepare("SELECT * FROM klanten WHERE id = ?").bind(+b.klant_id).first();
        if (!k) throw new Melding("Deze klant bestaat niet meer.");
        klantId = k.id; gast = { naam: k.naam, email: k.email || "", telefoon: k.telefoon || "", adres: "", postcode: "", plaats: "", land: "" };
      } else klantId = await klantVoor(d, gast);
    }
    const g = leesGezelschap(b);
    const kort = blokkade ? { bedrag: 0, omschrijving: "" } : leesKorting(b);
    const r = await d.prepare("INSERT INTO boekingen (status, aankomst, vertrek, personen, volwassenen, kinderen, leeftijden, naam, email, telefoon, adres, postcode, plaats, land, klant_id, huur, schoonmaak, borg, korting, korting_omschrijving, betaald, bron, notitie, taal, aangemaakt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'handmatig', ?, ?, ?)")
      .bind(blokkade ? "geblokkeerd" : "bevestigd", b.aankomst, b.vertrek, blokkade ? null : g.personen, blokkade ? null : g.volwassenen, blokkade ? null : g.kinderen, blokkade ? "" : g.leeftijden,
        blokkade ? "" : gast.naam, blokkade ? "" : gast.email, blokkade ? "" : gast.telefoon, blokkade ? "" : gast.adres, blokkade ? "" : gast.postcode, blokkade ? "" : gast.plaats, blokkade ? "" : gast.land, klantId,
        blokkade ? 0 : getal(b.huur), blokkade ? 0 : getal(b.schoonmaak), blokkade ? 0 : getal(b.borg), kort.bedrag, kort.omschrijving, tekst(b.notitie, 1000), b.taal === "en" ? "en" : "nl", new Date().toISOString()).run();
    // Hond mee (alleen in overleg): vinkje en toeslag per verblijf.
    if (!blokkade) await d.prepare("UPDATE boekingen SET hond = ?, hond_toeslag = ? WHERE id = ?").bind(b.hond ? 1 : 0, b.hond ? getal(b.hond_toeslag) : null, r.meta.last_row_id).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }

  if (deel === "boeking" && id) {
    const huidig = await d.prepare("SELECT * FROM boekingen WHERE id = ?").bind(id).first();
    if (!huidig) throw new Melding("Deze boeking bestaat niet meer.", 404);

    if (m === "POST" && actie === "status") {
      const nieuw = b.status;
      if (!["bevestigd", "afgewezen", "geannuleerd", "aangevraagd"].includes(nieuw) || huidig.status === "geblokkeerd") throw new Melding("Deze wijziging kan niet.");
      if (nieuw === "bevestigd") {
        if (await overlapt(d, huidig.aankomst, huidig.vertrek, id)) throw new Melding("Deze periode is intussen bezet door een andere boeking of blokkade.", 409);
        const klantId = await klantVoor(d, huidig);
        await d.prepare("UPDATE boekingen SET status = 'bevestigd', klant_id = ? WHERE id = ?").bind(klantId, id).run();
      } else {
        await d.prepare("UPDATE boekingen SET status = ? WHERE id = ?").bind(nieuw, id).run();
      }
      return json({ ok: true });
    }

    // Betaling bijhouden: aanbetaling ontvangen, alles betaald, of een herinnering voor het restant verstuurd.
    if (m === "POST" && actie === "betaling") {
      const zet = [], w = [];
      if ("aanbetaling" in b) { zet.push("aanbetaling_ontvangen = ?"); w.push(b.aanbetaling ? 1 : 0); }
      if ("betaald" in b) { zet.push("betaald = ?"); w.push(b.betaald ? 1 : 0); if (b.betaald) { zet.push("aanbetaling_ontvangen = 1"); } }
      if (b.herinnerd) { zet.push("restant_herinnerd = ?"); w.push(vandaag()); }
      if (b.factuur_gemaild) { zet.push("factuur_gemaild = ?"); w.push(vandaag()); }
      if (b.bedank) { zet.push("bedank_gemaild = ?"); w.push(b.bedank === "overslaan" ? "overgeslagen" : vandaag()); }
      if (b.borg_gemaild) { zet.push("borg_gemaild = ?"); w.push(vandaag()); }
      if (b.annulering_gemaild) { zet.push("annulering_gemaild = ?"); w.push(vandaag()); }
      if (b.bevestiging_gemaild) { zet.push("bevestiging_gemaild = ?"); w.push(vandaag()); }
      if ("borg_terug" in b) { zet.push("borg_terug = ?"); w.push(b.borg_terug ? vandaag() : null); }
      if ("meter_aankomst" in b || "meter_vertrek" in b || "inhoudingen" in b) {
        const meter = (v) => v === "" || v == null ? null : Math.max(0, Math.round(+v * 10) / 10) || 0;
        const inh = (Array.isArray(b.inhoudingen) ? b.inhoudingen : []).slice(0, 10)
          .map((x) => ({ omschrijving: tekst(x.omschrijving, 80), bedrag: Math.round(Math.max(0, +x.bedrag || 0) * 100) / 100 }))
          .filter((x) => x.omschrijving && x.bedrag > 0);
        zet.push("meter_aankomst = ?", "meter_vertrek = ?", "borg_inhoudingen = ?");
        w.push(meter(b.meter_aankomst), meter(b.meter_vertrek), JSON.stringify(inh));
      }
      if (!zet.length) throw new Melding("Er is niets om op te slaan.");
      await d.prepare(`UPDATE boekingen SET ${zet.join(", ")} WHERE id = ?`).bind(...w, id).run();
      return json({ ok: true });
    }

    if (m === "PUT") {
      leesPeriode(b);
      const actief = huidig.status === "bevestigd" || huidig.status === "geblokkeerd";
      if (actief && (await overlapt(d, b.aankomst, b.vertrek, id))) throw new Melding("Deze periode overlapt met een andere boeking of blokkade.", 409);
      const g = leesGezelschap(b);
      const kort = huidig.status === "geblokkeerd" ? { bedrag: 0, omschrijving: "" } : leesKorting(b);
      await d.prepare("UPDATE boekingen SET aankomst = ?, vertrek = ?, personen = ?, volwassenen = ?, kinderen = ?, leeftijden = ?, naam = ?, email = ?, telefoon = ?, huur = ?, schoonmaak = ?, borg = ?, korting = ?, korting_omschrijving = ?, aanbetaling_ontvangen = ?, betaald = ?, notitie = ?, taal = ? WHERE id = ?")
        .bind(b.aankomst, b.vertrek, g.personen, g.volwassenen, g.kinderen, g.leeftijden, tekst(b.naam, 100), tekst(b.email, 150), tekst(b.telefoon, 40),
          getal(b.huur), getal(b.schoonmaak), getal(b.borg), kort.bedrag, kort.omschrijving, b.aanbetaling_ontvangen || b.betaald ? 1 : 0, b.betaald ? 1 : 0, tekst(b.notitie, 1000), b.taal === "en" ? "en" : "nl", id).run();
      if ("hond" in b && huidig.status !== "geblokkeerd") await d.prepare("UPDATE boekingen SET hond = ?, hond_toeslag = ? WHERE id = ?").bind(b.hond ? 1 : 0, b.hond ? getal(b.hond_toeslag) : null, id).run();
      // Adres van de gast (kan ook later worden aangevuld): bij de boeking en bij de klant.
      if ("adres" in b && huidig.status !== "geblokkeerd") {
        const a = { adres: tekst(b.adres, 150), postcode: tekst(b.postcode, 20), plaats: tekst(b.plaats, 80), land: tekst(b.land, 60) };
        if (a.adres || a.postcode || a.plaats || huidig.adres) {
          await d.prepare("UPDATE boekingen SET adres = ?, postcode = ?, plaats = ?, land = ? WHERE id = ?").bind(a.adres, a.postcode, a.plaats, a.land, id).run();
          if (huidig.klant_id && adresBlok(a)) await d.prepare("UPDATE klanten SET adres = ? WHERE id = ?").bind(adresBlok(a), huidig.klant_id).run();
        }
      }
      return json({ ok: true });
    }

    if (m === "DELETE") {
      const f = await d.prepare("SELECT nummer FROM facturen WHERE boeking_id = ?").bind(id).first();
      if (f) throw new Melding(`Bij deze boeking hoort factuur ${f.nummer}. Zet de boeking op geannuleerd in plaats van hem te verwijderen.`, 409);
      await d.prepare("DELETE FROM boekingen WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
  }

  // ---- Klanten ----
  if (deel === "klant" && (m === "POST" || m === "PUT")) {
    const naam = tekst(b.naam, 100);
    if (!naam) throw new Melding("Vul een naam in.");
    const velden = [naam, tekst(b.email, 150), tekst(b.telefoon, 40), tekst(b.adres, 400), tekst(b.notitie, 1000)];
    if (m === "PUT" && id) {
      await d.prepare("UPDATE klanten SET naam = ?, email = ?, telefoon = ?, adres = ?, notitie = ? WHERE id = ?").bind(...velden, id).run();
      return json({ ok: true });
    }
    const r = await d.prepare("INSERT INTO klanten (naam, email, telefoon, adres, notitie, aangemaakt) VALUES (?, ?, ?, ?, ?, ?)").bind(...velden, new Date().toISOString()).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }
  if (deel === "klant" && m === "DELETE" && id) {
    // Alleen een bevestigde boeking houdt een klant vast. Afgewezen en geannuleerde boekingen worden losgekoppeld.
    const vast = await d.prepare("SELECT aankomst, vertrek FROM boekingen WHERE klant_id = ? AND status = 'bevestigd' ORDER BY aankomst LIMIT 1").bind(id).first();
    if (vast) throw new Melding(`Deze klant heeft nog een bevestigde boeking (${datumNl(vast.aankomst)} t/m ${datumNl(vast.vertrek)}). Annuleer of verwijder die boeking eerst.`, 409);
    await d.batch([
      d.prepare("UPDATE boekingen SET klant_id = NULL WHERE klant_id = ?").bind(id),
      d.prepare("DELETE FROM klanten WHERE id = ?").bind(id)
    ]);
    return json({ ok: true });
  }

  // ---- Facturen ----
  // Creditfactuur: draait een eerdere factuur terug met dezelfde regels in min. De boeking komt vrij voor een nieuwe factuur.
  if (deel === "factuur" && m === "POST" && id && actie === "credit") {
    const origineel = await d.prepare("SELECT * FROM facturen WHERE id = ?").bind(id).first();
    if (!origineel) throw new Melding("Deze factuur bestaat niet meer.", 404);
    const og = JSON.parse(origineel.gegevens || "{}");
    if (og.soort === "credit") throw new Melding("Een creditfactuur kun je niet opnieuw crediteren.");
    if (og.gecrediteerd) throw new Melding(`Deze factuur is al gecrediteerd met ${og.gecrediteerd}.`, 409);
    const datum = vandaag(), nummer = await volgendNummer(d, datum);
    const gegevens = {
      soort: "credit", credit_van: origineel.nummer, afzender: og.afzender, klant: og.klant, borg: 0, taal: og.taal || "nl",
      aankomst: og.aankomst, vertrek: og.vertrek,
      regels: (og.regels || []).map((r) => ({ ...r, bedrag: -r.bedrag })),
      btw: og.btw ? { ...og.btw, grondslag: -og.btw.grondslag, bedrag: -og.btw.bedrag, met_btw: -og.btw.met_btw, vrijgesteld: -(og.btw.vrijgesteld || 0) } : null,
      betaling: og.taal === "en"
        ? `Credit note for invoice ${origineel.nummer} of ${datumEn(origineel.datum)}.\nAnything you have already paid will be settled or refunded.`
        : `Creditfactuur bij factuur ${origineel.nummer} van ${datumNl(origineel.datum)}.\nWat je al hebt betaald, wordt verrekend of teruggestort.`
    };
    await d.batch([
      d.prepare("INSERT INTO facturen (nummer, boeking_id, datum, gegevens, totaal) VALUES (?, NULL, ?, ?, ?)").bind(nummer, datum, JSON.stringify(gegevens), -origineel.totaal),
      d.prepare("UPDATE facturen SET boeking_id = NULL, gegevens = ? WHERE id = ?").bind(JSON.stringify({ ...og, gecrediteerd: nummer, boeking_id: origineel.boeking_id }), id)
    ]);
    return json({ ok: true, nummer });
  }

  if (deel === "factuur" && m === "POST") {
    const bo = await d.prepare("SELECT * FROM boekingen WHERE id = ?").bind(Math.trunc(+b.boeking_id) || 0).first();
    if (!bo || bo.status !== "bevestigd") throw new Melding("Een factuur maak je van een bevestigde boeking.");
    if (await d.prepare("SELECT id FROM facturen WHERE boeking_id = ?").bind(bo.id).first()) throw new Melding("Voor deze boeking bestaat al een factuur.", 409);
    // Bij "voorbeeld" wordt niets opgeslagen en geen nummer verbruikt: je ziet de factuur zoals hij wordt.
    const voorbeeld = !!b.voorbeeld;
    // Bedragen en korting kunnen bij het maken van de factuur nog worden aangepast; die worden dan bij de boeking bewaard.
    if ("huur" in b || "schoonmaak" in b || "borg" in b) {
      for (const k of ["huur", "schoonmaak", "borg"]) if (k in b) {
        const w = Math.round((+b[k] || 0) * 100) / 100;
        if (!(w >= 0) || w > 100000) throw new Melding("Vul geldige bedragen in voor huur, eindschoonmaak en borg.");
        bo[k] = w;
      }
      if (!voorbeeld) await d.prepare("UPDATE boekingen SET huur = ?, schoonmaak = ?, borg = ? WHERE id = ?").bind(bo.huur, bo.schoonmaak, bo.borg, bo.id).run();
    }
    if ("hond_toeslag" in b && bo.hond) {
      bo.hond_toeslag = getal(b.hond_toeslag);
      if (!voorbeeld) await d.prepare("UPDATE boekingen SET hond_toeslag = ? WHERE id = ?").bind(bo.hond_toeslag, bo.id).run();
    }
    if ("korting" in b) {
      const k = leesKorting({ ...b, huur: bo.huur, schoonmaak: bo.schoonmaak });
      if (!voorbeeld) await d.prepare("UPDATE boekingen SET korting = ?, korting_omschrijving = ? WHERE id = ?").bind(k.bedrag, k.omschrijving, bo.id).run();
      bo.korting = k.bedrag; bo.korting_omschrijving = k.omschrijving;
    }
    // Adres van de gast (optioneel aan te vullen in het factuurvenster): bewaard bij de boeking en de klant.
    let adresGewijzigd = false;
    if ("adres" in b) {
      for (const [k, n] of [["adres", 150], ["postcode", 20], ["plaats", 80], ["land", 60]]) bo[k] = tekst(b[k], n);
      adresGewijzigd = true;
      if (!voorbeeld) {
        await d.prepare("UPDATE boekingen SET adres = ?, postcode = ?, plaats = ?, land = ? WHERE id = ?").bind(bo.adres, bo.postcode, bo.plaats, bo.land, bo.id).run();
        if (bo.klant_id) await d.prepare("UPDATE klanten SET adres = ? WHERE id = ?").bind(adresBlok(bo), bo.klant_id).run();
      }
    }
    const klant = bo.klant_id ? await d.prepare("SELECT * FROM klanten WHERE id = ?").bind(bo.klant_id).first() : null;
    const ins = Object.fromEntries((await d.prepare("SELECT * FROM instellingen").all()).results.map((r) => [r.sleutel, r.waarde]));
    if (!ins.afzender_naam) throw new Melding("Vul eerst je afzendergegevens in bij Instellingen.");
    const datum = vandaag();
    const nummer = voorbeeld ? (bo.taal === "en" ? "DRAFT" : "CONCEPT") : await volgendNummer(d, datum);
    const n = nachten(bo.aankomst, bo.vertrek);
    // Een Engelstalige gast krijgt de factuur in het Engels.
    const en = bo.taal === "en", dt = en ? datumEn : datumNl;
    const regels = [{ omschrijving: en ? `Rent Casa Tinto de Verano, ${dt(bo.aankomst)} to ${dt(bo.vertrek)} (${n} nights)` : `Huur Casa Tinto de Verano, ${dt(bo.aankomst)} t/m ${dt(bo.vertrek)} (${n} nachten)`, bedrag: bo.huur || 0 }];
    // Korting (optioneel): gaat van de huur af en staat daarom direct onder de huur. Ook de IVA-grondslag wordt lager. Nooit van schoonmaak of borg.
    const korting = Math.min(Math.max(bo.korting || 0, 0), bo.huur || 0);
    const kOms = bo.korting_omschrijving || (en ? "Discount" : "Korting");
    const kortingRegel = korting > 0 ? { omschrijving: /huur|rent/i.test(kOms) ? kOms : `${kOms} ${en ? "on the rent" : "op de huur"}`, bedrag: -korting, korting: true } : null;
    if (kortingRegel) regels.push(kortingRegel);
    const schoonmaakRegel = bo.schoonmaak ? { omschrijving: en ? "Final cleaning" : "Eindschoonmaak", bedrag: bo.schoonmaak } : null;
    if (schoonmaakRegel) regels.push(schoonmaakRegel);
    const hond = bo.hond ? Math.max(0, bo.hond_toeslag ?? HOND_TOESLAG) : 0;
    // Hond mee: altijd een regel, ook bij € 0 (dan staat erbij dat het kosteloos is).
    const hondRegel = bo.hond ? { omschrijving: hond ? (en ? "Dog supplement" : "Toeslag hond") : (en ? "Dog supplement (free of charge)" : "Toeslag hond (kosteloos)"), bedrag: hond } : null;
    if (hondRegel) regels.push(hondRegel);
    const verblijf = (bo.huur || 0) + (bo.schoonmaak || 0) + hond - korting;
    if (bo.borg) regels.push({ omschrijving: en ? `Security deposit (refunded within ${BORG_TERUG_DAGEN} days after departure, after inspection of the penthouse)` : `Borg (terug binnen ${BORG_TERUG_DAGEN} dagen na vertrek, na controle van het penthouse)`, bedrag: bo.borg });
    const totaal = regels.reduce((s, r) => s + r.bedrag, 0);
    // IVA: huur en eindschoonmaak zijn inclusief 10% IVA voor het deel van het verblijf vanaf 1 december 2026. De borg valt erbuiten.
    const deel = btwDeel(bo.aankomst, bo.vertrek);
    let btw = null;
    if (deel > 0) {
      if (!ins.afzender_nummer) throw new Melding("Vul eerst je fiscaal nummer (NIF/NIE) in bij Instellingen. Dat moet op een factuur met IVA.");
      const metBtw = Math.round(verblijf * deel * 100) / 100;
      const bedrag = Math.round((metBtw - metBtw / (1 + BTW_TARIEF)) * 100) / 100;
      btw = { tarief: Math.round(BTW_TARIEF * 100), grondslag: Math.round((metBtw - bedrag) * 100) / 100, bedrag, met_btw: metBtw, vrijgesteld: Math.round((verblijf - metBtw) * 100) / 100 };
      regels[0].btw = true; if (schoonmaakRegel) schoonmaakRegel.btw = true; if (kortingRegel) kortingRegel.btw = true; if (hondRegel && hond) hondRegel.btw = true;
    }
    const euro = (n) => new Intl.NumberFormat(en ? "en-GB" : "nl-NL", { style: "currency", currency: "EUR" }).format(n);
    const aanbetaling = Math.round(verblijf * AANBETALING);
    const uiterlijk = naarIso(naarTijd(bo.aankomst) - RESTANT_DAGEN * 864e5);
    const betaling = en
      ? (uiterlijk <= datum
        ? `Your stay begins within ${RESTANT_DAGEN / 7} weeks. Please transfer the full amount of ${euro(totaal)} straight away.`
        : `Down payment: ${euro(aanbetaling)} within 7 days of this invoice.\nBalance including security deposit: ${euro(totaal - aanbetaling)} no later than ${dt(uiterlijk)}.`)
      : (uiterlijk <= datum
        ? `Je verblijf begint binnen ${RESTANT_DAGEN / 7} weken. Graag het volledige bedrag van ${euro(totaal)} direct overmaken.`
        : `Aanbetaling: ${euro(aanbetaling)} binnen 7 dagen na deze factuur.\nRestant inclusief borg: ${euro(totaal - aanbetaling)} uiterlijk op ${dt(uiterlijk)}.`);
    // Inbegrepen elektriciteit voor dit verblijf, met het tarief voor meerverbruik.
    const kwh = kwhInbegrepen(bo.aankomst, bo.vertrek);
    const stroom = en
      ? `Electricity: ${kwh} kWh included in this stay. Additional use €${KWH_PRIJS.toFixed(2)} per kWh, settled with the security deposit on departure.`
      : `Elektriciteit: ${kwh} kWh inbegrepen bij dit verblijf. Meerverbruik € ${KWH_PRIJS.toFixed(2).replace(".", ",")} per kWh, bij vertrek verrekend met de borg.`;
    // Betaaltermijnen als losse regels, zodat de factuur ze overzichtelijk kan tonen.
    const binnenZeven = naarIso(naarTijd(datum) + 7 * 864e5);
    const termijnen = uiterlijk <= datum
      ? [{ omschrijving: en ? "Full amount, including security deposit" : "Volledig bedrag, inclusief borg", wanneer: en ? "Immediately on receipt of this invoice" : "Direct na ontvangst van deze factuur", bedrag: totaal }]
      : [{ omschrijving: en ? `Down payment (${Math.round(AANBETALING * 100)}%)` : `Aanbetaling (${Math.round(AANBETALING * 100)}%)`, wanneer: en ? `By ${dt(binnenZeven)}` : `Uiterlijk ${dt(binnenZeven)}`, bedrag: aanbetaling },
         { omschrijving: en ? "Balance and security deposit" : "Restant en borg", wanneer: en ? `By ${dt(uiterlijk)}` : `Uiterlijk ${dt(uiterlijk)}`, bedrag: totaal - aanbetaling }];
    // Gezelschap zoals bij de boeking opgegeven, bijvoorbeeld "2 volwassenen, 1 kind (6 jaar)".
    const v = bo.volwassenen || 0, k = bo.kinderen || 0;
    const gezelschap = bo.volwassenen == null && bo.kinderen == null
      ? (bo.personen ? (en ? `${bo.personen} people` : `${bo.personen} personen`) : "")
      : en
        ? `${v} ${v === 1 ? "adult" : "adults"}` + (k ? `, ${k} ${k === 1 ? "child" : "children"}${bo.leeftijden ? ` (aged ${bo.leeftijden})` : ""}` : "")
        : `${v} ${v === 1 ? "volwassene" : "volwassenen"}` + (k ? `, ${k} ${k === 1 ? "kind" : "kinderen"}${bo.leeftijden ? ` (${bo.leeftijden} jaar)` : ""}` : "");
    const gegevens = {
      taal: en ? "en" : "nl",
      hond: !!bo.hond, afzender: ins, gezelschap: gezelschap && bo.hond ? gezelschap + (en ? " and a dog" : " en een hond") : gezelschap, stroom, personen: (bo.volwassenen == null && bo.kinderen == null) ? (bo.personen || 0) : v + k, termijnen, verblijf_adres: ins.verblijf_adres || "",
      klant: { naam: klant?.naam || bo.naam, adres: adresGewijzigd ? adresBlok(bo, en ? "en" : undefined) : en && bo.adres ? adresBlok(bo, "en") : (klant?.adres || adresBlok(bo)), email: klant?.email || bo.email || "" },
      regels, borg: 0, betaling, aankomst: bo.aankomst, vertrek: bo.vertrek, btw
    };
    if (voorbeeld) return json({ ok: true, voorbeeld: true, nummer, datum, gegevens, totaal });
    const token = nieuweCode();
    await d.prepare("INSERT INTO facturen (nummer, boeking_id, datum, gegevens, totaal, token) VALUES (?, ?, ?, ?, ?, ?)").bind(nummer, bo.id, datum, JSON.stringify(gegevens), totaal, token).run();
    return json({ ok: true, nummer, link: factuurLink(token, gegevens.taal) });
  }
  if (deel === "factuur" && m === "DELETE" && id) {
    const laatste = await d.prepare("SELECT id FROM facturen ORDER BY id DESC LIMIT 1").first();
    if (!laatste || laatste.id !== id) throw new Melding("Alleen de laatst gemaakte factuur kan worden verwijderd, zodat de nummering doorloopt.", 409);
    // Was dit een creditfactuur, dan geldt de oorspronkelijke factuur weer en hoort hij weer bij de boeking.
    const weg = await d.prepare("SELECT gegevens FROM facturen WHERE id = ?").bind(id).first();
    const wg = JSON.parse(weg.gegevens || "{}");
    await d.prepare("DELETE FROM facturen WHERE id = ?").bind(id).run();
    if (wg.soort === "credit" && wg.credit_van) {
      const oud = await d.prepare("SELECT * FROM facturen WHERE nummer = ?").bind(wg.credit_van).first();
      if (oud) {
        const { gecrediteerd, boeking_id, ...rest } = JSON.parse(oud.gegevens || "{}");
        const bezet = boeking_id ? await d.prepare("SELECT id FROM facturen WHERE boeking_id = ?").bind(boeking_id).first() : null;
        await d.prepare("UPDATE facturen SET boeking_id = ?, gegevens = ? WHERE id = ?").bind(bezet ? null : boeking_id ?? null, JSON.stringify(rest), oud.id).run();
      }
    }
    return json({ ok: true });
  }

  // ---- Gastenboek ----
  if (deel === "gastenboek" && id && m === "POST") {
    await d.prepare("UPDATE gastenboek SET zichtbaar = ? WHERE id = ?").bind(b.zichtbaar ? 1 : 0, id).run();
    return json({ ok: true });
  }
  if (deel === "gastenboek" && id && m === "DELETE") {
    await d.prepare("DELETE FROM gastenboek WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }

  // ---- Instellingen ----
  if (deel === "instellingen" && m === "PUT") {
    await d.batch(INSTELLINGEN.map((s) => d.prepare("INSERT INTO instellingen (sleutel, waarde) VALUES (?, ?) ON CONFLICT(sleutel) DO UPDATE SET waarde = excluded.waarde").bind(s, tekst(b[s], 600))));
    return json({ ok: true });
  }

  throw new Melding("Onbekend verzoek.", 404);
});
