// Persoonlijke factuurlink voor de gast: /factuur?t=<code>. Toont alleen die ene factuur.
import { db, json, veilig } from "../../src/lib.js";

export const onRequestGet = veilig(async ({ request, env }) => {
  const t = new URL(request.url).searchParams.get("t") || "";
  if (!/^[0-9a-f]{48}$/.test(t)) return json({ fout: "Deze link klopt niet." }, 404);
  const d = await db(env);
  const f = await d.prepare("SELECT nummer, datum, gegevens, totaal FROM facturen WHERE token = ?").bind(t).first();
  if (!f) return json({ fout: "Deze factuur is niet gevonden." }, 404);
  const g = JSON.parse(f.gegevens || "{}");
  return json({ nummer: f.nummer, datum: f.datum, totaal: f.totaal, gegevens: g, vervallen: !!g.gecrediteerd });
});
