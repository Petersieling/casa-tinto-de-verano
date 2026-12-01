// Automatische ontvangstmail aan de gast, direct na een aanvraag via de website.
// Verstuurd via Resend vanaf het eigen domein (MAIL_VAN). Antwoorden komen in de eigen inbox.
const SITE = "https://www.casatintodeverano.com";
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MAANDEN = {
  nl: ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
};
const DAGEN = { nl: ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"], en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] };
function datum(iso, taal) {
  const d = new Date(iso + "T12:00:00Z");
  return `${DAGEN[taal][d.getUTCDay()]} ${d.getUTCDate()} ${MAANDEN[taal][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
const euro = (x, taal) => taal === "en"
  ? "€" + Number(x).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : "€ " + Number(x).toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TEKST = {
  nl: {
    onderwerp: "We hebben je aanvraag ontvangen",
    titel: "Bedankt voor je aanvraag",
    groet: (v) => `Beste ${v},`,
    intro: "Wat fijn dat je bij ons wilt verblijven. We hebben je aanvraag in goede orde ontvangen. Hieronder vind je een overzicht.",
    kop1: "Je aanvraag", aankomst: "Aankomst", vertrek: "Vertrek", nachten: "Nachten", gasten: "Gasten",
    vanaf: "vanaf 15:00", voor: "voor 10:00",
    gez: (v, k) => `${v} ${v === 1 ? "volwassene" : "volwassenen"}` + (k ? `, ${k} ${k === 1 ? "kind" : "kinderen"}` : ""),
    huur: "Huur", schoonmaak: "Eindschoonmaak", totaal: "Totaal verblijf", borg: "Borg, krijg je terug",
    kop2: "Hoe gaat het verder",
    stappen: ["We bekijken je aanvraag en laten je zo snel mogelijk weten of de periode voor je vastligt.",
      "Na onze bevestiging ontvang je de factuur. Je reservering is pas definitief na onze bevestiging. Je hoeft nu nog niets te betalen."],
    slot: "Heb je een vraag of wil je iets aanpassen? Beantwoord dan gewoon deze mail.",
    mvg: "Met vriendelijke groet,"
  },
  en: {
    onderwerp: "We have received your request",
    titel: "Thank you for your request",
    groet: (v) => `Dear ${v},`,
    intro: "How lovely that you would like to stay with us. We have received your request. Below you will find an overview.",
    kop1: "Your request", aankomst: "Arrival", vertrek: "Departure", nachten: "Nights", gasten: "Guests",
    vanaf: "from 3 pm", voor: "before 10 am",
    gez: (v, k) => `${v} ${v === 1 ? "adult" : "adults"}` + (k ? `, ${k} ${k === 1 ? "child" : "children"}` : ""),
    huur: "Rent", schoonmaak: "Final cleaning", totaal: "Total stay", borg: "Security deposit, refunded",
    kop2: "What happens next",
    stappen: ["We will review your request and let you know as soon as possible whether the period is reserved for you.",
      "After our confirmation you will receive the invoice. Your booking is only final once we have confirmed it. You do not need to pay anything yet."],
    slot: "Any questions or changes? Simply reply to this email.",
    mvg: "Kind regards,"
  }
};

export function maakOntvangstmail(a) {
  const taal = a.taal === "en" ? "en" : "nl", t = TEKST[taal];
  const serif = "Georgia,'Times New Roman',serif", sans = "Arial,Helvetica,sans-serif";
  const verblijf = [[t.aankomst, `${datum(a.aankomst, taal)}, ${t.vanaf}`], [t.vertrek, `${datum(a.vertrek, taal)}, ${t.voor}`], [t.nachten, String(a.nachten)], [t.gasten, t.gez(a.volwassenen, a.kinderen)]];
  const kosten = [[t.huur, euro(a.huur, taal)], [t.schoonmaak, euro(a.schoonmaak, taal)], [t.totaal, euro(a.huur + a.schoonmaak, taal), true], [t.borg, euro(a.borg, taal)]];
  const rij = ([l, w, vet]) => `<tr><td style="padding:9px 0;border-bottom:1px solid #EFE4D3;font-family:${sans};font-size:14px;color:#8C7562;">${esc(l)}</td><td align="right" style="padding:9px 0;border-bottom:1px solid #EFE4D3;font-family:${vet ? serif : sans};font-size:${vet ? "17px" : "14px"};color:#3A2315;${vet ? "font-weight:bold;" : ""}">${esc(w)}</td></tr>`;
  const label = (x) => `<div style="font-family:${sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#A47A2C;padding-bottom:10px;">${esc(x)}</div>`;
  const lijn = `<table role="presentation" align="center" cellpadding="0" cellspacing="0"><tr><td style="width:46px;vertical-align:middle;"><div style="height:1px;background:#C9A35A;font-size:1px;line-height:1px;">&nbsp;</div></td><td style="padding:0 8px;vertical-align:middle;font-family:${serif};font-size:10px;line-height:10px;color:#C9A35A;">&#9670;</td><td style="width:46px;vertical-align:middle;"><div style="height:1px;background:#C9A35A;font-size:1px;line-height:1px;">&nbsp;</div></td></tr></table>`;
  const html = `<!doctype html><html lang="${taal}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.onderwerp)}</title></head>
<body style="margin:0;padding:0;background:#F3ECE2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3ECE2;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFDF9;border-top:3px solid #B98A2E;">
 <tr><td align="center" style="padding:34px 28px 0;"><img src="${SITE}/mail/logo.jpg" width="76" height="94" alt="Casa Tinto de Verano" style="display:block;border:0;"></td></tr>
 <tr><td align="center" style="padding:14px 28px 0;font-family:${serif};font-size:12px;letter-spacing:4px;color:#3A2315;">CASA TINTO DE VERANO</td></tr>
 <tr><td align="center" style="padding:22px 28px 0;font-family:${serif};font-style:italic;font-size:30px;line-height:1.2;color:#3A2315;">${esc(t.titel)}</td></tr>
 <tr><td align="center" style="padding:16px 28px 0;">${lijn}</td></tr>
 <tr><td style="padding:28px 36px 0;font-family:${sans};font-size:15px;line-height:1.7;color:#3A2315;">${esc(t.groet(a.voornaam))}<br><br>${esc(t.intro)}</td></tr>
 <tr><td style="padding:26px 36px 0;">${label(t.kop1)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E3D2B8;">${verblijf.map(rij).join("")}</table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px;border-top:1px solid #E3D2B8;">${kosten.map(rij).join("")}</table></td></tr>
 <tr><td style="padding:30px 36px 0;">${label(t.kop2)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${t.stappen.map((s, i) => `<tr><td width="34" valign="top" style="padding:2px 0 14px;font-family:${serif};font-style:italic;font-size:24px;line-height:1;color:#B98A2E;">${i + 1}</td><td valign="top" style="padding:3px 0 14px;font-family:${sans};font-size:14px;line-height:1.65;color:#3A2315;">${esc(s)}</td></tr>`).join("")}</table></td></tr>
 <tr><td style="padding:8px 36px 0;font-family:${sans};font-size:15px;line-height:1.7;color:#3A2315;">${esc(t.slot)}<br><br>${esc(t.mvg)}</td></tr>
 <tr><td style="padding:24px 36px 0;">${lijn}</td></tr>
 <tr><td align="center" style="padding:16px 28px 0;font-family:${serif};font-size:14px;letter-spacing:3px;color:#3A2315;">CASA TINTO DE VERANO</td></tr>
 <tr><td align="center" style="padding:4px 28px 0;font-family:${serif};font-style:italic;font-size:14px;color:#A47A2C;">Your place under the sun</td></tr>
 <tr><td align="center" style="padding:12px 28px 34px;font-family:${sans};font-size:12px;line-height:1.8;color:#8C7562;">
  <a href="${SITE}" style="color:#8C7562;text-decoration:none;">www.casatintodeverano.com</a> &nbsp;&middot;&nbsp; <a href="mailto:info@casatintodeverano.com" style="color:#8C7562;text-decoration:none;">info@casatintodeverano.com</a><br>
  <a href="https://www.instagram.com/casa_tinto_de_verano/" style="color:#8C7562;text-decoration:none;">Instagram: casa_tinto_de_verano</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [t.groet(a.voornaam), "", t.intro, "", t.kop1.toUpperCase(), ...verblijf.map(([l, w]) => `${l}: ${w}`), "", ...kosten.map(([l, w]) => `${l}: ${w}`), "",
    t.kop2.toUpperCase(), ...t.stappen.map((s, i) => `${i + 1}. ${s}`), "", t.slot, "", t.mvg, "", "Casa Tinto de Verano", "Punta Prima · Costa Blanca", "info@casatintodeverano.com", "www.casatintodeverano.com"].join("\n");
  return { onderwerp: t.onderwerp, html, text };
}

export async function stuurOntvangst(env, a) {
  if (!env.RESEND_API_KEY || !env.MAIL_VAN || !a.email) return;
  try {
    const { onderwerp, html, text } = maakOntvangstmail(a);
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_VAN, to: [a.email], subject: onderwerp, html, text, reply_to: env.MAIL_ANTWOORD || "info@casatintodeverano.com" })
    });
  } catch (e) { console.error("ontvangstmail", e); }
}
