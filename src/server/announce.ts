import { getDb } from "./db.ts";
import type { EventRow } from "./events.ts";
import { eventChannels, saveMeta } from "./channels.ts";
import { metaOf } from "./calc/sales.ts";
import { organizationOf } from "./company.ts";
import { dateRo, lei } from "../components/format.ts";

// „Anunță pe toată lumea”: după ce evenimentul e creat, un singur ecran cu mesajele gata scrise către fiecare
// platformă (configurare, acces la rapoarte, contract și termen de plată), contabil, sală și parteneri.
// Totul pleacă într-o singură acțiune; în demo mesajele rămân „simulate” în tabelul messages.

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
  const when = `${dateRo(e.starts_at)}, ora ${e.starts_at.slice(11, 16)}`;
  const cur = m.currency ?? "RON";
  const cats = (m.categories ?? []).map((c) => `${c.name}: ${lei(c.price)} ${cur === "RON" ? "lei" : cur}${c.capacity ? ` (${lei(c.capacity)} locuri)` : ""}`).join("; ");
  const head = `„${e.name}”${where ? `, ${where}` : ""}, ${when}${e.capacity ? `, ${lei(e.capacity)} locuri` : ""}`;
  const sign = ["", "Mulțumim,", `${who} · prin HubStage`];
  const out: Draft[] = [];

  for (const c of eventChannels(e, user.id).filter((x) => x.kind === "platforma")) {
    const email = m.contracts?.[c.id]?.email ?? c.email ?? null;
    out.push({
      key: `p:${c.id}`, kind: "platforma", label: c.name, platformId: c.id, email, integration: m.integrari?.[c.id],
      subject: `Eveniment nou: ${e.name}, ${dateRo(e.starts_at)}`,
      body: [
        "Bună ziua,", "",
        `Vă rugăm să configurați evenimentul ${head}.`,
        cats ? `Categorii și prețuri: ${cats}.` : m.gratuit ? "Intrarea e liberă; vă rugăm să configurați doar înscrierile." : "",
        "",
        "Vă rugăm și:",
        "• accesul la rapoartele de vânzări (link public sau export periodic: bilete și încasări pe categorii, comisionul reținut);",
        "• contractul sau condițiile comerciale: comisionul, taxa plătită de cumpărător, termenul de plată (în câte zile după eveniment) și dacă oferiți avans;",
        "• o persoană de contact pentru deconturi.",
        ...sign,
      ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n"),
    });
  }
  out.push({
    key: "contabil", kind: "contabil", label: "Contabil", email: org?.email_contabil ?? null,
    subject: `Eveniment nou în HubStage: ${e.name}`,
    body: ["Bună,", "", `Am adăugat evenimentul ${head}.`, "Situațiile pentru TVA și declarațiile le pregătește HubStage din vânzările de pe toate platformele; ți le trimitem la termen, gata de verificat.", ...sign].join("\n"),
  });
  out.push({
    key: "sala", kind: "sala", label: e.venue ? `Locația: ${e.venue}` : "Locația", email: null,
    subject: `Confirmare ${e.name}, ${dateRo(e.starts_at)}`,
    body: ["Bună ziua,", "", `Confirmăm evenimentul ${head}.`, "Vă rugăm să ne trimiteți capacitatea autorizată, planul sălii și documentele pentru avize (ISU, primărie), dacă le aveți.", ...sign].join("\n"),
  });
  out.push({
    key: "parteneri", kind: "parteneri", label: "Co-organizatori și parteneri", email: null,
    subject: `${e.name}: pornim`,
    body: ["Salut,", "", `Am pornit ${head} în HubStage. Vânzările de pe toate platformele, deconturile și declarațiile le vedem de acum într-un singur loc; îți trimitem rapoartele săptămânal.`, ...sign].join("\n"),
  });
  return out;
}

/** Trimite (simulat) mesajele bifate; adresele noi și integrările rămân salvate pentru eveniment / platformă. */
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
    if (bad.length) throw new Error(`Adresă greșită la „${d.label}”: ${bad.join(", ")}`);
    if (d.platformId) {
      const pid = d.platformId;
      if (emails[0] || it.link || it.cheie) saveMeta(e.id, (m) => {
        if (emails[0]) m.contracts = { ...(m.contracts ?? {}), [pid]: { ...(m.contracts?.[pid] ?? { procent: 0 }), email: emails[0] } };
        // Cheia API nu se folosește în demo: păstrăm doar că există (ultimele 4 caractere), nu cheia.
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
