// Mail aan een gast vanuit het beheer, verstuurd via Resend vanaf het eigen domein,
// met de handtekening met logo eronder. Antwoorden van de gast komen in je eigen inbox.
const SITE = "https://www.casatintodeverano.com";
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const linkjes = (t) => t.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}" style="color:#8A6016;word-break:break-all;">${u}</a>`);

const HANDTEKENING_TEKST = (en) => (en ? "Kind regards," : "Met vriendelijke groet,") + "\n\nCasa Tinto de Verano\nPenthouse in Punta Prima · Costa Blanca\ninfo@casatintodeverano.com\nwww.casatintodeverano.com\nInstagram: casa_tinto_de_verano";

const HANDTEKENING_HTML = (en) => `
<p style="margin:24px 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#3A2315;">${en ? "Kind regards," : "Met vriendelijke groet,"}</p>
<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Georgia,'Times New Roman',serif;color:#3A2315;">
  <tr>
    <td style="padding:0 16px 0 0;vertical-align:middle;"><img src="${SITE}/mail/logo.jpg" width="90" height="111" alt="Casa Tinto de Verano" style="display:block;width:90px;height:111px;border:0;"></td>
    <td style="padding:0 0 0 16px;vertical-align:middle;border-left:1px solid #B98A2E;">
      <div style="font-size:18px;font-weight:bold;letter-spacing:1px;color:#3A2315;line-height:1.3;">CASA TINTO DE VERANO</div>
      <div style="font-size:14px;font-style:italic;color:#8A6016;line-height:1.5;padding:2px 0 8px;">Penthouse in Punta Prima &middot; Costa Blanca</div>
      <div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#7B6552;">
        <a href="mailto:info@casatintodeverano.com" style="color:#3A2315;text-decoration:none;">info@casatintodeverano.com</a><br>
        <a href="${SITE}" style="color:#3A2315;text-decoration:none;">www.casatintodeverano.com</a>
        <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:6px;"><tr>
          <td style="padding:0 6px 0 0;vertical-align:middle;"><a href="https://www.instagram.com/casa_tinto_de_verano/" style="text-decoration:none;"><img src="${SITE}/mail/instagram.png" width="16" height="16" alt="Instagram" style="display:block;width:16px;height:16px;border:0;"></a></td>
          <td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:13px;"><a href="https://www.instagram.com/casa_tinto_de_verano/" style="color:#3A2315;text-decoration:none;">casa_tinto_de_verano</a></td>
        </tr></table>
      </div>
    </td>
  </tr>
</table>`;

// Een alinea die begint met "Je factuur 2026-001" (of "Your invoice", "Restant factuur", "Balance invoice")
// wordt een net vak met de bedragen, het IBAN en een knop naar de factuur.
const FACTUURKOP = /^(Je factuur|Your invoice|Restant factuur|Balance invoice) \S+$/;
// Knop die overal rond is: in Outlook op de computer (dat geen ronde hoeken kent) via een VML-vorm, elders via gewone opmaak.
const knopHtml = (url, label, marge = "margin:-4px 0 20px;") => {
  const u = esc(url), l = esc(label), breed = Math.round(label.length * 8.6 + 56);
  return `<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" style="${marge}"><tr><td>` +
    `<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${u}" style="height:42px;v-text-anchor:middle;width:${breed}px;" arcsize="50%" stroke="f" fillcolor="#3A2315">` +
    `<w:anchorlock/><center style="color:#FFFFFF;font-family:Arial,Helvetica,sans-serif;font-size:15px;">${l}</center></v:roundrect></td></tr></table><![endif]-->` +
    `<!--[if !mso]><!--><table role="presentation" cellpadding="0" cellspacing="0" style="${marge}"><tr><td style="background:#3A2315;border-radius:24px;mso-padding-alt:0;">` +
    `<a href="${u}" style="display:inline-block;padding:11px 26px;border-radius:24px;background:#3A2315;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;color:#FFFFFF;text-decoration:none;">${l}</a></td></tr></table><!--<![endif]-->`;
};
const KNOP = /^(Bekijk je factuur|View your invoice):\s*(https?:\/\/\S+)$/;
// "Kosten en betalen": een net vak met de bedragen onder elkaar, het totaal vet,
// en daaronder apart (en rustiger) de borg en de stroom, die niet bij het totaal horen.
const KOSTENKOP = /^(Kosten en betalen|Costs and payment)$/;
const APART = /^(Borg|Stroom|Security deposit|Electricity):/;
function kostenVak(regels, en) {
  const S = "font-family:Arial,Helvetica,sans-serif;";
  const titel = regels.shift();
  const rij = (label, waarde, stijl) => `<tr><td style="${S}padding:6px 0;font-size:14px;${stijl}">${label}</td><td align="right" style="${S}padding:6px 0;font-size:14px;white-space:nowrap;${stijl}">${waarde}</td></tr>`;
  const boven = [], apart = [], rest = [];
  for (const r of regels) {
    const i = r.indexOf(": ");
    if (i < 1) { rest.push(r); continue; }
    const label = r.slice(0, i), waarde = r.slice(i + 2);
    if (APART.test(r)) {
      const sub = /^(Borg|Security deposit)/.test(label) ? `<br><span style="font-size:12px;color:#9A8670;">${en ? "refunded after departure" : "terug na vertrek"}</span>` : "";
      apart.push(rij(esc(label) + sub, esc(waarde), "color:#7B6552;"));
    } else if (/^(Totaal|Total)$/.test(label)) boven.push(rij(`<b>${esc(label)}</b>`, `<b>${esc(waarde)}</b>`, "color:#3A2315;border-top:1px solid #C9AE86;padding-top:9px;"));
    else boven.push(rij(esc(label), esc(waarde), "color:#3A2315;"));
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px;background:#F8F2E8;border:1px solid #E3D2B8;border-radius:8px;"><tr><td style="padding:16px 20px;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:17px;color:#8A6016;padding-bottom:6px;">${esc(titel)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${boven.join("")}</table>
${apart.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border-top:1px dashed #E3D2B8;">${apart.join("")}</table>` : ""}
</td></tr></table>${rest.length ? `<p style="margin:0 0 16px;">${linkjes(esc(rest.join("\n"))).replace(/\n/g, "<br>")}</p>` : ""}`;
}
function factuurVak(regels) {
  const S = "font-family:Arial,Helvetica,sans-serif;";
  const titel = regels.shift();
  let knop = "", eerste = true;
  const rijen = [], noten = [];
  for (const r of regels) {
    const k = r.match(KNOP);
    if (k) { knop = knopHtml(k[2], k[1], "margin-top:16px;"); continue; }
    const i = r.lastIndexOf(": ");
    if (i < 1) { noten.push(esc(r)); continue; }
    let label = r.slice(0, i), waarde = r.slice(i + 2);
    const komma = label.indexOf(", ");
    const sub = komma > 0 ? label.slice(komma + 2) : "";
    if (komma > 0) label = label.slice(0, komma);
    const vet = eerste && /€/.test(waarde); if (/€/.test(waarde)) eerste = false;
    rijen.push(`<tr><td style="${S}padding:7px 0;font-size:14px;color:${vet ? "#3A2315" : "#7B6552"};border-bottom:1px solid #EFE4D3;">${vet ? `<b>${esc(label)}</b>` : esc(label)}${sub ? `<br><span style="font-size:13px;color:#7B6552;">${esc(sub)}</span>` : ""}</td><td align="right" style="${S}padding:7px 0 7px 12px;font-size:${vet ? "16px" : "14px"};color:#3A2315;border-bottom:1px solid #EFE4D3;${vet ? "font-weight:bold;" : ""}">${esc(waarde)}</td></tr>`);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;background:#F8F2E8;border:1px solid #E3D2B8;border-radius:8px;"><tr><td style="padding:18px 20px;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:17px;color:#8A6016;padding-bottom:8px;">${esc(titel)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rijen.join("")}</table>${knop}${noten.length ? `<div style="${S}font-size:12px;color:#7B6552;padding-top:10px;">${noten.join("<br>")}</div>` : ""}
</td></tr></table>`;
}

const VOORWAARDEN = /^https:\/\/www\.casatintodeverano\.com\/huurvoorwaarden(\?lang=(nl|en))?$/;
const GASTLINK = /^https:\/\/www\.casatintodeverano\.com\/gasten\?t=[0-9a-f]{48}(&lang=(nl|en))?$/;
export function maakGastmail(tekst, taal) {
  const en = taal === "en";
  // Een korte eerste regel zonder punt, met tekst eronder, is een kopje en wordt vet.
  const alineas = tekst.trim().split(/\n\s*\n/).map((a) => {
    const regels = a.trim().split("\n");
    if (FACTUURKOP.test(regels[0])) return factuurVak(regels);
    if (KOSTENKOP.test(regels[0]) && regels.length > 2) return kostenVak(regels, en);
    const kop = regels.length > 1 && regels[0].length <= 40 && !/[.,:;!?]$/.test(regels[0]) ? regels.shift() : null;
    // Een regel met alleen de persoonlijke link voor de gastgegevens wordt een knop.
    const gl = regels.findIndex((r) => GASTLINK.test(r.trim()));
    const gastKnop = gl >= 0 ? knopHtml(regels.splice(gl, 1)[0].trim(), en ? "Fill in guest details" : "Gegevens invullen") : "";
    if (gl > 0) regels[gl - 1] = regels[gl - 1].replace(/:\s*$/, ".");
    // Losse link naar de huurvoorwaarden: het woord zelf wordt de link, de lange URL verdwijnt.
    const vl = regels.findIndex((r) => VOORWAARDEN.test(r.trim()));
    let vUrl = null;
    if (vl > 0) { vUrl = regels.splice(vl, 1)[0].trim(); regels[vl - 1] = regels[vl - 1].replace(/:\s*$/, "."); }
    let romp = linkjes(esc(regels.join("\n"))).replace(/\n/g, "<br>");
    if (vUrl) romp = romp.replace(/huurvoorwaarden|rental terms/, (w) => `<a href="${esc(vUrl)}" style="color:#8A6016;">${w}</a>`);
    return `<p style="margin:0 0 16px;">${kop ? `<strong style="font-family:Georgia,'Times New Roman',serif;font-size:16px;color:#8A6016;">${esc(kop)}</strong><br>` : ""}${romp}</p>${gastKnop}`;
  }).join("\n");
  const html = `<!doctype html><html lang="${en ? "en" : "nl"}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#ffffff;">
<div style="max-width:600px;padding:20px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#3A2315;">
${alineas}
${HANDTEKENING_HTML(en)}
</div></body></html>`;
  return { html, text: tekst.trim() + "\n\n" + HANDTEKENING_TEKST(en) };
}
