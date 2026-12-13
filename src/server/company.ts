import { getDb } from "./db.ts";
import { t } from "../i18n.ts";

// Datele firmei din registrul public ANAF (serviciul gratuit „PlatitorTvaRest”), după CUI. Organizatorul nu
// completează denumirea, adresa sau statutul de plătitor de TVA: le luăm de la sursă și le păstrăm ca dovadă.
const ANAF_TVA = "https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva";

export type Company = { cui: string; denumire: string; adresa: string; judet: string | null; platitorTva: boolean; raw: unknown };

export function normalizeCui(input: string): string | null {
  const digits = input.replace(/^\s*RO/i, "").replace(/\D/g, "");
  return digits.length >= 2 && digits.length <= 10 && validCui(digits) ? digits : null;
}

/** Cifra de control a CUI-ului (algoritmul oficial, cheia 753217532). */
export function validCui(cui: string): boolean {
  const key = "753217532";
  const body = cui.slice(0, -1).padStart(9, "0");
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(body[i]) * Number(key[i]);
  const ctrl = ((sum * 10) % 11) % 10;
  return ctrl === Number(cui.at(-1));
}

export async function lookupCompany(cuiInput: string): Promise<Company> {
  const cui = normalizeCui(cuiInput);
  if (!cui) throw new Error(t("CUI-ul nu e valid (cifra de control nu se potrivește).", "That tax ID (CUI) isn't valid: the check digit doesn't match."));
  const res = await fetch(ANAF_TVA, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "HubStage/0.1" },
    body: JSON.stringify([{ cui: Number(cui), data: new Date().toISOString().slice(0, 10) }]),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(t(`ANAF nu răspunde acum (HTTP ${res.status}). Încearcă din nou peste câteva minute.`, `ANAF isn't responding right now (HTTP ${res.status}). Try again in a few minutes.`));
  const j = (await res.json()) as { found?: Record<string, unknown>[] };
  const f = j.found?.[0] as { date_generale?: Record<string, string>; inregistrare_scop_Tva?: { scpTVA?: boolean }; adresa_sediu_social?: Record<string, string> } | undefined;
  if (!f?.date_generale) throw new Error(t("CUI-ul nu apare în registrul ANAF.", "That tax ID (CUI) isn't in the ANAF register."));
  const g = f.date_generale, s = f.adresa_sediu_social ?? {};
  return {
    cui,
    denumire: g.denumire,
    adresa: g.adresa,
    judet: s.sdenumire_Judet ?? null,
    platitorTva: Boolean(f.inregistrare_scop_Tva?.scpTVA),
    raw: f,
  };
}

export async function saveOrganization(userId: number, cuiInput: string, extra: { reprezentant?: string; email_contabil?: string } = {}) {
  const c = await lookupCompany(cuiInput);
  getDb().prepare(
    `INSERT INTO organizations (user_id, cui, denumire, adresa, judet, platitor_tva, reprezentant, email_contabil, anaf_raw, verified_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET cui = excluded.cui, denumire = excluded.denumire, adresa = excluded.adresa, judet = excluded.judet,
       platitor_tva = excluded.platitor_tva, reprezentant = COALESCE(excluded.reprezentant, organizations.reprezentant),
       email_contabil = COALESCE(excluded.email_contabil, organizations.email_contabil), anaf_raw = excluded.anaf_raw, verified_at = excluded.verified_at`,
  ).run(userId, c.cui, c.denumire, c.adresa, c.judet, c.platitorTva ? 1 : 0, extra.reprezentant ?? null, extra.email_contabil ?? null, JSON.stringify(c.raw));
  return c;
}

export type Organization = { user_id: number; cui: string; denumire: string | null; adresa: string | null; judet: string | null; platitor_tva: number | null; reprezentant: string | null; email_contabil: string | null };
export const organizationOf = (userId: number) => getDb().prepare("SELECT * FROM organizations WHERE user_id = ?").get(userId) as Organization | undefined;
