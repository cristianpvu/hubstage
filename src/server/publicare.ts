import { getDb } from "./db.ts";
import type { EventRow } from "./events.ts";
import { eventChannels, saveMeta, type Channel } from "./channels.ts";
import { metaOf, type EventMeta } from "./calc/sales.ts";
import { createLink, links } from "./marketing.ts";
import { dateRo, lei } from "../components/format.ts";

// Publicarea: evenimentul ajunge live pe fiecare canal din HubStage. Un singur text de prezentare (editat o dată),
// variante pe lungimi pentru platforme, verificări înainte de publicare, stadiul fiecărui canal (cerut → configurat →
// live, cu linkul public de bilete) și cota de bilete pe canal, cu sugestii de mutat bilete de la canalele lente la cele
// rapide. Nimic legal aici: verificările sunt de bun-simț (date lipsă, cote peste capacitate).
// Stocare: events.meta.publicare (vezi tipul Publicare). Nu apelăm nicio platformă; răspunsurile sunt simulate.

export type ChannelStatus = "ceruta" | "configurata" | "live" | "respinsa";
export type PubChannel = { status: ChannelStatus; url?: string; cota?: number; link?: string; at?: string; motiv?: string };
export type Publicare = { descriere?: string; varsta?: string; deschidere?: string; canale?: Record<string, PubChannel> };

const STATUS_LABEL: Record<ChannelStatus, string> = { ceruta: "cerută", configurata: "configurată", live: "live", respinsa: "respinsă" };
export const statusLabel = (s: ChannelStatus) => STATUS_LABEL[s];
const pubOf = (m: EventMeta) => (m as EventMeta & { publicare?: Publicare }).publicare ?? {};

// ───────────── Pachetul de listare ─────────────

export type Listing = {
  titlu: string; data: string; ora: string; loc: string; oras: string; descriere: string; rezumat: string;
  categorii: { nume: string; pret: number; moneda: string; locuri: number }[]; capacitate: number | null;
  varsta: string | null; deschidere: string | null; afis: boolean; gratuit: boolean;
};

/** Textul de prezentare implicit, din ce știm despre eveniment (organizatorul îl rescrie o dată, apoi îl refolosim). */
export function defaultDescription(e: EventRow): string {
  const m = metaOf(e);
  const parts = [
    m.tagline ? `${e.name}: ${m.tagline}.` : `${e.name}.`,
    `${dateRo(e.starts_at)}, de la ora ${e.starts_at.slice(11, 16)}${e.venue ? `, ${e.venue}` : ""}${e.city ? `, ${e.city}` : ""}.`,
    m.artists?.length ? `Pe scenă: ${m.artists.join(", ")}.` : "",
    m.gratuit ? "Intrarea e liberă." : (m.categories ?? []).length ? `Bilete: ${(m.categories ?? []).map((c) => `${c.name} ${lei(c.price)} ${(m.currency ?? "RON") === "RON" ? "lei" : m.currency}`).join(", ")}.` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…`);

export function listing(e: EventRow): Listing {
  const m = metaOf(e);
  const p = pubOf(m);
  const descriere = (p.descriere ?? "").trim() || defaultDescription(e);
  return {
    titlu: e.name, data: e.starts_at.slice(0, 10), ora: e.starts_at.slice(11, 16), loc: e.venue ?? "", oras: e.city ?? "",
    descriere, rezumat: cut(descriere, 160),
    categorii: (m.categories ?? []).map((c) => ({ nume: c.name, pret: c.price, moneda: m.currency ?? "RON", locuri: c.capacity })),
    capacitate: e.capacity ?? null, varsta: p.varsta ?? null, deschidere: p.deschidere ?? null, afis: Boolean(m.poster), gratuit: Boolean(m.gratuit),
  };
}

/** Variantele de text pe lungimi: platformele au câmpuri de lungimi diferite; nu presupunem formularul exact al vreuneia. */
export function variants(l: Listing): { id: string; label: string; max: number; text: string }[] {
  return [
    { id: "titlu", label: "Titlu", max: 80, text: cut(l.titlu, 80) },
    { id: "rezumat", label: "Rezumat (liste, social, newsletter)", max: 160, text: l.rezumat },
    { id: "standard", label: "Descriere standard", max: 1000, text: cut(l.descriere, 1000) },
    { id: "completa", label: "Descriere completă", max: 5000, text: cut(l.descriere, 5000) },
  ];
}

export function listingCsv(l: Listing): string {
  const cell = (v: unknown) => { const s = v == null ? "" : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["Titlu", "Data", "Ora", "Locație", "Oraș", "Capacitate", "Vârstă", "Deschidere porți", "Categorie", "Preț", "Monedă", "Locuri", "Rezumat", "Descriere"];
  const rows = (l.categorii.length ? l.categorii : [{ nume: l.gratuit ? "Intrare liberă" : "", pret: 0, moneda: "", locuri: 0 }]).map((c) =>
    [l.titlu, l.data, l.ora, l.loc, l.oras, l.capacitate, l.varsta, l.deschidere, c.nume, c.pret || "", c.moneda, c.locuri || "", l.rezumat, l.descriere].map(cell).join(";"));
  return [head.join(";"), ...rows].join("\r\n");
}

// ───────────── Verificări înainte de publicare (funcții pure, testate) ─────────────

export type CheckInput = {
  date: string; today: string; venue: string | null; capacity: number | null; free: boolean;
  categories: { name: string; price: number; capacity: number }[];
  channels: { id: string; name: string; procent: number | null; plata_zile: number | null; email: string | null; cota: number | null }[];
  description: string; poster: boolean;
};
export type Check = { id: string; ok: boolean; level: "blocheaza" | "atentie"; text: string };

export function prepublishChecks(x: CheckInput): Check[] {
  const out: Check[] = [];
  const add = (id: string, ok: boolean, level: Check["level"], text: string) => out.push({ id, ok, level, text });
  add("data", x.date >= x.today, "blocheaza", x.date >= x.today ? `Data: ${dateRo(x.date)}` : "Data evenimentului a trecut");
  add("loc", Boolean(x.venue?.trim()), "blocheaza", x.venue?.trim() ? `Locația: ${x.venue}` : "Lipsește locația");
  add("capacitate", (x.capacity ?? 0) > 0, "blocheaza", (x.capacity ?? 0) > 0 ? `Capacitate: ${lei(x.capacity!)} locuri` : "Lipsește capacitatea");
  if (!x.free) {
    const unpriced = x.categories.filter((c) => !(c.price > 0));
    add("preturi", x.categories.length > 0 && !unpriced.length, "blocheaza",
      !x.categories.length ? "Nu ai nicio categorie de bilete" : unpriced.length ? `Fără preț: ${unpriced.map((c) => c.name).join(", ")}` : `${x.categories.length} categorii, toate cu preț`);
    const sum = x.categories.reduce((a, c) => a + (c.capacity || 0), 0);
    if (x.capacity && sum) add("categorii-capacitate", sum <= x.capacity, "blocheaza", sum <= x.capacity ? `Categoriile însumează ${lei(sum)} din ${lei(x.capacity)} locuri` : `Categoriile au ${lei(sum)} locuri, peste capacitatea de ${lei(x.capacity)}`);
  }
  const noFee = x.channels.filter((c) => !(c.procent && c.procent > 0));
  if (x.channels.length) add("comision", !noFee.length, "atentie", noFee.length ? `Fără comision din contract: ${noFee.map((c) => c.name).join(", ")} (fără el nu putem verifica decontul)` : "Comisionul e trecut pentru toate platformele");
  const noTerms = x.channels.filter((c) => c.plata_zile == null);
  if (x.channels.length) add("plata", !noTerms.length, "atentie", noTerms.length ? `Fără termen de plată: ${noTerms.map((c) => c.name).join(", ")}` : "Termenul de plată e trecut pentru toate platformele");
  const quotas = x.channels.reduce((a, c) => a + (c.cota ?? 0), 0);
  if (quotas && x.capacity) add("cote", quotas <= x.capacity, "blocheaza", quotas <= x.capacity ? `Cotele pe canale: ${lei(quotas)} din ${lei(x.capacity)} locuri` : `Cotele pe canale însumează ${lei(quotas)}, peste capacitatea de ${lei(x.capacity)}: același loc s-ar putea vinde de două ori`);
  add("descriere", x.description.trim().length >= 60, "atentie", x.description.trim().length >= 60 ? "Descrierea e gata" : "Descrierea e prea scurtă (sub 60 de caractere)");
  add("afis", x.poster, "atentie", x.poster ? "Afișul e încărcat" : "Lipsește afișul");
  return out;
}

/** Ce îi lipsește unui canal ca să poată fi pus live. */
export function missingFor(c: CheckInput["channels"][number], x: Pick<CheckInput, "categories" | "free" | "poster" | "description">): string[] {
  const out: string[] = [];
  if (!x.free && (!x.categories.length || x.categories.some((k) => !(k.price > 0)))) out.push("prețuri");
  if (!x.poster) out.push("afiș");
  if (x.description.trim().length < 60) out.push("descriere");
  if (!(c.procent && c.procent > 0)) out.push("comision");
  if (c.plata_zile == null) out.push("termen de plată");
  if (!c.email) out.push("adresă de contact");
  return out;
}

// ───────────── Cote pe canale și sugestii (funcție pură, testată) ─────────────

export type AllocInput = { id: string; name: string; cota: number | null; sold: number; rate14: number }[];
export type AllocRow = { id: string; name: string; cota: number | null; sold: number; rate14: number; expected: number; left: number | null; pct: number | null; soldOutIn: number | null };
export type Move = { from: string; to: string; tickets: number; why: string };

/** Pentru fiecare canal: cât a vândut din cotă, ritmul din ultimele 14 zile, cât ar mai vinde până la eveniment și dacă
 *  rămâne cu bilete nevândute sau rămâne fără. Sugestia: mută biletele care ar rămâne nevândute la canalul lent la
 *  canalul care ar rămâne fără, rotunjit la 10. */
export function allocation(rows: AllocInput, daysLeft: number): { rows: AllocRow[]; moves: Move[] } {
  const out: AllocRow[] = rows.map((r) => {
    const expected = Math.round(r.rate14 * Math.max(0, daysLeft));
    const left = r.cota == null ? null : r.cota - r.sold;
    return {
      ...r, expected, left,
      pct: r.cota ? Math.min(100, Math.round((r.sold / r.cota) * 100)) : null,
      soldOutIn: r.cota != null && r.rate14 > 0 && left! > 0 ? Math.ceil(left! / r.rate14) : r.cota != null && left! <= 0 ? 0 : null,
    };
  });
  const surplus = out.filter((r) => r.left != null && r.left - r.expected > 0).map((r) => ({ r, n: r.left! - r.expected })).sort((a, b) => b.n - a.n);
  const short = out.filter((r) => r.left != null && r.expected - r.left > 0).map((r) => ({ r, n: r.expected - r.left! })).sort((a, b) => b.n - a.n);
  const moves: Move[] = [];
  for (const s of short) {
    let need = s.n;
    for (const p of surplus) {
      if (need <= 0) break;
      const give = Math.floor(Math.min(need, p.n) / 10) * 10;
      if (give < 10) continue;
      moves.push({
        from: p.r.id, to: s.r.id, tickets: give,
        why: `${s.r.name} vinde ${Math.round(s.r.rate14 * 10) / 10} bilete pe zi și rămâne fără cotă în ${s.r.soldOutIn ?? 0} zile; ${p.r.name} vinde ${Math.round(p.r.rate14 * 10) / 10} pe zi și ar rămâne cu ~${lei(p.n)} bilete nevândute la eveniment.`,
      });
      p.n -= give; need -= give;
    }
  }
  return { rows: out, moves };
}

// ───────────── Starea pe server: canale, linkuri, cote ─────────────

export type ChannelView = {
  channel: Channel; pub: PubChannel; missing: string[]; sold: number; rate14: number; link: { code: string; clicks: number } | null;
  procent: number | null; plata_zile: number | null; email: string | null;
};

export function channelViews(e: EventRow, userId: number, now: string): ChannelView[] {
  const m = metaOf(e);
  const pub = pubOf(m);
  const l = listing(e);
  const db = getDb();
  const sold = new Map((db.prepare(
    `SELECT l.platform_id p, SUM(l.tickets) t, SUM(CASE WHEN l.sold_on > date(?, '-14 days') THEN l.tickets ELSE 0 END) r
     FROM sales_lines l JOIN sales_reports r ON r.id = l.report_id AND r.status = 'confirmat' WHERE l.event_id = ? GROUP BY l.platform_id`,
  ).all(now, e.id) as { p: string; t: number; r: number }[]).map((x) => [x.p, x]));
  const myLinks = [...links(userId, e.id), ...(userId ? links(0, e.id) : [])];
  return eventChannels(e, userId).filter((c) => c.kind === "platforma").map((c) => {
    const p = pub.canale?.[c.id] ?? { status: "ceruta" as const };
    const ct = m.contracts?.[c.id];
    const input = { id: c.id, name: c.name, procent: ct?.procent ?? null, plata_zile: ct?.plata_zile ?? null, email: ct?.email ?? c.email ?? null, cota: p.cota ?? null };
    const lk = p.link ? myLinks.find((x) => x.code === p.link) : undefined;
    return {
      channel: c, pub: p, sold: sold.get(c.id)?.t ?? 0, rate14: (sold.get(c.id)?.r ?? 0) / 14,
      missing: missingFor(input, { categories: m.categories ?? [], free: Boolean(m.gratuit), poster: l.afis, description: l.descriere }),
      link: lk ? { code: lk.code, clicks: lk.clicks } : null, procent: input.procent, plata_zile: input.plata_zile, email: input.email,
    };
  });
}

export function checksFor(e: EventRow, userId: number, now: string): Check[] {
  const m = metaOf(e);
  const l = listing(e);
  const views = channelViews(e, userId, now);
  return prepublishChecks({
    date: e.starts_at.slice(0, 10), today: now, venue: e.venue, capacity: e.capacity, free: Boolean(m.gratuit),
    categories: m.categories ?? [], description: l.descriere, poster: l.afis,
    channels: views.map((v) => ({ id: v.channel.id, name: v.channel.name, procent: v.procent, plata_zile: v.plata_zile, email: v.email, cota: v.pub.cota ?? null })),
  });
}

export function savePublicare(eventId: string, f: (p: Publicare) => void) {
  saveMeta(eventId, (m) => {
    const mm = m as EventMeta & { publicare?: Publicare };
    const p = mm.publicare ?? {};
    f(p);
    mm.publicare = p;
  });
}

/** Schimbă stadiul unui canal. Live cere linkul public de bilete; la primul live, creăm linkul HubStage de tracking. */
export function setChannelStatus(e: EventRow, user: { id: number }, platformId: string, status: ChannelStatus, url?: string, motiv?: string) {
  const ch = eventChannels(e, user.id).find((c) => c.id === platformId);
  if (!ch) throw new Error("canalul nu face parte din eveniment");
  let target: URL | null = null;
  if (status === "live") {
    try { target = new URL((url ?? "").trim()); } catch { throw new Error(`Pentru „live” trece linkul public de bilete de la ${ch.name} (https://…)`); }
    if (!/^https?:$/.test(target.protocol)) throw new Error("linkul de bilete trebuie să înceapă cu https://");
  }
  const cur = pubOf(metaOf(e)).canale?.[platformId];
  let code = cur?.link;
  if (target && (!code || cur?.url !== target.toString())) {
    code = createLink(user.id, { eventId: e.id, label: `Bilete ${ch.name}`, target: target.toString(), source: ch.name, medium: "ticketing", campaign: "lansare" }).code;
  }
  savePublicare(e.id, (p) => {
    p.canale = { ...(p.canale ?? {}), [platformId]: { ...(p.canale?.[platformId] ?? {}), status, url: target?.toString() ?? cur?.url, link: code, at: new Date().toISOString(), motiv: status === "respinsa" ? motiv?.slice(0, 200) : undefined } };
  });
}

export function setQuota(eventId: string, platformId: string, cota: number | null) {
  if (cota != null && (!Number.isInteger(cota) || cota < 0)) throw new Error("cota: un număr întreg de bilete");
  savePublicare(eventId, (p) => {
    const c = p.canale?.[platformId] ?? { status: "ceruta" as const };
    p.canale = { ...(p.canale ?? {}), [platformId]: { ...c, cota: cota ?? undefined } };
  });
}

/** Simulare: platformele cărora le-am cerut configurarea „răspund” că au configurat evenimentul. */
export function simulateReplies(e: EventRow, userId: number): number {
  const views = channelViews(e, userId, new Date().toISOString().slice(0, 10));
  const pending = views.filter((v) => v.pub.status === "ceruta");
  if (!pending.length) return 0;
  savePublicare(e.id, (p) => {
    for (const v of pending) p.canale = { ...(p.canale ?? {}), [v.channel.id]: { ...(p.canale?.[v.channel.id] ?? { status: "ceruta" }), status: "configurata", at: new Date().toISOString() } };
  });
  return pending.length;
}

/** Rezumatul pentru cardul „Lansare” și pentru „De rezolvat” din Tablou. */
export function launchSummary(e: EventRow, userId: number, now: string) {
  const views = channelViews(e, userId, now);
  const checks = checksFor(e, userId, now);
  return {
    channels: views.length,
    live: views.filter((v) => v.pub.status === "live").length,
    notLive: views.filter((v) => v.pub.status !== "live").map((v) => v.channel.name),
    blocking: checks.filter((c) => !c.ok && c.level === "blocheaza").length,
    warnings: checks.filter((c) => !c.ok && c.level === "atentie").length,
  };
}

/** Publicarea demo: canalele live cu linkuri fictive (.example) și cote proporționale cu vânzările. */
export function demoPublicare(e: { id: string; capacity: number; sales: { platform: string; tickets: number }[] }): Publicare {
  const tot = e.sales.reduce((a, s) => a + s.tickets, 0) || 1;
  const canale: Record<string, PubChannel> = {};
  e.sales.forEach((s) => {
    canale[s.platform] = {
      // Un canal cu vânzări e, evident, live; fără vânzări încă, doar configurat.
      status: s.tickets > 0 ? "live" : "configurata",
      url: s.tickets > 0 ? `https://bilete.example/${s.platform}/${e.id}` : undefined,
      cota: Math.floor(((e.capacity * s.tickets) / tot) / 10) * 10,
    };
  });
  return { canale };
}
