import { getDb, json } from "./db.ts";
import { resolveRule } from "./legal/rules.ts";
import type { EventRow } from "./events.ts";

// Checklist-ul de avize pentru un eveniment. Un aviz e „obligatoriu” doar dacă regula lui e verificată pe sursă;
// altfel e „de confirmat”, cu motivul. Ordinea vine din depends_on (ISU înaintea primăriei etc.).

export type PermitItem = {
  id: string; name: string; authority: string; dependsOn: string[]; documents: { nume: string }[];
  status: "obligatoriu" | "de_confirmat"; rule: ReturnType<typeof resolveRule>;
};

export function permitsFor(_event: EventRow): PermitItem[] {
  const rows = getDb().prepare("SELECT * FROM permit_types").all() as {
    id: string; name: string; authority: string; rule_id: string | null; depends_on: string; documents: string;
  }[];
  const items = rows.map((r) => {
    const rule = r.rule_id ? resolveRule(r.rule_id) : ({ ok: false, ruleId: "", label: r.name, gap: "avizul nu are regulă asociată" } as const);
    // TODO(avize): când regula are applies_when (capacitate, aer liber, tip), se evaluează pe _event aici.
    return {
      id: r.id, name: r.name, authority: r.authority, dependsOn: json<string[]>(r.depends_on, []),
      documents: json<{ nume: string }[]>(r.documents, []), status: rule.ok ? "obligatoriu" : "de_confirmat", rule,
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
