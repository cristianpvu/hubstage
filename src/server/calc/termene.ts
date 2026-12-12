import { resolveRule, today, type Provenance } from "../legal/rules.ts";
import type { EventRow } from "../events.ts";

// Termenele declarațiilor, din regulile de tip „termen”. O declarație fără regulă de termen verificată nu primește o
// dată: apare cu golul. Aici e doar legătura declarație → regulă; ziua și luna vin din regulă.

const TERMEN_RULE: Record<string, string> = {
  tva: "tva.declaratie.termen",
  "impozit-spectacole": "impozit.spectacole.termen",
  "timbru-muzical": "timbru.muzical.termen",
};

export type Deadline =
  | { declId: string; ok: true; date: string; from: Provenance }
  | { declId: string; ok: false; gap: string; ruleId: string | null };

/** Luna următoare perioadei (luna evenimentului), ziua din regulă. */
function dateFrom(value: { zi?: number; luna?: string }, e: EventRow): string | null {
  if (typeof value.zi !== "number" || !value.luna?.startsWith("urmatoare")) return null;
  const d = new Date(e.starts_at);
  const m = d.getMonth() + 1;
  const y = d.getFullYear() + (m > 11 ? 1 : 0);
  return `${y}-${String((m % 12) + 1).padStart(2, "0")}-${String(value.zi).padStart(2, "0")}`;
}

export function deadlineFor(declId: string, e: EventRow, on: string = today()): Deadline {
  const ruleId = TERMEN_RULE[declId];
  if (!ruleId) return { declId, ok: false, gap: "nu există încă o regulă de termen pentru această declarație", ruleId: null };
  const r = resolveRule<{ zi?: number; luna?: string }>(ruleId, on);
  if (!r.ok) return { declId, ok: false, gap: r.gap, ruleId };
  const date = dateFrom(r.value, e);
  if (!date) return { declId, ok: false, gap: "regula de termen are o formă pe care nu o putem încă transforma în dată", ruleId };
  return { declId, ok: true, date, from: r.from };
}
