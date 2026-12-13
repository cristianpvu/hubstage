import { getDb } from "./db.ts";
import type { EventRow } from "./events.ts";
import { eventChannels, saveMeta } from "./channels.ts";
import { metaOf } from "./calc/sales.ts";
import { organizationOf } from "./company.ts";
import { dateRo, lei, money } from "../components/format.ts";
import { t } from "../i18n.ts";

// „Anunță pe toată lumea”: după ce evenimentul e creat, un singur ecran cu mesajele gata scrise către fiecare
// platformă (configurare, acces la rapoarte, contract și termen de plată), contabil, sală și parteneri.
// Mesajele se salvează în istoric și se deschid gata completate în emailul organizatorului, care le trimite.

export type Draft = {
  key: string; kind: "platforma" | "contabil" | "sala" | "parteneri"; label: string;
  platformId?: string; email: string | null; subject: string; body: string;
  integration?: { link?: string; cheie?: string };
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function announceDrafts(e: EventRow, user: { id: number; email: string; name: string }): Draft[] {
  const m = metaOf(e);
  const org = organizationOf(user.id);
  const who = `${user.name}${org?.denumire ? `, ${org.denumire}` : m.organizer ? `, ${m.organizer}` : ""}`;
  const where = [e.venue, e.city].filter(Boolean).join(", ");
  const when = `${dateRo(e.starts_at)}, ${t("ora", "at")} ${e.starts_at.slice(11, 16)}`;
  const cur = m.currency ?? "RON";
  const cats = (m.categories ?? []).map((c) => `${c.name}: ${money(c.price, cur)}${c.capacity ? ` (${lei(c.capacity)} ${t("locuri", "seats")})` : ""}`).join("; ");
  const head = `${t("„", "“")}${e.name}${t("”", "”")}${where ? `, ${where}` : ""}, ${when}${e.capacity ? `, ${lei(e.capacity)} ${t("locuri", "seats")}` : ""}`;
  const sign = ["", t("Mulțumim,", "Thank you,"), who];
  const out: Draft[] = [];

  for (const c of eventChannels(e, user.id).filter((x) => x.kind === "platforma")) {
    const email = m.contracts?.[c.id]?.email ?? c.email ?? null;
    out.push({
      key: `p:${c.id}`, kind: "platforma", label: c.name, platformId: c.id, email, integration: m.integrari?.[c.id],
      subject: t(`Eveniment nou: ${e.name}, ${dateRo(e.starts_at)}`, `New event: ${e.name}, ${dateRo(e.starts_at)}`),
      body: [
        t("Bună ziua,", "Hello,"), "",
        t(`Vă rugăm să configurați evenimentul ${head}.`, `Please set up the event ${head}.`),
        cats ? `${t("Categorii și prețuri", "Categories and prices")}: ${cats}.` : m.gratuit ? t("Intrarea e liberă; vă rugăm să configurați doar înscrierile.", "Entry is free; please set up registrations only.") : "",
        "",
        t("Vă rugăm și:", "We'd also need:"),
        t("• accesul la rapoartele de vânzări (link public sau export periodic: bilete și încasări pe categorii, comisionul reținut);", "• access to sales reports (a public link or a regular export: tickets and revenue by category, commission withheld);"),
        t("• contractul sau condițiile comerciale: comisionul, taxa plătită de cumpărător, termenul de plată (în câte zile după eveniment) și dacă oferiți avans;", "• the contract or commercial terms: commission, buyer fee, payout terms (how many days after the event) and whether you offer an advance;"),
        t("• o persoană de contact pentru deconturi.", "• a contact person for settlements."),
        ...sign,
      ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n"),
    });
  }
  out.push({
    key: "contabil", kind: "contabil", label: t("Contabil", "Accountant"), email: org?.email_contabil ?? null,
    subject: t(`Eveniment nou: ${e.name}`, `New event: ${e.name}`),
    body: [t("Bună,", "Hi,"), "", t(`Am adăugat evenimentul ${head}.`, `We've added the event ${head}.`), t("Situațiile pentru TVA și declarațiile le pregătim din vânzările de pe toate platformele; ți le trimitem la termen, gata de verificat.", "We prepare the VAT statements and declarations from sales on every platform and send them to you on time, ready to check."), ...sign].join("\n"),
  });
  out.push({
    key: "sala", kind: "sala", label: e.venue ? `${t("Locația", "Venue")}: ${e.venue}` : t("Locația", "Venue"), email: null,
    subject: t(`Confirmare ${e.name}, ${dateRo(e.starts_at)}`, `Confirming ${e.name}, ${dateRo(e.starts_at)}`),
    body: [t("Bună ziua,", "Hello,"), "", t(`Confirmăm evenimentul ${head}.`, `We're confirming the event ${head}.`), t("Vă rugăm să ne trimiteți capacitatea autorizată, planul sălii și documentele pentru avize (ISU, primărie), dacă le aveți.", "Please send us the authorized capacity, the floor plan and any permit documents you have (fire safety, city hall)."), ...sign].join("\n"),
  });
  out.push({
    key: "parteneri", kind: "parteneri", label: t("Co-organizatori și parteneri", "Co-organizers and partners"), email: null,
    subject: t(`${e.name}: pornim`, `${e.name}: we're live`),
    body: [t("Salut,", "Hi,"), "", t(`Am pornit ${head}. Vânzările de pe toate platformele, deconturile și declarațiile le vedem de acum într-un singur loc; îți trimitem rapoartele săptămânal.`, `We've kicked off ${head}. From now on we see sales from every platform, settlements and declarations in one place; we'll send you weekly reports.`), ...sign].join("\n"),
  });
  return out;
}

/** Salvează mesajele bifate (le trimite organizatorul din emailul lui); adresele noi și integrările rămân salvate. */
export function sendAnnouncements(e: EventRow, user: { id: number; email: string }, items: { key: string; include: boolean; to: string; subject: string; body: string; link?: string; cheie?: string }[]): { sent: number; skipped: string[] } {
  const db = getDb();
  const drafts = new Map(announceDrafts(e, { ...user, name: "" }).map((d) => [d.key, d]));
  let sent = 0;
  const skipped: string[] = [];
  for (const it of items) {
    const d = drafts.get(it.key);
    if (!d) continue;
    const emails = it.to.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    const bad = emails.filter((x) => !EMAIL.test(x));
    if (bad.length) throw new Error(t(`Adresă greșită la „${d.label}”: ${bad.join(", ")}`, `Invalid address for “${d.label}”: ${bad.join(", ")}`));
    if (d.platformId) {
      const pid = d.platformId;
      if (emails[0] || it.link || it.cheie) saveMeta(e.id, (m) => {
        if (emails[0]) m.contracts = { ...(m.contracts ?? {}), [pid]: { ...(m.contracts?.[pid] ?? { procent: 0 }), email: emails[0] } };
        // Cheia API nu se folosește încă: păstrăm doar că există (ultimele 4 caractere), nu cheia.
        if (it.link || it.cheie) m.integrari = { ...(m.integrari ?? {}), [pid]: { link: it.link?.trim() || m.integrari?.[pid]?.link, cheie: it.cheie?.trim() ? `••••${it.cheie.trim().slice(-4)}` : m.integrari?.[pid]?.cheie } };
      });
      if (emails[0]) db.prepare("UPDATE platforms SET email = ? WHERE id = ? AND owner_id = ?").run(emails[0], pid, user.id);
    }
    if (!it.include) continue;
    if (!emails.length) { skipped.push(d.label); continue; }
    const recipients = emails.map((email) => ({ platform: d.platformId ?? d.kind, nume: d.label, email }));
    db.prepare("INSERT INTO messages (event_id, kind, subject, body, recipients, without_email, simulated, created_by) VALUES (?, 'anunt_eveniment', ?, ?, ?, '[]', 1, ?)")
      .run(e.id, it.subject.slice(0, 200), it.body.slice(0, 8000), JSON.stringify(recipients), user.email);
    sent++;
  }
  return { sent, skipped };
}
