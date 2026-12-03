/**
 * health — Lebenszeichen für den synthetischen Check (Strategie-Review P0-12).
 *
 * GET /.netlify/functions/health → 200 {ok:true, db:true, ms} oder 503 {ok:false, db:false}.
 * Prüft nur, dass die Function läuft und Neon antwortet (select 1). Gibt weder
 * Fehlertexte noch Verbindungsdaten heraus.
 */
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL);
const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

export default async () => {
  const t0 = Date.now();
  try {
    const rows = await sql`select 1 as one`;
    const db = rows?.[0]?.one === 1;
    return new Response(JSON.stringify({ ok: db, db, ms: Date.now() - t0 }), {
      status: db ? 200 : 503,
      headers: HEADERS,
    });
  } catch (e) {
    console.error("[health] DB nicht erreichbar:", e?.message || e);
    return new Response(JSON.stringify({ ok: false, db: false }), { status: 503, headers: HEADERS });
  }
};
