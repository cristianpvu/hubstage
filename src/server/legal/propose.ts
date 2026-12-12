import { z } from "zod";
import { getDb } from "../db.ts";
import { aiAvailable, structured } from "../ai.ts";
import { containsQuote } from "./text.ts";
import { retrieve } from "./ask.ts";
import type { RuleRow } from "./rules.ts";

// AI-ul nu decide nicio regulă. Pentru o regulă neverificată caută în textul oficial curent pasajul care o susține și
// propune: citatul exact, articolul și valoarea. Propunerea intră în sistem doar dacă citatul se găsește literal în
// sursă; chiar și atunci rămâne „propus” până o confirmă un om din ecranul Surse.
//
// Nu trimitem toată legea (Codul fiscal are ~2,5 milioane de caractere): doar articolele sursei care se potrivesc cel
// mai bine cu eticheta, articolul indicat și nota regulii.

const Proposal = z.object({
  gasit: z.boolean().describe("true doar dacă textul conține explicit regula"),
  citat: z.string().describe("pasajul copiat exact, caracter cu caracter, din text; gol dacă gasit=false"),
  articol: z.string().describe('ex. "art. 3 alin. (1) lit. d)"; gol dacă nu reiese'),
  valoare_json: z.string().describe('valoarea în același format JSON ca valoarea actuală a regulii, ex. {"procent":5}; gol dacă nu reiese'),
  observatii: z.string().describe("ce lipsește sau ce e ambiguu; gol dacă nimic"),
});

const SYSTEM =
  "Găsești în articolele unui act normativ pasajul care stabilește o regulă dată. Copiezi pasajul exact, fără să-l reformulezi. " +
  "Dacă articolele nu stabilesc explicit regula, întorci gasit=false. Nu completezi din cunoștințe proprii.";

export type ProposeResult =
  | { ok: true; ruleId: string; quote: string; ref: string; value: unknown }
  | { ok: false; ruleId: string; reason: string };

export async function proposeRule(ruleId: string): Promise<ProposeResult> {
  const db = getDb();
  const r = db.prepare("SELECT * FROM rules WHERE id = ?").get(ruleId) as RuleRow | undefined;
  if (!r?.source_id) return { ok: false, ruleId, reason: "regula nu există sau nu are sursă" };
  if (!aiAvailable()) return { ok: false, ruleId, reason: "AI-ul e oprit (AI_PROVIDER)" };
  const v = db.prepare("SELECT id, text FROM legal_source_versions WHERE source_id = ? AND is_current = 1").get(r.source_id) as
    | { id: number; text: string }
    | undefined;
  if (!v) return { ok: false, ruleId, reason: "sursa nu a fost sincronizată" };

  const hits = retrieve(`${r.label} ${r.source_ref ?? ""} ${r.note ?? ""}`, 12, r.source_id);
  if (!hits.length) return { ok: false, ruleId, reason: "niciun articol din sursă nu se potrivește cu regula" };

  const p = await structured(
    SYSTEM,
    hits.map((h) => ({ title: `${r.source_id}, ${h.ref}`, text: h.text })),
    `Regula căutată: ${r.label} (${r.kind}).\nValoarea pe care o credem acum (neverificată): ${r.value ?? "necunoscută"}.\n` +
      `Indiciu: ${r.source_ref ?? "fără articol cunoscut"}. ${r.note ?? ""}`,
    Proposal,
  );
  if (!p) return { ok: false, ruleId, reason: "răspuns fără structura cerută" };
  if (!p.gasit || !p.citat) return { ok: false, ruleId, reason: p.observatii || "textul sursei nu stabilește explicit regula" };
  if (!containsQuote(v.text, p.citat)) return { ok: false, ruleId, reason: "citatul propus nu apare literal în sursă; propunerea e respinsă" };

  let value: unknown = null;
  try { value = p.valoare_json ? JSON.parse(p.valoare_json) : null; } catch { value = null; }

  db.prepare(
    `UPDATE rules SET status = 'propus', quote = ?, source_ref = COALESCE(NULLIF(?, ''), source_ref),
       value = COALESCE(?, value), verified_on_version = ?, verified_by = NULL, verified_at = NULL, updated_at = datetime('now') WHERE id = ?`,
  ).run(p.citat, p.articol, value === null ? null : JSON.stringify(value), v.id, ruleId);
  db.prepare("INSERT INTO rule_events (rule_id, actor, action, detail) VALUES (?, 'ai', 'propus', ?)")
    .run(ruleId, `${p.articol}: "${p.citat.slice(0, 160)}"${p.observatii ? ` · ${p.observatii}` : ""}`);
  return { ok: true, ruleId, quote: p.citat, ref: p.articol, value };
}
