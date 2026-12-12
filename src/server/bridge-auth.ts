import { timingSafeEqual } from "node:crypto";

// Worker-ul se autentifică cu header-ul X-Bridge-Token = AI_BRIDGE_TOKEN (din .env.local de pe server).
// Fără token configurat pe server, endpoint-urile punții sunt închise.
export function bridgeAuthorized(req: Request): boolean {
  const expected = process.env.AI_BRIDGE_TOKEN;
  const got = req.headers.get("x-bridge-token");
  if (!expected || !got) return false;
  const a = Buffer.from(expected), b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}
