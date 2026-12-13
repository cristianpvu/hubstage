import { getDb, json } from "./db.ts";
import { appliesTo, resolveRule } from "./legal/rules.ts";
import type { EventRow } from "./events.ts";
import { t } from "../i18n.ts";
import { authorityName, permitDocument, permitName } from "../i18n-data.ts";

// Checklist-ul de avize pentru un eveniment. Un aviz e „obligatoriu” doar dacă regula lui e verificată pe sursă;
// altfel e „de confirmat”, cu motivul. Ordinea vine din depends_on (ISU înaintea primăriei etc.).

export type PermitItem = {
  id: string; name: string; authority: string; dependsOn: string[]; documents: { nume: string }[];
  status: "obligatoriu" | "nu_e_necesar" | "de_confirmat"; rule: ReturnType<typeof resolveRule>;
};

export function permitsFor(event: EventRow): PermitItem[] {
  const rows = getDb().prepare("SELECT * FROM permit_types").all() as {
    id: string; name: string; authority: string; rule_id: string | null; depends_on: string; documents: string;
  }[];
  const items = rows.map((r) => {
    const rule = r.rule_id ? resolveRule(r.rule_id) : ({ ok: false, ruleId: "", label: r.name, gap: t("avizul nu are încă o regulă asociată", "this permit has no rule linked yet") } as const);
    return {
      id: r.id, name: permitName(r.id, r.name), authority: authorityName(r.authority) ?? r.authority, dependsOn: json<string[]>(r.depends_on, []),
      documents: json<{ nume: string }[]>(r.documents, []).map((d, i) => ({ nume: permitDocument(r.id, i, d.nume) })),
      // Regula verificată poate spune și „nu e obligatoriu” (ex. Legea 60/1991 art. 3: manifestările cultural-artistice sunt scutite).
      // ... sau poate să nu se aplice tipului de eveniment (ex. măsurile de ordine din Legea 4/2008: doar sport).
      status: !rule.ok ? "de_confirmat" : (rule.value as { obligatoriu?: boolean }).obligatoriu === false || !appliesTo(rule.from, event.kind) ? "nu_e_necesar" : "obligatoriu", rule,
    } satisfies PermitItem;
  });
  // ordonare topologică simplă: întâi cele fără dependențe
  const done = new Set<string>(), out: PermitItem[] = [];
  while (out.length < items.length) {
    const next = items.filter((i) => !done.has(i.id) && i.dependsOn.every((d) => done.has(d)));
    if (!next.length) { out.push(...items.filter((i) => !done.has(i.id))); break; }
    for (const n of next) { done.add(n.id); out.push(n); }
  }
  return out;
}
