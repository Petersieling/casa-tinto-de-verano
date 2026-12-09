// Seintjes aan de eigenaar over betalingen. De gast krijgt hier nooit automatisch iets van:
// een herinnering aan de gast gaat alleen als de eigenaar in het beheer op "Stuur herinnering" klikt.
import { stuurMelding } from "./lib.js";
import { RESTANT_DAGEN } from "./prijzen.js";

const plus = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nl = (iso) => new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T12:00:00Z"));
const euro = (n) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n || 0);

export async function betaalSeintjes(env, d, dag) {
  const { results } = await d.prepare(
    "SELECT b.id, b.naam, b.aankomst, b.aanbetaling_ontvangen, b.restant_gemeld, b.aanbetaling_gemeld, f.nummer, f.datum, f.gegevens FROM boekingen b JOIN facturen f ON f.boeking_id = b.id " +
    "WHERE b.status = 'bevestigd' AND COALESCE(b.betaald, 0) = 0 AND b.aankomst >= ?"
  ).bind(plus(dag, -1)).all();
  for (const b of results) {
    const g = JSON.parse(b.gegevens || "{}");
    if (g.soort === "credit") continue;
    const t = g.termijnen || [];
    const aanbetalingUiterlijk = plus(b.datum, 7), restantUiterlijk = plus(b.aankomst, -RESTANT_DAGEN);
    if (t.length === 2 && !b.aanbetaling_ontvangen && dag > aanbetalingUiterlijk && !b.aanbetaling_gemeld) {
      await d.prepare("UPDATE boekingen SET aanbetaling_gemeld = ? WHERE id = ?").bind(dag, b.id).run();
      const tekst = `De aanbetaling van ${b.naam || "de gast"} (${euro(t[0].bedrag)}, factuur ${b.nummer}) was uiterlijk ${nl(aanbetalingUiterlijk)} en staat nog niet als ontvangen aangevinkt.\n\nIs hij binnen? Vink dan in het beheer "Aanbetaling ontvangen" aan. Zo niet, dan kun je daar met "Stuur herinnering" een nette mail sturen (je ziet hem eerst).`;
      await stuurMelding(env, `Aanbetaling nog niet ontvangen: ${b.naam || "gast"}`, tekst, tekst);
    }
    const open = t.length === 2 ? t[1] : t[0];
    const uiterlijk = t.length === 2 ? restantUiterlijk : aanbetalingUiterlijk;
    const bijna = t.length === 2 ? dag >= plus(restantUiterlijk, -7) : dag > aanbetalingUiterlijk;
    if (open && bijna && !b.restant_gemeld && (t.length !== 2 || b.aanbetaling_ontvangen || dag >= plus(restantUiterlijk, -7))) {
      await d.prepare("UPDATE boekingen SET restant_gemeld = ? WHERE id = ?").bind(dag, b.id).run();
      const wat = t.length === 2 ? "Het restant" : "De betaling";
      const tekst = `${wat} van ${b.naam || "de gast"} (${euro(open.bedrag)}, factuur ${b.nummer}) moet ${dag > uiterlijk ? "uiterlijk " + nl(uiterlijk) + " binnen zijn geweest" : "uiterlijk " + nl(uiterlijk) + " binnen zijn"}.\n\nIs het al betaald? Vink dan in het beheer "Alles betaald" aan. Wil je de gast eraan herinneren, klik dan in het beheer op "Stuur herinnering". Je ziet de mail eerst en de gast krijgt alleen iets als jij op Versturen klikt.`;
      await stuurMelding(env, `${t.length === 2 ? "Restant" : "Betaling"} ${dag > uiterlijk ? "nog niet ontvangen" : "binnenkort"}: ${b.naam || "gast"}`, tekst, tekst);
    }
  }
}
