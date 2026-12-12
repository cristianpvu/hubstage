import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { kvGet, kvSet } from "./kv.ts";

// Linkurile publice (Chitanța pentru fani): /bilet/<eveniment>/<token>. Tokenul e o semnătură a evenimentului cu un
// secret al instalației, ca linkul să nu poată fi ghicit din numele evenimentului.
function secret(): string {
  const fromEnv = process.env.HUBSTAGE_SECRET;
  if (fromEnv) return fromEnv;
  let s = kvGet("public.secret");
  if (!s) { s = randomBytes(32).toString("base64url"); kvSet("public.secret", s); }
  return s;
}

export const publicToken = (eventId: string) => createHmac("sha256", secret()).update(`bilet:${eventId}`).digest("base64url").slice(0, 22);

export function validToken(eventId: string, token: string): boolean {
  const a = Buffer.from(publicToken(eventId)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Rapoartele partajate (artiști, sponsori, co-promotori): /raport/<eveniment>/<nivel>/<token>. Tokenul semnează și
// nivelul și o versiune din meta (share_v): „revocă” crește versiunea și toate linkurile vechi nu mai merg.
export const SHARE_SCOPES = ["bilete", "vanzari", "complet"] as const;
export type ShareScope = (typeof SHARE_SCOPES)[number];
export const shareToken = (eventId: string, scope: ShareScope, v: number) =>
  createHmac("sha256", secret()).update(`raport:${eventId}:${scope}:${v}`).digest("base64url").slice(0, 22);
export function validShare(eventId: string, scope: string, v: number, token: string): scope is ShareScope {
  if (!(SHARE_SCOPES as readonly string[]).includes(scope)) return false;
  const a = Buffer.from(shareToken(eventId, scope as ShareScope, v)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** Adresa de evenimente a unui organizator: emailurile redirecționate aici devin ciorne (în demo: lipite în inbox). */
export const intakeAddress = (userId: number) => `evenimente+${createHmac("sha256", secret()).update(`intake:${userId}`).digest("hex").slice(0, 10)}@hubstage.example`;
