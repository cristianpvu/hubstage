"use server";

import { requireUser } from "@/server/session";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/server/db";
import { getVenue, zoneCapacities } from "@/server/venues";
import { CURRENCIES } from "@/money";
import { addChannel } from "@/server/channels";
import { t } from "@/i18n";
import { KINDS } from "@/server/intake";

const Cat = z.object({ name: z.string().trim().min(1), price: z.number().positive(), capacity: z.number().int().nonnegative() });
const Input = z.object({
  name: z.string().trim().min(2, { error: () => t("Scrie numele evenimentului.", "Enter the event name.") }),
  venueId: z.string().optional(),
  venue: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: () => t("Alege data evenimentului.", "Choose the event date.") }),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  capacity: z.number().int().positive().optional(),
  organizer: z.string().trim().max(120).optional(),
  accent: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  categories: z.array(Cat).max(20),
  platforms: z.array(z.string()).max(10),
  currency: z.enum(CURRENCIES).default("RON"),
  extra: z.array(z.string().trim().min(2).max(60)).max(10).optional(),
  own: z.boolean().optional(),
  kind: z.enum(KINDS).default("concert"),
  outdoor: z.boolean().optional(),
  free: z.boolean().optional(),
  country: z.string().regex(/^[A-Z]{2}$/).default("RO"),
  artists: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  cui: z.string().regex(/^\d{2,10}$/).optional().or(z.literal("")),
  /** De unde a pornit formularul: textul lipit / fișierul citit (doar ca dovadă, primele caractere). */
  source: z.string().max(2000).optional(),
});

const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "eveniment";

/** Creează evenimentul ca ciornă și deschide tabloul lui. */
export async function createEvent(raw: unknown): Promise<{ error: string } | void> {
  const user = await requireUser();
  const r = Input.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    const own = i && (i.path[0] === "name" || i.path[0] === "date");
    return { error: own ? i.message : t("Verifică câmpurile completate.", "Check the fields you filled in.") };
  }
  const v = r.data;
  const db = getDb();
  const known = new Set((db.prepare("SELECT id FROM platforms WHERE owner_id IS NULL OR owner_id = ?").all(user.id) as { id: string }[]).map((p) => p.id));
  let id = slug(v.name);
  for (let n = 2; db.prepare("SELECT 1 FROM events WHERE id = ?").get(id); n++) id = `${slug(v.name)}-${n}`;
  const hall = v.venueId !== undefined ? getVenue(v.venueId) : undefined;
  if (v.venueId !== undefined && !hall) return { error: t("Alege sala sau bifează „Fără loc numerotat”.", "Choose a venue or tick “General admission”.") };
  const categories = hall
    ? zoneCapacities(hall.zones).map((z) => ({ ...z, price: v.categories.find((c) => c.name === z.name)?.price })).filter((c): c is typeof c & { price: number } => c.price !== undefined)
    : v.categories;
  const capacity = hall ? hall.capacity : v.capacity ?? (v.categories.reduce((a, c) => a + c.capacity, 0) || null);
  if (!v.free && !categories.length && !v.platforms.length && !v.own && !(v.extra ?? []).length) return { error: t("Adaugă cel puțin o categorie de bilete sau bifează „Intrare liberă”.", "Add at least one ticket category or tick “Free entry”.") };
  db.prepare("INSERT INTO events (id, name, venue, city, starts_at, capacity, accent, kind, outdoor, meta, venue_id, country, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    id, v.name, hall?.name ?? (v.venue || null), hall?.city ?? (v.city || null), `${v.date}T${v.time || "19:00"}:00`, capacity, v.accent.toUpperCase(), v.kind, v.outdoor ? 1 : 0,
    JSON.stringify({
      status: "ciorna", categories: v.free ? [] : categories, platforms: v.platforms.filter((p) => known.has(p)), organizer: v.organizer || undefined,
      currency: v.currency === "RON" ? undefined : v.currency, country: v.country === "RO" ? undefined : v.country, gratuit: v.free || undefined,
      artists: v.artists?.length ? v.artists : undefined, cui: v.cui || undefined,
      intake: v.source ? { text: v.source.slice(0, 2000), at: new Date().toISOString() } : undefined,
    }),
    hall?.id ?? null, v.country, user.id,
  );
  // Platformele pe care nu le avem în catalog și vânzarea proprie devin canale ale evenimentului (doar numele ajunge).
  for (const name of v.extra ?? []) addChannel(id, user.id, { name });
  if (v.own) addChannel(id, user.id, { name: t("Vânzare proprie", "Direct sales"), kind: "proprie" });
  revalidatePath("/evenimente");
  // Următorul pas: un singur ecran din care anunță platformele, contabilul, sala și partenerii.
  redirect(`/evenimente/${id}/anunta`);
}
