import { deadlineRuleFor, resolveRule, today, type Provenance } from "../legal/rules.ts";
import { dueFrom } from "../filings/plan.ts";
import type { EventRow } from "../events.ts";
import { t } from "../../i18n.ts";

// Termenele declarațiilor, din regulile de tip „termen”. O declarație fără regulă de termen verificată nu primește o
// dată: apare cu golul. Legătura declarație → regulă de termen vine din prezentarea regulilor (fără cod).

export type Deadline =
  | { declId: string; ok: true; date: string; from: Provenance }
  | { declId: string; ok: false; gap: string; ruleId: string | null };

// Aceeași regulă de calcul ca la Depuneri (zi din luna următoare, excepția din decembrie, zile, zile lucrătoare, trimestru).
const dateFrom = (value: Record<string, unknown>, e: EventRow) => dueFrom(value as Parameters<typeof dueFrom>[0], e.starts_at);

export function deadlineFor(declId: string, e: EventRow, on: string = today()): Deadline {
  const ruleId = deadlineRuleFor(declId);
  if (!ruleId) return { declId, ok: false, gap: t("nu există încă o regulă de termen pentru această declarație", "there is no deadline rule for this declaration yet"), ruleId: null };
  const r = resolveRule<Record<string, unknown>>(ruleId, on);
  if (!r.ok) return { declId, ok: false, gap: r.gap, ruleId };
  const date = dateFrom(r.value, e);
  if (!date) return { declId, ok: false, gap: t("regula de termen are o formă pe care nu o putem încă transforma în dată", "the deadline rule has a form we can't turn into a date yet"), ruleId };
  return { declId, ok: true, date, from: r.from };
}
