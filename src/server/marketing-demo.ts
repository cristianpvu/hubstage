import type { DatabaseSync } from "node:sqlite";

// Publicul demo pentru ecranul Marketing: ~400 de persoane fictive (domeniul rezervat example.com), cumpărători ai
// evenimentelor demo pe mai multe platforme (unii pe două), cu consimțământ la ~60%, surse utm, coduri promo, linkuri de
// tracking cu clicuri, două segmente și o campanie. Idempotent: rulează doar dacă nu există încă date demo de marketing.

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

export function seedMarketingDemo(db: DatabaseSync) {
  // Versiunea datelor demo: la o versiune nouă, datele demo vechi se șterg și se refac (datele reale nu se ating).
  const V = "2";
  const had = db.prepare("SELECT value FROM kv WHERE key = 'marketing.demo_v'").get() as { value: string } | undefined;
  if (had?.value !== V) {
    db.prepare("DELETE FROM campaigns WHERE demo = 1").run();
    db.prepare("DELETE FROM link_clicks WHERE link_id IN (SELECT id FROM tracking_links WHERE demo = 1)").run();
    db.prepare("DELETE FROM tracking_links WHERE demo = 1").run();
    db.prepare("DELETE FROM segments WHERE demo = 1").run();
    db.prepare("DELETE FROM contact_orders WHERE demo = 1").run();
    db.prepare("DELETE FROM contacts WHERE demo = 1").run();
    db.prepare("INSERT INTO kv (key, value) VALUES ('marketing.demo_v', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(V);
  }
  if ((db.prepare("SELECT COUNT(*) n FROM contacts WHERE demo = 1").get() as { n: number }).n > 0) return;
  const events = db.prepare(
    `SELECT e.id, e.name, e.meta, MIN(l.sold_on) a, MAX(l.sold_on) b FROM events e JOIN sales_lines l ON l.event_id = e.id
     WHERE json_extract(e.meta,'$.demo') = 1 AND l.sold_on IS NOT NULL GROUP BY e.id ORDER BY e.starts_at`,
  ).all() as { id: string; name: string; meta: string; a: string; b: string }[];
  if (!events.length) return;
  const r = rng(424242);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const shuffle = <T,>(xs: T[]) => xs.map((x) => [x, r()] as const).sort((p, q) => p[1] - q[1]).map((p) => p[0]);
  const insC = db.prepare("INSERT INTO contacts (owner_id, email, first_name, last_name, city, consent, consent_source, demo) VALUES (0, ?, ?, ?, ?, ?, ?, 1)");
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
    for (let i = 0; i < 2500; i++) {
      const f = pick(FIRST), l = pick(LAST);
      const consent = r() < 0.6 ? 1 : 0;
      const id = Number(insC.run(`${ascii(f)}.${ascii(l)}${i}@example.com`, f, l, pick(CITIES), consent, consent ? "export platformă (demo)" : null).lastInsertRowid);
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
    const insL = db.prepare("INSERT INTO tracking_links (owner_id, event_id, code, label, target, utm_source, utm_medium, utm_campaign, spend, demo) VALUES (0, ?, ?, ?, ?, ?, ?, ?, ?, 1)");
    const insK = db.prepare("INSERT INTO link_clicks (link_id, at, referrer_host) VALUES (?, ?, ?)");
    let k = 0;
    for (const e of events) {
      const orders = db.prepare("SELECT utm_source s, utm_medium m, utm_campaign c, COUNT(*) n, SUM(amount) v FROM contact_orders WHERE event_id = ? AND utm_source IS NOT NULL GROUP BY s, c").all(e.id) as { s: string; m: string; c: string; n: number; v: number }[];
      for (const o of orders) {
        // Bugetul plătit: ROAS realist (google brand ~6×, facebook ~3×, tiktok aproape de prag), ca tabelul să spună ceva.
        const roas = o.s === "google" ? 5 + r() * 2 : o.s === "facebook" ? 2.5 + r() * 1.5 : 1.1 + r() * 0.6;
        const spend = ["facebook", "google", "tiktok"].includes(o.s) ? Math.round(o.v / roas) : null;
        const lid = Number(insL.run(e.id, `d${(k++).toString(36)}${e.id.slice(0, 3)}`, LABEL[o.s] ?? o.s, `https://bilete.example/${e.id}`, o.s, o.m, o.c, spend).lastInsertRowid);
        const clicks = Math.round(o.n * (8 + r() * 14));
        for (let j = 0; j < clicks; j++) insK.run(lid, `${dayIn(e.a, e.b)} ${String(8 + Math.floor(r() * 15)).padStart(2, "0")}:00:00`, REF[o.s] || null);
      }
    }
    // O campanie trimisă (simulat) către cumpărătorii primului eveniment și două segmente salvate.
    const e0 = events[0];
    const seg = (cons: number) => (db.prepare("SELECT COUNT(DISTINCT c.id) n FROM contacts c JOIN contact_orders o ON o.contact_id = c.id WHERE o.event_id = ? AND c.consent = ? AND c.demo = 1").get(e0.id, cons) as { n: number }).n;
    db.prepare(
      `INSERT INTO campaigns (owner_id, event_id, subject, body, filters, segment_name, status, sent_at, recipients, excluded, simulated, demo)
       VALUES (0, ?, ?, ?, ?, ?, 'trimisa', ?, ?, ?, 1, 1)`,
    ).run(e0.id, `Ultimele bilete la ${e0.name}`, "Salut, {prenume}!\n\nMai sunt puține locuri la {eveniment}. Ia-ți biletul de aici: {link}", JSON.stringify({ eveniment: e0.id }), `Cumpărători ${e0.name}`, `${e0.b} 10:00:00`, seg(1), seg(0));
    const insS = db.prepare("INSERT INTO segments (owner_id, name, filters, demo) VALUES (0, ?, ?, 1)");
    insS.run("Fani fideli (≥ 2 evenimente)", JSON.stringify({ minEvenimente: 2 }));
    insS.run("Cheltuie mult (≥ 400 lei)", JSON.stringify({ minCheltuit: 400 }));
  }
}
