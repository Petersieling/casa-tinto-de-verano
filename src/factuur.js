// Tekent een factuur in een element. Gedeeld door het beheer en de persoonlijke factuurpagina voor de gast.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
const euroNl = (n) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n || 0);
const euroEn = (n) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(n || 0);
const datumNl = (iso, lang) => new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: lang ? "long" : "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));
const datumEn = (iso) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));

export function tekenFactuur(doel, f) {
  const g = f.gegevens, a = g.afzender || {};
  // Engelse factuur voor een Engelstalige gast: vaste woorden, datums en bedragen in het Engels.
  const EN = g.taal === "en";
  const W = { Creditfactuur: "Credit note", Factuur: "Invoice", Nummer: "Number", Datum: "Date", Van: "From", Aan: "To", "Verblijf in Casa Tinto de Verano": "Stay at Casa Tinto de Verano",
    Gezelschap: "Guests", Omschrijving: "Description", Bedrag: "Amount", Totaal: "Total", Betaling: "Payment", "Overmaken naar": "Transfer to", IBAN: "IBAN", "Ten name van": "Account holder",
    Toelichting: "Notes", "Hoort bij": "Relates to", "t/m": "to" };
  const T = (t) => (EN && W[t]) || t;
  const euro = EN ? euroEn : euroNl;
  const datum = (iso, lang) => EN ? datumEn(iso) : datumNl(iso, lang);
  const btwRegel = g.btw
    ? (EN ? (a.btw_regel_iva_en || "Rent and final cleaning include 10% IVA (Spanish VAT). The security deposit is not subject to IVA.")
          : (a.btw_regel_iva || "De huur en de eindschoonmaak zijn inclusief 10% IVA. De borg valt buiten de IVA."))
    : (EN ? (a.btw_regel_en || "Rental exempt from IVA under article 20.Uno.23º of Spanish VAT Law 37/1992.") : (a.btw_regel || "Verhuur vrijgesteld van IVA op grond van artikel 20.Uno.23º Ley 37/1992 del IVA."));
  // Met een toeslag voor een hond: die valt ook onder de IVA, dus noemen we hem in de standaardzin.
  const metHond = !!g.hond || (g.regels || []).some((r) => /^(Toeslag hond|Dog supplement)/.test(r.omschrijving));
  const hondBetaald = (g.regels || []).some((r) => /^(Toeslag hond|Dog supplement)/.test(r.omschrijving) && r.bedrag > 0);
  const btwTekst = hondBetaald && g.btw
    ? btwRegel.replace("De huur en de eindschoonmaak zijn", "De huur, de eindschoonmaak en de toeslag voor de hond zijn").replace("Rent and final cleaning include", "Rent, final cleaning and the dog supplement include")
    : btwRegel;
  const fiscaal = a.afzender_nummer ? (g.btw && !/^\s*(NIF|NIE)/i.test(a.afzender_nummer) ? "NIF: " + a.afzender_nummer : a.afzender_nummer) : "";
  const b = g.btw;
  const btwRijen = b ? [
    h("tr", { class: "f-btw" }, h("td", null, EN ? `Taxable amount (excl. ${b.tarief}% IVA)` : `Grondslag (zonder ${b.tarief}% IVA)`), h("td", { class: "bedrag" }, euro(b.grondslag))),
    h("tr", { class: "f-btw" }, h("td", null, EN ? `IVA ${b.tarief}%` : `IVA ${b.tarief}%`), h("td", { class: "bedrag" }, euro(b.bedrag))),
    b.vrijgesteld ? h("tr", { class: "f-btw" }, h("td", null, EN ? "Exempt from IVA (nights before 1 December 2026)" : "Vrijgesteld van IVA (nachten vóór 1 december 2026)"), h("td", { class: "bedrag" }, euro(b.vrijgesteld))) : null,
    g.regels.some((r) => !r.btw) ? h("tr", { class: "f-btw" }, h("td", null, EN ? "Not subject to IVA (security deposit)" : "Buiten de IVA (borg)"), h("td", { class: "bedrag" }, euro(g.regels.filter((r) => !r.btw).reduce((s, r) => s + r.bedrag, 0)))) : null
  ].filter(Boolean) : [];
  const betaalTekst = EN ? (a.betaal_tekst_en || "Thank you for your booking. We wish you a wonderful stay.") : a.betaal_tekst;
  const regelTekst = (...delen) => delen.filter(Boolean).join("\n");
  // Lege onderdelen (null) overslaan, anders verschijnt het woord "null" op de factuur.
  const vul = (el, ...delen) => el.replaceChildren(...delen.flat().filter((d) => d != null && d !== false));
  vul(doel,
    h("div", { class: "f-kop" },
      h("img", { src: "/beheer/logo.webp?v=3", alt: "Casa Tinto de Verano", width: 420, height: 520 }),
      h("div", { class: "f-titel" },
        h("h1", { style: g.soort === "credit" ? "font-size:1.9rem;letter-spacing:.14em;margin-right:-.14em" : "" }, g.soort === "credit" ? T("Creditfactuur") : T("Factuur")),
        h("dl", null, h("dt", null, T("Nummer")), h("dd", null, f.nummer), h("dt", null, T("Datum")), h("dd", null, datum(f.datum, true))))),
    h("div", { class: "f-partijen" },
      h("div", null, h("p", { class: "label" }, T("Van")), h("p", { class: "f-naam" }, a.afzender_naam || ""),
        h("p", null, regelTekst(a.afzender_adres, a.afzender_email, a.afzender_telefoon, fiscaal))),
      h("div", null, h("p", { class: "label" }, T("Aan")), h("p", { class: "f-naam" }, g.klant?.naam || ""),
        h("p", null, regelTekst(g.klant?.adres, g.klant?.email)))),
    g.aankomst && g.vertrek ? h("p", { class: "f-verblijf" }, T("Verblijf in Casa Tinto de Verano"), h("span", null, "♥"),
      `${datum(g.aankomst, true)} ${T("t/m")} ${datum(g.vertrek, true)}`) : null,
    g.verblijf_adres ? h("p", { class: "f-adres" }, g.verblijf_adres.replace(/\s*\n\s*/g, ", ")) : null,
    g.gezelschap && g.soort !== "credit" ? h("div", { class: "f-gezelschap" },
      h("p", { class: "label" }, T("Gezelschap")),
      h("p", { class: "f-gez-wie" }, g.gezelschap)) : null,
    h("table", null,
      h("thead", null, h("tr", null, h("th", null, T("Omschrijving")), h("th", { class: "bedrag" }, T("Bedrag")))),
      h("tbody", null, (g.regels || []).map((r, i, alle) => [
        h("tr", null, h("td", null, r.omschrijving, r.btw && !r.korting ? h("small", { class: "f-incl" }, EN ? `incl. ${b.tarief}% IVA` : `incl. ${b.tarief}% IVA`) : null), h("td", { class: "bedrag" }, euro(r.bedrag))),
        // Na een korting op de huur: de huur na korting als tussentotaal.
        r.korting && i > 0 ? h("tr", { class: "f-sub" }, h("td", null, EN ? "Rent after discount" : "Huur na korting"), h("td", { class: "bedrag" }, euro(alle[i - 1].bedrag + r.bedrag))) : null
      ]), btwRijen),
      h("tfoot", null, h("tr", null, h("td", null, T("Totaal")), h("td", { class: "bedrag" }, euro(f.totaal))))),
    g.stroom && g.soort !== "credit" ? h("p", { class: "f-stroom" }, g.stroom) : null,
    metHond && g.soort !== "credit" ? h("p", { class: "f-stroom" }, EN
      ? "Dog: permitted by arrangement. Not on beds or sofas, and not to be left alone in the penthouse."
      : "Hond: in overleg toegestaan. Niet op bedden of banken en niet alleen achterlaten in het penthouse.") : null,
    g.termijnen && g.soort !== "credit"
      ? h("div", { class: "f-betaling" },
          h("div", null, h("p", { class: "label" }, T("Betaling")),
            h("div", { class: "f-termijnen" }, g.termijnen.map((t) => h("div", { class: "f-termijn" },
              h("div", null, h("p", { class: "f-t-wat" }, t.omschrijving), h("p", { class: "f-t-wanneer" }, t.wanneer)),
              h("p", { class: "f-t-bedrag" }, euro(t.bedrag)))))),
          h("div", { class: "f-over" }, h("p", { class: "label" }, T("Overmaken naar")),
            h("dl", null,
              a.iban ? [h("dt", null, "IBAN"), h("dd", { class: "f-iban" }, a.iban)] : null,
              a.iban_naam ? [h("dt", null, T("Ten name van")), h("dd", null, a.iban_naam)] : null,
              h("dt", null, EN ? "Reference" : "Omschrijving"), h("dd", { class: "f-ref" }, f.nummer))))
      : h("div", { class: "f-betaling" },
          h("div", null, h("p", { class: "label" }, g.soort === "credit" ? T("Toelichting") : T("Betaling")),
            h("p", null, regelTekst(g.betaling, g.borg ? (EN ? `Also payable: security deposit ${euro(g.borg)}.` : `Daarnaast te voldoen: borg ${euro(g.borg)}.`) : "", g.soort === "credit" ? "" : betaalTekst))),
          g.soort === "credit"
            ? h("div", null, h("p", { class: "label" }, T("Hoort bij")), h("p", null, `${T("Factuur")} ${g.credit_van}`))
            : h("div", null, h("p", { class: "label" }, T("Overmaken naar")),
              h("p", null, regelTekst(a.iban ? `IBAN: ${a.iban}` : "", a.iban_naam ? `${T("Ten name van")}: ${a.iban_naam}` : "", `${EN ? "Reference" : "Onder vermelding van"}: ${f.nummer}`)))),
    g.termijnen && g.soort !== "credit" && betaalTekst ? h("p", { class: "f-betaaltekst" }, betaalTekst) : null,
    h("div", { class: "f-voet" },
      btwTekst ? h("p", null, btwTekst) : null,
      h("p", { class: "f-slogan" }, "Your place under the sun"),
      h("p", null, "Casa Tinto de Verano · Punta Prima · Costa Blanca")));
}
