import type { DatabaseSync } from "node:sqlite";

// Publicul demo pentru ecranul Marketing: persoane fictive (domeniul rezervat example.com), cumpărători ai
// evenimentelor demo pe mai multe platforme (unii pe două), cu consimțământ la ~60%, surse utm, coduri promo, linkuri de
// tracking cu clicuri, două segmente și o campanie pregătită.

const FIRST = ["Ana", "Andrei", "Ioana", "Mihai", "Elena", "Radu", "Maria", "Alexandru", "Cristina", "Bogdan", "Diana", "Vlad", "Irina", "Sorin", "Larisa", "Tudor", "Oana", "Paul", "Bianca", "Dragoș", "Raluca", "Cosmin", "Teodora", "Victor", "Alina", "Matei", "Corina", "Ștefan", "Roxana", "Lucian"];
const LAST = ["Popescu", "Ionescu", "Stan", "Dumitru", "Marin", "Tudor", "Stoica", "Radu", "Munteanu", "Barbu", "Neagu", "Cristea", "Lazăr", "Florea", "Matei", "Dinu", "Ene", "Toma", "Sima", "Pavel"];
const CITIES = ["București", "București", "București", "Cluj-Napoca", "Cluj-Napoca", "Iași", "Timișoara", "Brașov", "Constanța", "Sibiu", "Oradea", "Craiova", "Ploiești"];
const SOURCES: [string, string, string, number][] = [
  ["instagram", "social", "lansare", 0.24], ["facebook", "paid", "retargeting", 0.16], ["tiktok", "social", "teaser", 0.1],
  ["google", "cpc", "brand", 0.1], ["newsletter", "email", "early-bird", 0.12], ["", "", "", 0.28],
];
const LABEL: Record<string, string> = { instagram: "Bio + story Instagram", facebook: "Reclame Meta", tiktok: "TikTok teaser", google: "Google Ads", newsletter: "Newsletter" };
const REF: Record<string, string> = { instagram: "l.instagram.com", facebook: "m.facebook.com", tiktok: "www.tiktok.com", google: "www.google.com", newsletter: "" };

function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const ascii = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Publicul demo al unui cont: cumpărătorii evenimentelor lui (cu vânzări), linkuri de tracking, segmente și o campanie
 * pregătită. `urls`: pagina de bilete a fiecărui eveniment (ținta linkurilor). Presupune că acel cont nu are încă public.
 */
export function seedMarketingDemo(db: DatabaseSync, owner: number, opts: { eventIds: string[]; contacts?: number; urls?: Record<string, string>; campaignEvent?: string }) {
  if (!opts.eventIds.length) return;
  const ph = opts.eventIds.map(() => "?").join(",");
  const events = db.prepare(
    `SELECT e.id, e.name, e.meta, MIN(l.sold_on) a, MAX(l.sold_on) b FROM events e JOIN sales_lines l ON l.event_id = e.id
     WHERE e.id IN (${ph}) AND l.sold_on IS NOT NULL GROUP BY e.id ORDER BY e.starts_at`,
  ).all(...opts.eventIds) as { id: string; name: string; meta: string; a: string; b: string }[];
  if (!events.length) return;
  const r = rng(424242);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const shuffle = <T,>(xs: T[]) => xs.map((x) => [x, r()] as const).sort((p, q) => p[1] - q[1]).map((p) => p[0]);
  const insC = db.prepare(`INSERT INTO contacts (owner_id, email, first_name, last_name, city, consent, consent_source, demo) VALUES (${owner}, ?, ?, ?, ?, ?, ?, 1)`);
  const insO = db.prepare(
    `INSERT INTO contact_orders (contact_id, event_id, platform_id, order_ref, category, tickets, amount, ordered_on, utm_source, utm_medium, utm_campaign, promo_code, demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
  );
  const meta = (m: string) => JSON.parse(m) as { contracts?: Record<string, unknown>; categories?: { name: string; price: number }[] };
  const source = () => { let x = r(); for (const s of SOURCES) { if ((x -= s[3]) <= 0) return s; } return SOURCES[SOURCES.length - 1]; };
  const dayIn = (a: string, b: string) => {
    const span = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
    return new Date(Date.parse(a) + Math.floor(r() * (span + 1)) * 86400000).toISOString().slice(0, 10);
  };
  let n = 0;
  // Rulează în tranzacția seed-ului (seed() → tx): totul sau nimic.
  {
    for (let i = 0; i < (opts.contacts ?? 2500); i++) {
      const f = pick(FIRST), l = pick(LAST);
      const consent = r() < 0.6 ? 1 : 0;
      const id = Number(insC.run(`${ascii(f)}.${ascii(l)}${i}.${owner}@example.com`, f, l, pick(CITIES), consent, consent ? "export platformă" : null).lastInsertRowid);
      // 1–3 evenimente; o parte cumpără același eveniment pe două platforme.
      const x = r();
      for (const e of shuffle(events).slice(0, x < 0.65 ? 1 : x < 0.88 ? 2 : 3)) {
        const m = meta(e.meta);
        const plats = Object.keys(m.contracts ?? {});
        const cats = m.categories?.length ? m.categories : [{ name: "General", price: 100 }];
        const used = shuffle(plats).slice(0, plats.length > 1 && r() < 0.15 ? 2 : 1);
        for (const p of used.length ? used : [null]) {
          const c = pick(cats);
          const t = r() < 0.7 ? 1 : r() < 0.9 ? 2 : 4;
          const [s, md, cp] = source();
          const promo = !s && r() < 0.35 ? pick(["EARLY10", "STUDENT", "FANCLUB", "RADIO20"]) : null;
          insO.run(id, e.id, p, `D-${10000 + n++}`, c.name, t, Math.round(c.price * t * (promo ? 0.9 : 1) * 100) / 100, dayIn(e.a, e.b), s || null, md || null, cp || null, promo);
        }
      }
    }
    // Linkuri de tracking (cu clicuri) pe sursele de mai sus, pentru fiecare eveniment demo cu vânzări.
    const insL = db.prepare(`INSERT INTO tracking_links (owner_id, event_id, code, label, target, utm_source, utm_medium, utm_campaign, spend, demo) VALUES (${owner}, ?, ?, ?, ?, ?, ?, ?, ?, 1)`);
    const insK = db.prepare("INSERT INTO link_clicks (link_id, at, referrer_host) VALUES (?, ?, ?)");
    let k = 0;
    for (const e of events) {
      const orders = db.prepare("SELECT utm_source s, utm_medium m, utm_campaign c, COUNT(*) n, SUM(amount) v FROM contact_orders WHERE event_id = ? AND utm_source IS NOT NULL GROUP BY s, c").all(e.id) as { s: string; m: string; c: string; n: number; v: number }[];
      for (const o of orders) {
        // Bugetul plătit: ROAS realist (google brand ~6×, facebook ~3×, tiktok aproape de prag), ca tabelul să spună ceva.
        const roas = o.s === "google" ? 5 + r() * 2 : o.s === "facebook" ? 2.5 + r() * 1.5 : 1.1 + r() * 0.6;
        const spend = ["facebook", "google", "tiktok"].includes(o.s) ? Math.round(o.v / roas) : null;
        const lid = Number(insL.run(e.id, `${owner.toString(36)}${(k++).toString(36)}${e.id.replace(/[^a-z0-9]/g, "").slice(0, 4)}`.slice(0, 16), LABEL[o.s] ?? o.s, opts.urls?.[e.id] ?? `https://bilete.example/${e.id}`, o.s, o.m, o.c, spend).lastInsertRowid);
        const clicks = Math.round(o.n * (8 + r() * 14));
        for (let j = 0; j < clicks; j++) insK.run(lid, `${dayIn(e.a, e.b)} ${String(8 + Math.floor(r() * 15)).padStart(2, "0")}:00:00`, REF[o.s] || null);
      }
    }
    // O campanie trimisă (simulat) către cumpărătorii primului eveniment și două segmente salvate.
    const e0 = events.find((x) => x.id === opts.campaignEvent) ?? events[0];
    const seg = (cons: number) => (db.prepare("SELECT COUNT(DISTINCT c.id) n FROM contacts c JOIN contact_orders o ON o.contact_id = c.id WHERE o.event_id = ? AND c.consent = ? AND c.owner_id = ?").get(e0.id, cons, owner) as { n: number }).n;
    db.prepare(
      `INSERT INTO campaigns (owner_id, event_id, subject, body, filters, segment_name, status, sent_at, recipients, excluded, simulated, demo)
       VALUES (?, ?, ?, ?, ?, ?, 'pregatita', NULL, ?, ?, 1, 1)`,
    ).run(owner, e0.id, `Ultimele bilete la ${e0.name}`, "Salut, {prenume}!\n\nMai sunt puține locuri la {eveniment}. Ia-ți biletul de aici: {link}", JSON.stringify({ eveniment: e0.id }), `Cumpărători ${e0.name}`, seg(1), seg(0));
    const insS = db.prepare(`INSERT INTO segments (owner_id, name, filters, demo) VALUES (${owner}, ?, ?, 1)`);
    insS.run("Fani fideli (≥ 2 evenimente)", JSON.stringify({ minEvenimente: 2 }));
    insS.run("Cheltuie mult (≥ 400 lei)", JSON.stringify({ minCheltuit: 400 }));
  }
}
