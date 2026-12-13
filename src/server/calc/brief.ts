import { getDb } from "../db.ts";
import type { EventRow } from "../events.ts";
import { observations } from "./insights.ts";
import { engagementsOf } from "./artisti-straini.ts";
import { metaOf } from "./sales.ts";
import type { Decont } from "./decont.ts";
import type { Cash } from "./bani.ts";
import { dayMonth, lei } from "../../components/format.ts";

// „De făcut azi”: ce cere atenție pe tot portofoliul, din toate sursele pe care HubStage le vede deja (rapoarte, contracte,
// bani, termene, artiști). Fiecare punct duce în pagina unde se rezolvă. Nimic nou calculat aici: doar adunat și ordonat.

export type BriefItem = { level: "bad" | "warn"; eventId: string; event: string; text: string; href: string; cta: string; sort: string };

const DAY = 86400000;
const at = (d: string) => Date.parse(d.slice(0, 10) + "T00:00:00Z");

export type BriefInput = {
  e: EventRow; dec?: Decont; reviews?: number; cash?: Cash;
  deadlines?: { label: string; date: string }[];
};

export function brief(rows: BriefInput[], now: string): BriefItem[] {
  const out: BriefItem[] = [];
  const db = getDb();
  for (const { e, dec, reviews, cash, deadlines } of rows) {
    const base = `/evenimente/${e.id}`;
    const upcoming = e.starts_at.slice(0, 10) >= now;
    const push = (level: BriefItem["level"], text: string, path: string, cta: string, sort = now) =>
      out.push({ level, eventId: e.id, event: e.name, text, href: base + path, cta, sort });

    for (const p of dec?.platforms ?? []) {
      if (p.status === "diferenta" && p.diff < 0) push("bad", `${p.name} a reținut ${lei(Math.round(-p.diff))} ${dec!.currency === "RON" ? "lei" : dec!.currency} peste contract.`, "/decont", "Cere banii");
    }
    if (reviews) push("warn", `${reviews === 1 ? "Un raport așteaptă" : `${reviews} rapoarte așteaptă`} o confirmare înainte să intre în cifre.`, "/rapoarte", "Verifică");

    if (cash?.minBalance && cash.minBalance.balance < 0 && upcoming)
      push(at(cash.minBalance.week) - at(now) <= 30 * DAY ? "bad" : "warn", `Contul ar coborî la ${lei(Math.round(cash.minBalance.balance))} lei în săptămâna de ${dayMonth(cash.minBalance.week)}, înainte să vină viramentele.`, "/bani", "Vezi prognoza", cash.minBalance.week);
    if (cash?.rates.overdue) push("warn", `${cash.rates.overdue} ${cash.rates.overdue === 1 ? "rată întârziată" : "rate întârziate"} la cumpărători (${lei(Math.round(cash.rates.overdueAmount))} lei).`, "/bani", "Vezi ratele");
    if (cash?.missingTerms.length && upcoming) push("warn", `Lipsește termenul de plată pentru ${cash.missingTerms.join(", ")}: prognoza banilor e incompletă.`, "/bani#termeni", "Completează");

    for (const d of deadlines ?? []) {
      const days = Math.round((at(d.date) - at(now)) / DAY);
      if (days >= 0 && days <= 7) push(days <= 2 ? "bad" : "warn", `${d.label}: termen ${days === 0 ? "azi" : days === 1 ? "mâine" : `pe ${dayMonth(d.date)}, în ${days} zile`}.`, "/declaratii", "Pregătește", d.date);
    }

    if (upcoming) {
      // Rapoarte vechi: o platformă care vinde, dar n-a mai trimis nimic de peste o săptămână.
      const stale = db.prepare(
        `SELECT p.name, MAX(r.received_at) last FROM sales_reports r JOIN platforms p ON p.id = r.platform_id
         WHERE r.event_id = ? GROUP BY r.platform_id HAVING julianday(?) - julianday(MAX(r.received_at)) > 8`,
      ).all(e.id, now) as { name: string; last: string }[];
      for (const s of stale) push("warn", `Ultimul raport de la ${s.name} e din ${dayMonth(s.last)}: cifrele de acolo pot fi vechi.`, "/canale", "Cere raportul");

      for (const o of observations(e, now)) {
        const early = o.text.match(/prea ieftin.*?cu (\d+) (?:de )?zile înainte/);
        const extra = o.text.match(/~([\d.]+) lei în plus/);
        if (o.tone === "warn" && early) push("warn", `Vinzi prea ieftin: biletele se termină cu ${early[1]} de zile înainte.${extra ? ` +10% la preț aduce ~${extra[1]} lei net.` : ""}`, "/tablou", "Vezi ritmul");
        // „Sub țintă” doar când organizatorul și-a pus o țintă (altfel ținta implicită e sala plină).
        else if (o.tone === "warn" && /^Sub țintă/.test(o.text) && metaOf(e).tinta) push("warn", o.text, "/tablou", "Vezi ritmul");
      }
      for (const g of engagementsOf(e.id)) {
        if (!g.residence_cert && !g.paid_on) push("warn", `${g.name}: lipsește certificatul de rezidență fiscală. Fără el, impozitul reținut crește.`, "/international", "Cere certificatul");
      }
    }
  }
  const rank = { bad: 0, warn: 1 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.sort.localeCompare(b.sort));
}
