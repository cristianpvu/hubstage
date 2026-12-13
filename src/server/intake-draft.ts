import { getDb } from "./db.ts";
import { catalog } from "./channels.ts";
import { extractEvent } from "./intake.ts";
import { t as tr } from "../i18n.ts";

// Ciorna dintr-un email redirecționat: aceleași reguli ca formularul (nu ghicim), dar fără om în buclă la creare,
// așa că cerem minimul sigur: un nume și o dată găsite în text. Restul se completează în eveniment.
const slug = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "eveniment";

export async function draftFromEmail(userId: number, text: string): Promise<string> {
  const t = text.trim().slice(0, 40000);
  if (t.length < 20) throw new Error(tr("Lipește tot emailul (cu subiectul), nu doar un rând.", "Paste the whole email (with the subject), not just one line."));
  const plats = catalog(userId).filter((p) => p.kind === "platforma").map(({ id, name }) => ({ id, name }));
  const it = await extractEvent(t, plats);
  if (!it.name) throw new Error(tr("N-am găsit numele evenimentului în email. Adaugă un rând „Subject: …” sau creează-l din formular.", "Couldn't find the event name in the email. Add a “Subject: …” line or use the form."));
  if (!it.date) throw new Error(tr("N-am găsit data evenimentului în email. Creează-l din formular și completează data.", "Couldn't find the event date in the email. Use the form and fill in the date."));
  const db = getDb();
  let id = slug(it.name.value);
  for (let n = 2; db.prepare("SELECT 1 FROM events WHERE id = ?").get(id); n++) id = `${slug(it.name.value)}-${n}`;
  const currency = it.currency?.value;
  const meta = {
    status: "ciorna",
    categories: it.categories.filter((c) => !currency || c.currency === currency).map((c) => ({ name: c.name, price: c.price, capacity: c.capacity ?? 0 })),
    platforms: [...new Set(it.platforms.map((p) => p.value))],
    organizer: it.organizer?.value, currency: currency && currency !== "RON" ? currency : undefined,
    country: it.country && it.country.value !== "RO" ? it.country.value : undefined, gratuit: it.free?.value || undefined,
    artists: it.artists.length ? it.artists.map((a) => a.value) : undefined, cui: it.cui?.value,
    intake: { text: t.slice(0, 2000), at: new Date().toISOString(), via: "email" as const },
  };
  db.prepare("INSERT INTO events (id, name, venue, city, starts_at, capacity, kind, outdoor, meta, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    id, it.name.value, it.venue?.value ?? null, it.city?.value ?? null, `${it.date.value}T${it.time?.value ?? "19:00"}:00`, it.capacity?.value ?? null,
    it.kind?.value ?? "concert", it.outdoor?.value ? 1 : 0, JSON.stringify(meta), userId,
  );
  return id;
}

export function emailDrafts(userId: number): { id: string; name: string; starts_at: string; at: string }[] {
  return getDb().prepare(
    `SELECT id, name, starts_at, json_extract(meta,'$.intake.at') at FROM events
     WHERE json_extract(meta,'$.intake.via') = 'email' AND owner_id = ? ORDER BY at DESC LIMIT 20`,
  ).all(userId) as { id: string; name: string; starts_at: string; at: string }[];
}
