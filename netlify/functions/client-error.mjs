/**
 * client-error — nimmt Fehlermeldungen aus dem Browser entgegen und schreibt sie ins
 * Netlify-Function-Log (Strategie-Review P0-12: Fehler sollen beim Betreiber ankommen,
 * nicht nur im Browser des Nutzers).
 *
 * Datensparsam: nur Kontext, Meldungstext (gekürzt), App-Version und Pfad. Keine
 * Nutzer-ID, keine E-Mail, keine Lerninhalte. E-Mail-Adressen und lange Ziffern-/
 * Hex-Folgen (Tokens, PINs) werden vor dem Loggen maskiert.
 */
import { corsHeaders } from "./_lib/cors.mjs";

const MAX_BODY = 4000;
const MAX_FIELD = 300;

export function scrub(value) {
  return String(value ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
    .replace(/\b(?:eyJ[\w-]+\.){1,2}[\w-]*/g, "<jwt>")
    .replace(/\b[0-9a-f]{24,}\b/gi, "<hex>")
    .replace(/\b(?:sk|pk)-[\w-]{8,}/g, "<key>")
    .replace(/\d{6,}/g, "<num>")
    .slice(0, MAX_FIELD);
}

export default async (req) => {
  const CORS = corsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: CORS });

  const raw = await req.text().catch(() => "");
  if (!raw || raw.length > MAX_BODY) return new Response(null, { status: 204, headers: CORS });
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 204, headers: CORS });
  }
  const entry = {
    ctx: scrub(body.ctx),
    msg: scrub(body.msg),
    level: body.level === "warning" ? "warning" : "error",
    v: scrub(body.v).slice(0, 20),
    path: scrub(body.path).slice(0, 80),
  };
  console.error("[client-error]", JSON.stringify(entry));
  return new Response(null, { status: 204, headers: CORS });
};
