import type { DatabaseSync } from "node:sqlite";
import { venuesFile, zoneCapacities } from "./venues.ts";
import { demoPublicare } from "./publicare.ts";

// Datele demo din design (design/design/*.html): evenimente, vânzări pe zile și categorii, rapoarte, viramente.
// Totul e fictiv și marcat `demo` în meta sau în extraction, ca să poată fi șters oricând fără să atingă date reale.
// Aici NU există nicio cotă legală: comisioanele sunt termeni contractuali cu platformele (date ale evenimentului),
// iar taxele se calculează doar din regulile verificate (src/server/legal/rules.ts).

export const DEMO_VERSION = 7;

type Cat = { name: string; price: number; capacity: number };
type Contract = { procent: number; ref: string; moneda?: string };
/**
 * Vânzările unei platforme. `prices`: platforma vinde în altă monedă decât evenimentul, la prețurile de aici (în
 * moneda ei), stabilite de organizator pe categorie; viramentele vin în moneda contractului.
 */
type PlatformSales = { platform: string; tickets: number; retained: number; kind: "link" | "pdf" | "xls" | "captura"; currency?: string; prices?: Record<string, number> };
export type DemoEvent = {
  id: string; name: string; venue: string; city: string; starts_at: string; capacity: number; accent: string;
  kind: string; outdoor: number; status: "vanzare" | "presale" | "inchis" | "decont_deschis"; poster: string; tagline: string;
  categories: Cat[]; contracts: Record<string, Contract>; sales: PlatformSales[]; from: string; to: string; peak?: string;
  pendingPlatforms?: string[]; reviewLast?: string;
  /** Momente de marketing (pe graficul de ritm din Tablou) și ținta organizatorului. */
  momente?: { data: string; eticheta: string }[]; tinta?: { bilete?: number; lei?: number };
  /** Bugetul demo (Buget): deal-ul cu artistul, costurile și alte venituri. Fictiv. */
  buget?: { deal: { tip: "fix" | "procent" | "versus"; garantie: number; procent: number; avans: number; artist?: string }; costuri: { id: string; categorie: string; nume: string; suma: number; platit: boolean }[]; venituri: { id: string; nume: string; suma: number; incasat: boolean }[] };
  /** Abonamente vândute în rate (câte planuri), pentru ecranul Bani. */
  installments?: number;
  /** Sala cu loc numerotat: categoriile sunt zonele ei, cu prețul de aici și locurile din hartă. */
  hall?: { id: string; prices: Record<string, number> };
  /** Afișul (o imagine din public/) și linkurile publice pe canale (platformă → URL). */
  image?: string; urls?: Record<string, string>;
  /** Artiștii străini: nume, țara rezidenței fiscale, formă, onorariu, monedă, certificat de rezidență, ziua plății. */
  artists?: [string, string, "persoana_fizica" | "firma", number, string, 0 | 1, string | null][];
  /** O cerere de ofertă trimisă platformelor noi, cu răspunsurile primite (pentru comparatorul de oferte). */
  rfq?: { note: string; at: string };
  /** Rapoartele programate către parteneri (agent, sponsor). */
  share?: { email: string; scope: string; freq: string }[];
};

export const LEGACY_EVENTS: DemoEvent[] = [
  {
    id: "best-of-vienna", name: "Best of Vienna", venue: "Sala Palatului", city: "București", starts_at: "2026-12-16T19:30:00",
    artists: [["Ansamblu invitat", "AT", "firma", 32000, "EUR", 1, "2026-12-10"]],
    capacity: 4000, accent: "#7B5CFF", kind: "concert", outdoor: 0, status: "vanzare", poster: "rings", tagline: "Johann Strauss Ensemble",
    hall: { id: "sala-palatului", prices: { "Cat. 1": 390, "Cat. 2": 290, "Cat. 3": 200, Balcon: 150 } },
    categories: [],
    contracts: {
      iabilet: { procent: 5.5, ref: "contractul nr. 118/2026, art. 4" },
      eventim: { procent: 6.5, ref: "contractul nr. 2026-0931, art. 7" },
      entertix: { procent: 6, ref: "contractul nr. 482/2026, art. 5.1" },
      roticket: { procent: 6, ref: "contractul nr. 77/2026, art. 3" },
    },
    sales: [
      { platform: "iabilet", tickets: 1284, retained: 5.5, kind: "link" },
      { platform: "eventim", tickets: 902, retained: 6.5, kind: "pdf" },
      { platform: "entertix", tickets: 611, retained: 7.2, kind: "xls" },
      { platform: "roticket", tickets: 315, retained: 6, kind: "captura" },
    ],
    from: "2026-11-13", to: "2026-12-12", peak: "2026-12-01", momente: [{ data: "2026-11-30", eticheta: "Reclamă Meta, 2 zile" }], pendingPlatforms: ["roticket"], reviewLast: "roticket",
    buget: {
      deal: { tip: "procent", garantie: 0, procent: 55, avans: 20000, artist: "Ansamblu invitat" },
      costuri: [
        { id: "b1", categorie: "Sală", nume: "Chirie Sala Palatului", suma: 38000, platit: true },
        { id: "b2", categorie: "Producție (sunet, lumini, scenă)", nume: "Sunet și lumini", suma: 9000, platit: false },
        { id: "b3", categorie: "Transport și cazare artiști", nume: "Autocar și hotel", suma: 12000, platit: false },
      ],
      venituri: [{ id: "bv1", nume: "Program de sală vândut (estimat)", suma: 4000, incasat: false }],
    }
  },
  {
    id: "gala-de-craciun", name: "Gala de Crăciun", venue: "Ateneul Român", city: "București", starts_at: "2026-12-22T19:00:00",
    capacity: 800, accent: "#F2384A", kind: "concert", outdoor: 0, status: "vanzare", poster: "stars", tagline: "Corul și Orchestra Lyra",
    hall: { id: "ateneul-roman", prices: { Parter: 480, Balcon: 360 } },
    categories: [],
    contracts: {
      eventim: { procent: 6.5, ref: "contractul nr. 2026-1104, art. 7" },
      entertix: { procent: 6, ref: "contractul nr. 503/2026, art. 5.1" },
    },
    sales: [
      { platform: "eventim", tickets: 452, retained: 6.5, kind: "pdf" },
      { platform: "entertix", tickets: 300, retained: 6, kind: "xls" },
    ],
    from: "2026-10-20", to: "2026-12-12", peak: "2026-11-28",
    momente: [{ data: "2026-11-27", eticheta: "Black Friday −15%" }, { data: "2026-12-05", eticheta: "Newsletter Moș Nicolae" }],
    buget: {
      deal: { tip: "procent", garantie: 0, procent: 60, avans: 30000, artist: "Cor și orchestră" },
      costuri: [
        { id: "g1", categorie: "Sală", nume: "Chirie Ateneu", suma: 42000, platit: true },
        { id: "g2", categorie: "Personal și securitate", nume: "Plasatori și pază", suma: 6500, platit: false },
        { id: "g3", categorie: "Marketing", nume: "Campanie Black Friday", suma: 7000, platit: true },
      ],
      venituri: [{ id: "gv1", nume: "Sponsor de Crăciun", suma: 25000, incasat: true }],
    },
    tinta: { bilete: 800 }
  },
  {
    id: "jazz-in-the-park", name: "Jazz in the Park", venue: "Parcul Etnografic", city: "Cluj-Napoca", starts_at: "2027-06-26T18:00:00",
    artists: [["Cvartet de jazz", "FR", "firma", 12000, "EUR", 1, "2026-12-05"], ["Solistă invitată", "GB", "persoana_fizica", 4500, "EUR", 0, null]],
    capacity: 12000, accent: "#12A877", kind: "festival", outdoor: 1, status: "presale", poster: "sun", tagline: "3 zile · 18 trupe",
    categories: [{ name: "Abonament 3 zile", price: 290, capacity: 6000 }, { name: "O zi", price: 150, capacity: 6000 }],
    contracts: {
      iabilet: { procent: 5.5, ref: "contractul nr. 131/2026, art. 4" },
      // Eventim vinde festivalul și în străinătate, în euro, și virează în euro (contract în EUR).
      eventim: { procent: 6.5, ref: "contractul nr. 2026-1188, art. 7", moneda: "EUR" },
      roticket: { procent: 6, ref: "contractul nr. 81/2026, art. 3" },
    },
    sales: [
      { platform: "iabilet", tickets: 1380, retained: 5.5, kind: "link" },
      { platform: "eventim", tickets: 720, retained: 6.5, kind: "pdf", currency: "EUR", prices: { "Abonament 3 zile": 59, "O zi": 29 } },
      { platform: "roticket", tickets: 380, retained: 6, kind: "captura" },
    ],
    from: "2026-11-20", to: "2026-12-12", peak: "2026-11-27",
    buget: {
      deal: { tip: "fix", garantie: 420000, procent: 0, avans: 150000, artist: "Line-up 18 trupe" },
      costuri: [
        { id: "j1", categorie: "Sală", nume: "Teren și autorizări", suma: 60000, platit: true },
        { id: "j2", categorie: "Producție (sunet, lumini, scenă)", nume: "2 scene, sunet, lumini", suma: 310000, platit: false },
        { id: "j3", categorie: "Personal și securitate", nume: "Pază, prim-ajutor, voluntari", suma: 95000, platit: false },
        { id: "j4", categorie: "Asigurare", nume: "Anulare din cauza vremii", suma: 22000, platit: true },
      ],
      venituri: [{ id: "w1", nume: "Grant cultural", suma: 120000, incasat: false }, { id: "w2", nume: "Sponsori", suma: 90000, incasat: true }],
    },
    installments: 140, momente: [{ data: "2026-11-26", eticheta: "Anunț line-up" }], tinta: { bilete: 10000, lei: 2200000 },
  },
  {
    id: "om-la-luna", name: "Om la Lună", venue: "TNB, Sala Mare", city: "București", starts_at: "2027-02-14T19:00:00",
    rfq: { note: "control acces inclus, plata cât mai repede după eveniment", at: "2026-12-08 10:15:00" },
    capacity: 700, accent: "#FF6B1A", kind: "concert", outdoor: 0, status: "presale", poster: "block", tagline: "Turneul „Acasă”",
    hall: { id: "tnb-sala-mare", prices: { Parter: 150, Balcon: 120 } },
    categories: [],
    contracts: {
      iabilet: { procent: 5.5, ref: "contractul nr. 140/2026, art. 4" },
      entertix: { procent: 6, ref: "contractul nr. 511/2026, art. 5.1" },
    },
    sales: [
      { platform: "iabilet", tickets: 190, retained: 5.5, kind: "link" },
      { platform: "entertix", tickets: 122, retained: 6, kind: "xls" },
    ],
    from: "2026-11-25", to: "2026-12-12",
    buget: {
      deal: { tip: "versus", garantie: 12000, procent: 60, avans: 5000, artist: "Trupa din turneu" },
      costuri: [
        { id: "o1", categorie: "Sală", nume: "Chirie TNB, Sala Mare", suma: 9000, platit: true },
        { id: "o2", categorie: "Producție (sunet, lumini, scenă)", nume: "Backline și sunet", suma: 4500, platit: false },
      ],
      venituri: [{ id: "ov1", nume: "Merch (estimat)", suma: 6000, incasat: false }],
    },
    tinta: { bilete: 650 }
  },
  {
    id: "nopti-albe", name: "Nopți Albe", venue: "Romexpo, Pavilion B2", city: "București", starts_at: "2027-02-28T22:00:00",
    artists: [["DJ invitat, headliner", "DE", "persoana_fizica", 9000, "EUR", 1, null], ["Duo live", "NL", "firma", 6500, "EUR", 0, null]],
    share: [{ email: "agent@artist.example", scope: "bilete", freq: "luni" }, { email: "parteneriate@sponsor.example", scope: "vanzari", freq: "luni" }],
    capacity: 12000, accent: "#3D6BFF", kind: "concert", outdoor: 0, status: "vanzare", poster: "grid", tagline: "techno · 22:00 – 08:00",
    categories: [{ name: "Early bird", price: 60, capacity: 3000 }, { name: "General", price: 85, capacity: 9000 }],
    contracts: {
      iabilet: { procent: 5.5, ref: "contractul nr. 122/2026, art. 4" },
      eventim: { procent: 6.5, ref: "contractul nr. 2026-0977, art. 7" },
      entertix: { procent: 6, ref: "contractul nr. 490/2026, art. 5.1" },
    },
    sales: [
      { platform: "iabilet", tickets: 3420, retained: 5.5, kind: "link" },
      { platform: "eventim", tickets: 1980, retained: 6.5, kind: "pdf" },
      { platform: "entertix", tickets: 1250, retained: 7.2, kind: "xls" },
    ],
    from: "2026-11-01", to: "2026-12-12", peak: "2026-11-15",
    buget: {
      deal: { tip: "versus", garantie: 90000, procent: 55, avans: 45000, artist: "Artist principal" },
      costuri: [
        { id: "d1", categorie: "Sală", nume: "Chirie pavilion", suma: 85000, platit: true },
        { id: "d2", categorie: "Producție (sunet, lumini, scenă)", nume: "Sunet, lumini, LED", suma: 120000, platit: false },
        { id: "d3", categorie: "Personal și securitate", nume: "Pază și acces", suma: 38000, platit: false },
        { id: "d4", categorie: "Asigurare", nume: "Răspundere civilă eveniment", suma: 6500, platit: true },
        { id: "d5", categorie: "Transport și cazare artiști", nume: "Zboruri și hotel", suma: 14000, platit: false },
      ],
      venituri: [{ id: "v1", nume: "Sponsor principal", suma: 40000, incasat: true }, { id: "v2", nume: "Bar și garderobă (estimat)", suma: 35000, incasat: false }],
    },
    installments: 90, tinta: { bilete: 11000 }, momente: [{ data: "2026-11-14", eticheta: "Anunț headliner" }, { data: "2026-12-01", eticheta: "Early bird aproape gata" }],
  },
  {
    id: "simfonic-pop", name: "Simfonic Pop", venue: "Opera Națională București", city: "București", starts_at: "2026-10-12T20:00:00",
    capacity: 4000, accent: "#E0457B", kind: "concert", outdoor: 0, status: "inchis", poster: "rings", tagline: "Orchestra Română de Tineret",
    hall: { id: "opera-nationala", prices: { Parter: 320, Loji: 250, Balcon: 220 } },
    categories: [],
    contracts: {
      iabilet: { procent: 5.5, ref: "contractul nr. 087/2026, art. 4" },
      eventim: { procent: 6.5, ref: "contractul nr. 2026-0611, art. 7" },
    },
    sales: [
      { platform: "iabilet", tickets: 566, retained: 5.5, kind: "link" },
      { platform: "eventim", tickets: 364, retained: 6.5, kind: "pdf" },
    ],
    from: "2026-08-20", to: "2026-10-12",
    buget: {
      deal: { tip: "fix", garantie: 70000, procent: 0, avans: 70000, artist: "Orchestră invitată" },
      costuri: [
        { id: "s1", categorie: "Sală", nume: "Chirie Operă", suma: 42000, platit: true },
        { id: "s2", categorie: "Producție (sunet, lumini, scenă)", nume: "Amplificare orchestră", suma: 21000, platit: true },
        { id: "s3", categorie: "Marketing", nume: "Afișaj și radio", suma: 15000, platit: true },
      ],
      venituri: [{ id: "sv1", nume: "Grant municipal", suma: 30000, incasat: true }],
    }
  },
  {
    id: "jazz-toamna", name: "Jazz în Parc · ediția de toamnă", venue: "Grădina Botanică", city: "Cluj-Napoca", starts_at: "2026-10-28T18:00:00",
    capacity: 2500, accent: "#E8B931", kind: "festival", outdoor: 1, status: "decont_deschis", poster: "sun", tagline: "2 zile · 9 trupe",
    categories: [{ name: "O zi", price: 80, capacity: 2500 }],
    contracts: { iabilet: { procent: 5.5, ref: "contractul nr. 101/2026, art. 4" } },
    sales: [{ platform: "iabilet", tickets: 2340, retained: 5.5, kind: "link" }],
    from: "2026-09-15", to: "2026-10-28", pendingPlatforms: ["iabilet"],
    buget: {
      deal: { tip: "fix", garantie: 65000, procent: 0, avans: 40000, artist: "9 trupe" },
      costuri: [
        { id: "t1", categorie: "Sală", nume: "Grădina Botanică, 2 zile", suma: 14000, platit: true },
        { id: "t2", categorie: "Producție (sunet, lumini, scenă)", nume: "Scenă și sunet", suma: 52000, platit: true },
        { id: "t3", categorie: "Personal și securitate", nume: "Pază și voluntari", suma: 12000, platit: false },
      ],
      venituri: [{ id: "tv1", nume: "Bar (încasat)", suma: 21000, incasat: true }],
    }
  },
];

// Generator determinist: aceleași date la fiecare inițializare.
// Termene de plată demo (zile după eveniment), fictive ca restul contractelor demo.
const PAYOUT_DAYS: Record<string, number> = { iabilet: 10, eventim: 30, entertix: 15, roticket: 14 };

/** Planuri de rate demo: 3 rate lunare; o parte prin BNPL sau rate pe card (încasate integral), restul proprii. */
function seedInstallments(db: DatabaseSync, e: DemoEvent) {
  const r = rng(e.id.length * 7919 + (e.installments ?? 0));
  const ins = db.prepare("INSERT INTO installment_plans (event_id, platform_id, category, financer, order_ref, tickets, total, schedule, status, demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)");
  const today = new Date().toISOString().slice(0, 10);
  const ds = days(e.from, e.to);
  const top = [...e.categories].sort((a, b) => b.price - a.price)[0];
  for (let i = 0; i < (e.installments ?? 0); i++) {
    const s = e.sales[Math.floor(r() * e.sales.length)];
    const start = ds[Math.floor(r() * ds.length)];
    const tickets = r() < 0.75 ? 1 : 2;
    const total = top.price * tickets;
    const x = r();
    const financer = x < 0.6 ? "organizator" : x < 0.85 ? "bnpl" : "card";
    const schedule = [0, 1, 2].map((k) => {
      const due = new Date(Date.parse(start) + k * 30 * 86400000).toISOString().slice(0, 10);
      const late = r() < 0.12;
      return { due, amount: Math.round((total / 3) * 100) / 100, paid_on: due <= today && !late ? due : null };
    });
    const overdueLong = schedule.some((q) => !q.paid_on && Date.parse(today) - Date.parse(q.due) > 20 * 86400000);
    const status = financer !== "organizator" || schedule.every((q) => q.paid_on) ? "achitat" : overdueLong && r() < 0.5 ? "anulat" : "in_curs";
    ins.run(e.id, s.platform, top.name, financer, `CMD-${e.id.slice(0, 3).toUpperCase()}-${10400 + i}`, tickets, total, JSON.stringify(schedule), status);
  }
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) out.push(iso(t));
  return out;
};

/** Împarte `total` în părți întregi proporționale cu `weights` (metoda resturilor celor mai mari). */
function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k][1]]++;
  return out;
}

const MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"];
const dShort = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/**
 * Evenimentele demo, cu vânzări, viramente, rate, artiști și oferte. `owner`: contul care le primește (null = fără cont,
 * doar pentru teste). `platformIds` traduce platformele logice din definiții (ex. „eventbook”) în id-urile reale ale
 * contului. Idempotent pe eveniment: unul care are deja rapoarte nu primește a doua oară vânzări.
 */
export function seedDemo(db: DatabaseSync, opts: { owner?: number | null; events?: DemoEvent[]; platformIds?: Record<string, string> } = {}) {
  const owner = opts.owner ?? null;
  const map = (pid: string) => opts.platformIds?.[pid] ?? pid;
  const source = (opts.events ?? LEGACY_EVENTS).map((d) => ({
    ...d,
    contracts: Object.fromEntries(Object.entries(d.contracts).map(([k, v]) => [map(k), v])),
    sales: d.sales.map((x) => ({ ...x, platform: map(x.platform) })),
    pendingPlatforms: d.pendingPlatforms?.map(map), reviewLast: d.reviewLast ? map(d.reviewLast) : undefined,
    urls: d.urls ? Object.fromEntries(Object.entries(d.urls).map(([k, v]) => [map(k), v])) : undefined,
  }));
  const platforms = [
    ["iabilet", "iaBilet", null],
    ["eventim", "Eventim", "#7CC8FF"],
    ["entertix", "Entertix", "#FFB86B"],
    ["roticket", "Roticket", "#5FE0B5"],
  ];
  const p = db.prepare("INSERT OR IGNORE INTO platforms (id, name, color) VALUES (?, ?, ?)");
  for (const [id, name, color] of platforms) p.run(id, name, color);

  // Datele demo vechi (versiunea 1: un rând total pe platformă) se înlocuiesc; datele reale nu se ating.
  const stale = db
    .prepare("SELECT id FROM events WHERE json_extract(meta,'$.demo') = 1 AND COALESCE(json_extract(meta,'$.demoVersion'),1) < ? AND owner_id IS ?")
    .all(DEMO_VERSION, owner) as { id: string }[];
  for (const { id } of stale) {
    db.prepare("DELETE FROM payouts WHERE event_id = ?").run(id);
    db.prepare("DELETE FROM sales_lines WHERE report_id IN (SELECT id FROM sales_reports WHERE event_id = ? AND json_extract(extraction,'$.demo') = 1)").run(id);
    db.prepare("DELETE FROM sales_reports WHERE event_id = ? AND json_extract(extraction,'$.demo') = 1").run(id);
  }

  const insEvent = db.prepare(
    `INSERT INTO events (id, name, venue, city, starts_at, capacity, accent, kind, outdoor, meta, venue_id, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET meta = excluded.meta, venue = excluded.venue, city = excluded.city, capacity = excluded.capacity,
       venue_id = excluded.venue_id WHERE json_extract(events.meta,'$.demo') = 1 AND events.owner_id IS excluded.owner_id`,
  );
  const hasReports = db.prepare("SELECT COUNT(*) n FROM sales_reports WHERE event_id = ?");
  const halls = venuesFile();
  for (const d of source) {
    const v = d.hall ? halls.find((h) => h.id === d.hall!.id) : undefined;
    const e: DemoEvent = v
      ? { ...d, venue: v.name, city: v.city, categories: zoneCapacities(v.zones).map((z) => ({ ...z, price: d.hall!.prices[z.name] })) }
      : d;
    if (v) e.capacity = e.categories.reduce((a, c) => a + c.capacity, 0);
    const meta = {
      demo: true, demoVersion: DEMO_VERSION, status: e.status, poster: e.poster, tagline: e.tagline, ...(e.image ? { image: e.image } : {}),
      categories: e.categories, ...(e.momente ? { momente: e.momente } : {}), ...(e.buget ? { buget: e.buget } : {}), ...(e.tinta ? { tinta: e.tinta } : {}),
      // Adresele demo sunt pe domeniul rezervat .example: nu ajung la nimeni.
      contracts: Object.fromEntries(Object.entries(e.contracts).map(([pid, c]) => [pid, { ...c, email: `decontari@${pid.replace(/-u\d+$/, "")}.example`, plata_zile: PAYOUT_DAYS[pid] ?? 7 }])),
      // Publicarea demo: canalele live pe linkuri fictive (.example), cote pe canal proporționale cu vânzările.
      publicare: demoPublicare(e, e.urls),
      ...(e.kind === "festival" || e.capacity >= 10000 ? { rezerva_retur: 2 } : {}),
      // Rapoarte programate demo (adrese .example, nu pleacă nimic): agentul artistului și sponsorul.
      ...(e.share ? { share_emails: e.share } : {}),
    };
    insEvent.run(e.id, e.name, e.venue, e.city, e.starts_at, e.capacity, e.accent, e.kind, e.outdoor, JSON.stringify(meta), v?.id ?? null, owner);
    if ((db.prepare("SELECT owner_id FROM events WHERE id = ?").get(e.id) as { owner_id: number | null }).owner_id !== owner) continue;
    if ((hasReports.get(e.id) as { n: number }).n === 0) seedSales(db, e);
    if (e.installments && (db.prepare("SELECT COUNT(*) n FROM installment_plans WHERE event_id = ?").get(e.id) as { n: number }).n === 0) seedInstallments(db, e);
  }
  // Bazele mai vechi aveau sufixul „(demo)” în numele artiștilor și sursa consimțământului: îl scoatem.
  db.prepare("UPDATE artist_engagements SET name = replace(name, ' (demo)', '') WHERE name LIKE '% (demo)'").run();
  db.prepare("UPDATE contacts SET consent_source = 'export platformă' WHERE consent_source = 'export platformă (demo)'").run();
  for (const e of source) {
    if (e.artists) seedArtists(db, e.id, e.artists);
    if (e.rfq) seedOffers(db, e.id, e.rfq, map);
  }
}

function seedSales(db: DatabaseSync, e: DemoEvent) {
  const r = rng(e.id.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const ds = days(e.from, e.to);
  const peak = e.peak ? ds.indexOf(e.peak) : -1;
  // Vânzările cresc spre eveniment, cu un vârf în ziua unui anunț.
  const base = ds.map((_, i) => 1 + (i / ds.length) * 1.6 + r() * 0.6 + (i === peak ? 6 : i === peak + 1 ? 2.6 : i === peak + 2 ? 1.4 : 0));

  const repIns = db.prepare(
    "INSERT INTO sales_reports (event_id, platform_id, source_kind, file_path, received_at, status, extraction) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const lineIns = db.prepare(
    "INSERT INTO sales_lines (report_id, event_id, platform_id, category, unit_price, tickets, gross, commission, sold_on, uncertain, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const payIns = db.prepare(
    "INSERT INTO payouts (event_id, platform_id, report_id, reference, period, due_on, received_on, amount, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );

  const capW = e.categories.map((c) => c.capacity);
  for (const s of e.sales) {
    const cur = s.currency ?? "RON";
    const price = (c: Cat) => s.prices?.[c.name] ?? c.price;
    const byCat = split(s.tickets, capW.map((w) => w * (0.9 + r() * 0.2)));
    const daily = e.categories.map((_, ci) => split(byCat[ci], base.map((b) => b * (0.85 + r() * 0.3))));

    // Rapoartele: iaBilet e un link public (un singur raport, sincronizat); celelalte vin săptămânal.
    const weeks: string[][] = [];
    if (s.kind === "link") weeks.push(ds);
    else for (let i = 0; i < ds.length; i += 7) weeks.push(ds.slice(i, i + 7));

    weeks.forEach((wk, wi) => {
      const last = wi === weeks.length - 1;
      const end = wk[wk.length - 1];
      const received = `${iso(Date.parse(end) + (s.kind === "link" ? 0 : DAY))} ${s.kind === "link" ? "10:42" : "09:" + String(10 + wi * 7).padStart(2, "0")}:00`;
      const review = last && e.reviewLast === s.platform;
      const fileName =
        s.kind === "link" ? "iaBilet · link public"
        : s.kind === "pdf" ? `Eventim_Settlement_${dShort(end).replace(" ", "")}.pdf`
        : s.kind === "xls" ? `raport_${s.platform.replace(/-u\d+$/, "")}_${dShort(end).replace(" ", "")}.xlsx`
        : `${s.platform.replace(/-u\d+$/, "")}_captura_${dShort(end).replace(" ", "")}.png`;

      // Rândurile raportului: pe zi și categorie.
      const rows: { cat: Cat; day: string; tickets: number }[] = [];
      e.categories.forEach((cat, ci) => wk.forEach((d) => {
        const t = daily[ci][ds.indexOf(d)];
        if (t > 0) rows.push({ cat, day: d, tickets: t });
      }));
      const gross = rows.reduce((a, x) => a + x.tickets * price(x.cat), 0);
      const tickets = rows.reduce((a, x) => a + x.tickets, 0);

      const extraction: Record<string, unknown> = { demo: true, confidence: s.kind === "captura" ? 96 : s.kind === "pdf" ? 97 : s.kind === "xls" ? 99 : 100, rows: rows.length };
      if (review) {
        // Captura cu o categorie nouă: „LOJA/BALC” nu se potrivește singură cu nicio categorie a evenimentului.
        const lastCat = e.categories[e.categories.length - 1];
        const t = rows.filter((x) => x.cat === lastCat).reduce((a, x) => a + x.tickets, 0);
        extraction.fields = [
          {
            key: "categorie", raw: "LOJA/BALC", label: "Categoria „LOJA/BALC”", value: `${t} × ${lastCat.price} lei`,
            en: { label: "Category “LOJA/BALC”", value: `${t} × ${lastCat.price} RON` },
            sure: false, options: e.categories.map((c) => c.name), choice: lastCat.name,
          },
        ];
      }

      const id = Number(
        repIns.run(e.id, s.platform, s.kind, fileName, received, review ? "de_verificat" : "confirmat", JSON.stringify(extraction)).lastInsertRowid,
      );
      for (const x of rows) {
        const g = x.tickets * price(x.cat);
        const unsure = review && x.cat === e.categories[e.categories.length - 1] ? ["category"] : [];
        lineIns.run(id, e.id, s.platform, unsure.length ? "LOJA/BALC" : x.cat.name, price(x.cat), x.tickets, g, Math.round(g * s.retained) / 100, x.day, JSON.stringify(unsure), cur);
      }
      if (!tickets) return;

      // Viramentul: banii primiți pentru raportul ăsta (brut minus comisionul reținut efectiv de platformă).
      // Linkul public (iaBilet în demo) se decontează după eveniment, ca la majoritatea platformelor: banii stau la platformă.
      const afterEvent = s.kind === "link" && e.starts_at.slice(0, 10) > new Date().toISOString().slice(0, 10);
      const pending = afterEvent || (e.pendingPlatforms ?? []).includes(s.platform);
      const amount = Math.round((gross - Math.round(gross * s.retained) / 100) * 100) / 100;
      const ref = s.kind === "pdf" ? `SET-${dShort(end).replace(" ", "")}` : `OP ${String(50000 + Math.floor(r() * 40000))}`;
      const period = s.kind === "link" ? "toata" : `${wk[0].slice(0, 10)}/${end.slice(0, 10)}`;
      const dueOn = afterEvent ? iso(Date.parse(e.starts_at.slice(0, 10)) + (PAYOUT_DAYS[s.platform] ?? 14) * DAY) : pending ? iso(Date.parse(e.starts_at.slice(0, 10)) + 4 * DAY) : iso(Date.parse(end) + 2 * DAY);
      payIns.run(e.id, s.platform, id, pending ? null : ref, period, dueOn, pending ? null : dueOn, pending ? null : amount, e.contracts[s.platform]?.moneda ?? cur);
    });
  }
}

// Artiștii străini ai evenimentului: țara, forma (persoană / firmă), onorariul și certificatul de rezidență.
function seedArtists(db: DatabaseSync, eventId: string, rows: NonNullable<DemoEvent["artists"]>) {
  const ins = db.prepare("INSERT INTO artist_engagements (event_id, name, country, kind, fee, currency, residence_cert, paid_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  for (const r of rows) {
    if (db.prepare("SELECT 1 FROM artist_engagements WHERE event_id = ? AND name = ?").get(eventId, r[0])) continue;
    ins.run(eventId, ...r);
  }
}

// O cerere de ofertă deja trimisă pentru „Om la Lună”, cu răspunsuri primite (simulate, marcate ca atare), ca brokerul să
// se vadă fără pași în plus. Profilurile sunt cele din simularea ofertelor: una curată, una cu plăți săptămânale, una
// ieftină în aparență, dar cu clauze riscante și avans.
function seedOffers(db: DatabaseSync, id: string, rfqDef: NonNullable<DemoEvent["rfq"]>, map: (pid: string) => string) {
  // Bazele mai vechi aveau o etichetă de test în notele ofertelor demo: o scoatem.
  db.prepare("UPDATE offers SET notes = substr(notes, length('ofertă simulată pentru demo · ') + 1) WHERE notes LIKE 'ofertă simulată pentru demo · %'").run();
  const e = db.prepare("SELECT name, venue, city, capacity, starts_at, meta FROM events WHERE id = ?").get(id) as { name: string; venue: string; city: string; capacity: number; starts_at: string; meta: string } | undefined;
  if (!e || (db.prepare("SELECT COUNT(*) n FROM rfqs WHERE event_id = ?").get(id) as { n: number }).n > 0) return;
  const brief = { eveniment: e.name, data: e.starts_at.slice(0, 10), loc: [e.venue, e.city].filter(Boolean).join(", "), capacitate: e.capacity, categorii: JSON.parse(e.meta).categories ?? [], nota: rfqDef.note };
  const rfq = Number(db.prepare("INSERT INTO rfqs (event_id, brief, created_by, created_at) VALUES (?, ?, 'demo', ?)").run(id, JSON.stringify(brief), rfqDef.at).lastInsertRowid);
  const ins = db.prepare(`INSERT INTO offers (rfq_id, platform_id, status, commission, buyer_fee, payout_days, notes, simulated, payout_mode, fee_payer, rebate_pct, advance, advance_recoup,
    exclusivity_pct, term_years, auto_renew, refund_liability, chargeback, data_export, segregated) VALUES (?, ?, 'primita', ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  ins.run(rfq, map("iabilet"), 5.5, 3, 7, "control acces inclus", "dupa_eveniment", "cumparator", 0, null, null, 0, 1, 0, "platforma", "platforma", 1, 1);
  ins.run(rfq, map("eventim"), 6.5, 4.5, 3, "campanie pe newsletterul platformei", "saptamanal", "cumparator", 0, null, null, 50, 2, 0, "impartit", "platforma", 1, 1);
  ins.run(rfq, map("roticket"), 3.9, 6, 45, "avans la semnare", "dupa_eveniment", "cumparator", 0, 50000, "din_vanzari", 100, 5, 1, "organizator", "organizator", 0, 0);
  db.prepare("INSERT INTO offers (rfq_id, platform_id, status) VALUES (?, ?, 'asteptare')").run(rfq, map("entertix"));
}
