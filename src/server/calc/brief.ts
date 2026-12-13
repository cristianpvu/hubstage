import { getDb } from "../db.ts";
import type { EventRow } from "../events.ts";
import { observations } from "./insights.ts";
import { engagementsOf } from "./artisti-straini.ts";
import { metaOf } from "./sales.ts";
import type { Decont } from "./decont.ts";
import type { Cash } from "./bani.ts";
import { dayMonth, lei, money } from "../../components/format.ts";
import { plural, t } from "../../i18n.ts";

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
      if (p.status === "diferenta" && p.diff < 0) push("bad", t(`${p.name} a reținut ${money(Math.round(-p.diff), dec!.currency)} peste contract.`, `${p.name} withheld ${money(Math.round(-p.diff), dec!.currency)} above the contract.`), "/decont", t("Cere banii", "Claim it"));
    }
    if (reviews) push("warn", t(`${reviews === 1 ? "Un raport așteaptă" : `${reviews} rapoarte așteaptă`} o confirmare înainte să intre în cifre.`, `${reviews === 1 ? "A report is" : `${reviews} reports are`} waiting for confirmation before counting.`), "/rapoarte", t("Verifică", "Review"));

    if (cash?.minBalance && cash.minBalance.balance < 0 && upcoming)
      push(at(cash.minBalance.week) - at(now) <= 30 * DAY ? "bad" : "warn", t(`Contul ar coborî la ${money(Math.round(cash.minBalance.balance))} în săptămâna de ${dayMonth(cash.minBalance.week)}, înainte să vină viramentele.`, `The account would drop to ${money(Math.round(cash.minBalance.balance))} in the week of ${dayMonth(cash.minBalance.week)}, before payouts arrive.`), "/bani", t("Vezi prognoza", "See forecast"), cash.minBalance.week);
    if (cash?.rates.overdue) push("warn", `${cash.rates.overdue} ${plural(cash.rates.overdue, ["rată întârziată", "rate întârziate"], ["overdue instalment", "overdue instalments"])} ${t("la cumpărători", "from buyers")} (${money(Math.round(cash.rates.overdueAmount))}).`, "/bani", t("Vezi ratele", "See instalments"));
    if (cash?.missingTerms.length && upcoming) push("warn", t(`Lipsește termenul de plată pentru ${cash.missingTerms.join(", ")}: prognoza banilor e incompletă.`, `Payout terms are missing for ${cash.missingTerms.join(", ")}: the cash forecast is incomplete.`), "/bani#termeni", t("Completează", "Fill in"));

    for (const d of deadlines ?? []) {
      const days = Math.round((at(d.date) - at(now)) / DAY);
      if (days >= 0 && days <= 7) push(days <= 2 ? "bad" : "warn", `${d.label}: ${days === 0 ? t("termen azi", "due today") : days === 1 ? t("termen mâine", "due tomorrow") : t(`termen pe ${dayMonth(d.date)}, în ${days} zile`, `due ${dayMonth(d.date)}, in ${days} days`)}.`, "/declaratii", t("Pregătește", "Prepare"), d.date);
    }

    if (upcoming) {
      // Rapoarte vechi: o platformă care vinde, dar n-a mai trimis nimic de peste o săptămână.
      const stale = db.prepare(
        `SELECT p.name, MAX(r.received_at) last FROM sales_reports r JOIN platforms p ON p.id = r.platform_id
         WHERE r.event_id = ? GROUP BY r.platform_id HAVING julianday(?) - julianday(MAX(r.received_at)) > 8`,
      ).all(e.id, now) as { name: string; last: string }[];
      for (const s of stale) push("warn", t(`Ultimul raport de la ${s.name} e din ${dayMonth(s.last)}: cifrele de acolo pot fi vechi.`, `The last report from ${s.name} is from ${dayMonth(s.last)}: those figures may be out of date.`), "/canale", t("Cere raportul", "Request report"));

      for (const o of observations(e, now)) {
        if (o.kind === "prea_ieftin") push("warn", t(`Vinzi prea ieftin: biletele se termină cu ${o.days} de zile înainte.${o.gain ? ` +10% la preț aduce ~${lei(o.gain)} lei net.` : ""}`, `You're underpricing: tickets run out ${o.days} days early.${o.gain ? ` +10% on price brings ~${lei(o.gain)} RON net.` : ""}`), "/tablou", t("Vezi ritmul", "See pace"));
        // „Sub țintă” doar când organizatorul și-a pus o țintă (altfel ținta implicită e sala plină).
        else if (o.kind === "sub_tinta" && metaOf(e).tinta) push("warn", o.text, "/tablou", t("Vezi ritmul", "See pace"));
      }
      for (const g of engagementsOf(e.id)) {
        if (!g.residence_cert && !g.paid_on) push("warn", t(`${g.name}: lipsește certificatul de rezidență fiscală. Fără el, impozitul reținut crește.`, `${g.name}: the tax residence certificate is missing. Without it, more tax is withheld.`), "/international", t("Cere certificatul", "Request it"));
      }
    }
  }
  const rank = { bad: 0, warn: 1 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.sort.localeCompare(b.sort));
}
