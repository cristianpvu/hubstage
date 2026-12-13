import type { DatabaseSync } from "node:sqlite";
import { getDb, tx } from "./db.ts";
import { hashPassword, normalizeEmail } from "./auth.ts";
import { seedDemo, type DemoEvent } from "./demo.ts";
import { seedMarketingDemo } from "./marketing-demo.ts";
import { wipeOwnerData } from "./tenancy.ts";

// Contul demo: cu el intri ca să vezi HubStage plin. Vânzările sunt în lei: cele în valută au nevoie de regula de curs
// (curs.valutar.vanzari) verificată, altfel apar ca goluri; monedele străine se văd la onorariile artiștilor (EUR, USD,
// GBP, HUF), convertite la cursul BNR din ziua plății.
// Evenimentele sunt cele de pe eventbook.ro (nume, sală, dată, prețuri,
// afiș); vânzările, viramentele, ratele, artiștii, ofertele, bugetul și publicul sunt generate, deterministe, cu ferestrele
// de vânzare calculate față de ziua în care rulează seed-ul (ca Tabloul să aibă mereu vânzări recente). La o versiune nouă
// a datelor, tot ce ține de contul demo se șterge și se refac; celelalte conturi nu se ating.

export const DEMO_ACCOUNT = { email: "test@hubstage.com", password: "abcd1234", name: "HubStage Demo" } as const;
const VERSION = "1";

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(Date.parse(d) + n * DAY);
/** Fereastra de vânzare: `days` zile de vânzări, încheiate ieri (sau în ajunul evenimentului, dacă a trecut). */
const win = (starts: string, days: number, today: string) => {
  const day = starts.slice(0, 10);
  const to = day <= today ? addDays(day, -1) : addDays(today, -1);
  return { from: addDays(to, -days), to };
};
const peakAt = (w: { from: string; to: string }, frac: number) => iso(Date.parse(w.from) + Math.round((Date.parse(w.to) - Date.parse(w.from)) * frac / DAY) * DAY);

const EB = "https://eventbook.ro";
const HOME: Record<string, string> = { iabilet: "https://www.iabilet.ro", eventim: "https://www.eventim.ro", entertix: "https://www.entertix.ro" };
const urls = (path: string, plats: string[]) => Object.fromEntries(plats.map((p) => [p, p === "eventbook" ? `${EB}/${path}` : HOME[p] ?? `${EB}/${path}`]));
const contract = (procent: number, ref: string, moneda?: string) => ({ procent, ref, ...(moneda ? { moneda } : {}) });

function events(today: string): DemoEvent[] {
  const ev = (d: Omit<DemoEvent, "from" | "to"> & { days: number; peakFrac?: number }): DemoEvent => {
    const w = win(d.starts_at, d.days, today);
    const { days: _d, peakFrac, ...rest } = d;
    return { ...rest, ...w, ...(peakFrac != null ? { peak: peakAt(w, peakFrac) } : {}) };
  };
  return [
    ev({
      id: "balkanik-festival-13", name: "Balkanik Festival #13", venue: "Parcul Tei", city: "București", starts_at: "2026-08-28T16:00:00",
      capacity: 15000, accent: "#E5482F", kind: "festival", outdoor: 1, status: "inchis", poster: "sun", tagline: "Home of World Music", image: "/posters/balkanik.webp",
      categories: [{ name: "Abonament 3 zile", price: 129, capacity: 6500 }, { name: "Abonament VIP", price: 329, capacity: 900 }, { name: "Bilet o zi", price: 79, capacity: 7600 }],
      contracts: {
        eventbook: contract(4.5, "contractul nr. 12/2026, art. 3"), iabilet: contract(6, "contractul nr. 233/2026, art. 4"),
        eventim: contract(7, "contractul nr. 2026-1188, art. 6"), entertix: contract(6.5, "contractul nr. 515/2026, art. 5.1"),
      },
      sales: [
        { platform: "eventbook", tickets: 6420, retained: 4.5, kind: "xls" },
        { platform: "iabilet", tickets: 3710, retained: 6, kind: "link" },
        { platform: "eventim", tickets: 1460, retained: 7, kind: "pdf" },
        { platform: "entertix", tickets: 1240, retained: 7.4, kind: "xls" },
      ],
      days: 118, peakFrac: 0.42, urls: urls("music/bilete-balkanik-festival-14-2027", ["eventbook", "iabilet", "eventim", "entertix"]),
      momente: [{ data: "2026-06-12", eticheta: "Anunț line-up complet" }, { data: "2026-07-20", eticheta: "Campanie Meta + TikTok" }],
      tinta: { bilete: 13000 },
      artists: [
        ["Fanfară din Serbia", "RS", "firma", 9000, "EUR", 1, "2026-08-28"], ["Trupă de world music din Bulgaria", "BG", "firma", 5500, "EUR", 1, "2026-08-29"],
        ["Ansamblu din Turcia", "TR", "firma", 7200, "EUR", 1, "2026-08-30"], ["Solistă din Grecia", "GR", "persoana_fizica", 3200, "EUR", 1, "2026-08-29"],
      ],
      buget: {
        deal: { tip: "fix", garantie: 310000, procent: 0, avans: 120000, artist: "line-up de 22 de trupe" },
        costuri: [
          { id: "k1", categorie: "Sală", nume: "Parcul Tei: teren, utilități, autorizări", suma: 85000, platit: true },
          { id: "k2", categorie: "Producție (sunet, lumini, scenă)", nume: "3 scene, sunet, lumini, LED", suma: 420000, platit: true },
          { id: "k3", categorie: "Personal și securitate", nume: "Pază, acces, prim-ajutor, voluntari", suma: 128000, platit: true },
          { id: "k4", categorie: "Marketing", nume: "Afișaj, radio, Meta, TikTok", suma: 96000, platit: true },
          { id: "k5", categorie: "Transport și cazare artiști", nume: "Zboruri, autocare, hotel", suma: 74000, platit: true },
          { id: "k6", categorie: "Asigurare", nume: "Răspundere civilă și anulare", suma: 19000, platit: true },
        ],
        venituri: [{ id: "kv1", nume: "Sponsor principal", suma: 150000, incasat: true }, { id: "kv2", nume: "Bar și food court", suma: 210000, incasat: true }, { id: "kv3", nume: "Grant AFCN", suma: 90000, incasat: true }],
      },
    }),
    ev({
      id: "brasov-seara-de-poveste", name: "Brașov: Seara de Poveste", venue: "CUB Velo Hub", city: "Brașov", starts_at: "2026-12-15T19:00:00",
      capacity: 120, accent: "#C2603A", kind: "teatru", outdoor: 0, status: "vanzare", poster: "block", tagline: "povești spuse live", image: "/posters/brasov-poveste.webp",
      categories: [{ name: "Intrare", price: 59, capacity: 120 }],
      contracts: { eventbook: contract(5, "contractul nr. 31/2026, art. 3") },
      sales: [{ platform: "eventbook", tickets: 109, retained: 5, kind: "xls" }],
      days: 34, peakFrac: 0.6, urls: urls("other/bilete-brasov-seara-de-poveste", ["eventbook"]),
    }),
    ev({
      id: "povestile-de-iarna", name: "Festivalul Poveștilor de Iarnă", venue: "Fabrica de Teatru", city: "Turda", starts_at: "2026-12-17T18:00:00",
      capacity: 900, accent: "#3C7BD9", kind: "festival", outdoor: 0, status: "vanzare", poster: "stars", tagline: "17–20 decembrie · 6 spectacole", image: "/posters/povesti-iarna.webp",
      categories: [{ name: "Spectacol copii", price: 40, capacity: 450 }, { name: "Concert de seară", price: 60, capacity: 300 }, { name: "Abonament festival", price: 150, capacity: 150 }],
      contracts: { eventbook: contract(5, "contractul nr. 44/2026, art. 3"), iabilet: contract(6, "contractul nr. 301/2026, art. 4") },
      sales: [{ platform: "eventbook", tickets: 488, retained: 5, kind: "xls" }, { platform: "iabilet", tickets: 132, retained: 6, kind: "link" }],
      days: 40, peakFrac: 0.55, urls: urls("festival/festivalul-povestilor-de-iarna", ["eventbook", "iabilet"]), tinta: { bilete: 800 },
    }),
    ev({
      id: "urban-christmas-dance-show", name: "URBAN Christmas Dance Show", venue: "Cinema Florin Piersic", city: "Cluj-Napoca", starts_at: "2026-12-18T16:30:00",
      capacity: 860, accent: "#D6304F", kind: "teatru", outdoor: 0, status: "vanzare", poster: "stars", tagline: "The Perfect Gift", image: "/posters/urban-christmas.webp",
      categories: [{ name: "VIP", price: 90, capacity: 120 }, { name: "Cat. 1", price: 80, capacity: 300 }, { name: "Cat. 2", price: 70, capacity: 280 }, { name: "Cat. 3", price: 60, capacity: 160 }],
      contracts: { eventbook: contract(5, "contractul nr. 52/2026, art. 3"), iabilet: contract(6, "contractul nr. 310/2026, art. 4"), entertix: contract(6.5, "contractul nr. 540/2026, art. 5.1") },
      sales: [{ platform: "eventbook", tickets: 436, retained: 5, kind: "xls" }, { platform: "iabilet", tickets: 168, retained: 6, kind: "link" }, { platform: "entertix", tickets: 97, retained: 6.5, kind: "xls" }],
      days: 45, peakFrac: 0.7, urls: urls("other/bilete-urban-christmas-dance-show-the-perfect-gift", ["eventbook", "iabilet", "entertix"]), reviewLast: "entertix",
    }),
    ev({
      id: "beauty-and-the-beast-dance-show", name: "Beauty and the Beast · Musical Dance Show", venue: "Cinema Florin Piersic", city: "Cluj-Napoca", starts_at: "2026-12-18T19:30:00",
      capacity: 860, accent: "#B8862D", kind: "teatru", outdoor: 0, status: "vanzare", poster: "rings", tagline: "by URBAN", image: "/posters/beauty-beast.webp",
      categories: [{ name: "VIP", price: 110, capacity: 120 }, { name: "Cat. 1", price: 90, capacity: 300 }, { name: "Cat. 2", price: 80, capacity: 280 }, { name: "Cat. 3", price: 65, capacity: 160 }],
      contracts: { eventbook: contract(5, "contractul nr. 53/2026, art. 3"), iabilet: contract(6, "contractul nr. 311/2026, art. 4"), eventim: contract(6.5, "contractul nr. 2026-1402, art. 7") },
      sales: [{ platform: "eventbook", tickets: 528, retained: 5, kind: "xls" }, { platform: "iabilet", tickets: 201, retained: 6, kind: "link" }, { platform: "eventim", tickets: 74, retained: 6.5, kind: "pdf" }],
      days: 50, peakFrac: 0.35, urls: urls("other/bilete-beauty-and-the-beast-musical-dance-show", ["eventbook", "iabilet", "eventim"]), tinta: { bilete: 860 },
    }),
    ev({
      id: "operettissimo-karacsony", name: "Operettissimo Karácsony", venue: "Castelul Rákóczi-Bánffy", city: "Gilău", starts_at: "2026-12-18T19:00:00",
      capacity: 280, accent: "#8E3B5E", kind: "concert", outdoor: 0, status: "vanzare", poster: "rings", tagline: "operetă de Crăciun", image: "/posters/operettissimo.webp",
      categories: [{ name: "Intrare", price: 50, capacity: 280 }],
      contracts: { eventbook: contract(5, "contractul nr. 61/2026, art. 3"), eventim: contract(7, "contractul nr. 2026-1420, art. 6") },
      sales: [{ platform: "eventbook", tickets: 152, retained: 5, kind: "xls" }, { platform: "eventim", tickets: 86, retained: 7, kind: "pdf" }],
      days: 38, peakFrac: 0.5, urls: urls("music/bilete-operettissimo-karacsony-2026", ["eventbook", "eventim"]),
      artists: [["Solistă de operetă din Ungaria", "HU", "persoana_fizica", 650000, "HUF", 1, null]],
    }),
    ev({
      id: "cu-dumnezeu-la-masa", name: "Cu Dumnezeu la masă", venue: "Palatul Cultural", city: "Arad", starts_at: "2026-12-23T19:00:00",
      capacity: 700, accent: "#A2702B", kind: "concert", outdoor: 0, status: "vanzare", poster: "stars", tagline: "concert de colinde", image: "/posters/cu-dumnezeu.webp",
      categories: [{ name: "Cat. 1", price: 50, capacity: 150 }, { name: "Cat. 2", price: 40, capacity: 200 }, { name: "Cat. 3", price: 30, capacity: 200 }, { name: "Cat. 4", price: 25, capacity: 150 }],
      contracts: { eventbook: contract(5, "contractul nr. 66/2026, art. 3"), entertix: contract(6.5, "contractul nr. 551/2026, art. 5.1"), iabilet: contract(6, "contractul nr. 322/2026, art. 4") },
      sales: [{ platform: "eventbook", tickets: 392, retained: 5, kind: "xls" }, { platform: "entertix", tickets: 141, retained: 6.5, kind: "xls" }, { platform: "iabilet", tickets: 63, retained: 6, kind: "link" }],
      days: 36, peakFrac: 0.8, urls: urls("music/bilete-cu-dumnezeu-la-masa", ["eventbook", "entertix", "iabilet"]),
    }),
    ev({
      id: "marea-miscare-classic", name: "Marea Mișcare Classic · Christmas Edition", venue: "Cinema Mon Amour", city: "Piatra-Neamț", starts_at: "2026-12-26T19:00:00",
      capacity: 420, accent: "#C23B3B", kind: "concert", outdoor: 0, status: "vanzare", poster: "grid", tagline: "Jingle Jazz · Guy Mintus Trio", image: "/posters/marea-miscare.webp",
      categories: [{ name: "VIP", price: 100, capacity: 80 }, { name: "Cat. 1", price: 70, capacity: 180 }, { name: "Cat. 2", price: 50, capacity: 160 }],
      contracts: { eventbook: contract(5, "contractul nr. 70/2026, art. 3"), iabilet: contract(6, "contractul nr. 330/2026, art. 4") },
      sales: [{ platform: "eventbook", tickets: 214, retained: 5, kind: "xls" }, { platform: "iabilet", tickets: 88, retained: 6, kind: "link" }],
      days: 30, peakFrac: 0.66, urls: urls("music/bilete-marea-miscare-clasic-christmas-edition", ["eventbook", "iabilet"]),
    }),
    ev({
      id: "sonoro-new-years-concert", name: "SoNoRo New Year’s Concert", venue: "Ateneul Român", city: "București", starts_at: "2026-12-29T19:00:00",
      capacity: 800, accent: "#D9776F", kind: "concert", outdoor: 0, status: "vanzare", poster: "rings", tagline: "29 decembrie · ora 19:00", image: "/posters/sonoro.webp",
      hall: { id: "ateneul-roman", prices: { Parter: 250, Balcon: 220 } }, categories: [],
      contracts: { eventbook: contract(5, "contractul nr. 74/2026, art. 3"), iabilet: contract(6, "contractul nr. 340/2026, art. 4"), eventim: contract(6.5, "contractul nr. 2026-1471, art. 7") },
      sales: [
        { platform: "eventbook", tickets: 338, retained: 5, kind: "xls" }, { platform: "iabilet", tickets: 142, retained: 6, kind: "link" },
        { platform: "eventim", tickets: 96, retained: 6.5, kind: "pdf" },
      ],
      days: 72, peakFrac: 0.5, urls: urls("music/bilete-sonoro-new-years-concert-2026", ["eventbook", "iabilet", "eventim"]), pendingPlatforms: ["eventim"],
      momente: [{ data: addDays(today, -21), eticheta: "Newsletter Eventbook" }],
      artists: [["Solist invitat (vioară)", "DE", "persoana_fizica", 2800, "EUR", 1, null], ["Cvartet de coarde", "AT", "firma", 5200, "EUR", 0, null]],
      buget: {
        deal: { tip: "fix", garantie: 46000, procent: 0, avans: 15000, artist: "SoNoRo" },
        costuri: [
          { id: "s1", categorie: "Sală", nume: "Chirie Ateneul Român", suma: 32000, platit: true },
          { id: "s2", categorie: "Marketing", nume: "Afișaj și radio", suma: 9500, platit: true },
          { id: "s3", categorie: "Personal și securitate", nume: "Plasatori", suma: 3200, platit: false },
        ],
        venituri: [{ id: "sv1", nume: "Sponsor principal", suma: 30000, incasat: true }],
      },
    }),
    ev({
      id: "revelion-bucurestiul-de-altadata", name: "Revelion 2027 · Bucureștiul de altădată", venue: "Gallery Concept", city: "București", starts_at: "2026-12-31T20:00:00",
      capacity: 240, accent: "#B48A3C", kind: "concert", outdoor: 0, status: "vanzare", poster: "stars", tagline: "cină, orchestră, artificii", image: "/posters/revelion.webp",
      categories: [{ name: "Masă VIP", price: 900, capacity: 40 }, { name: "Standard", price: 400, capacity: 200 }],
      contracts: { eventbook: contract(5, "contractul nr. 80/2026, art. 3"), iabilet: contract(6, "contractul nr. 351/2026, art. 4") },
      sales: [{ platform: "eventbook", tickets: 158, retained: 5, kind: "xls" }, { platform: "iabilet", tickets: 41, retained: 6, kind: "link" }],
      days: 60, peakFrac: 0.3, urls: urls("music/bilete-revelion-2027-bucurestiul-de-altadata", ["eventbook", "iabilet"]), installments: 26,
      buget: {
        deal: { tip: "fix", garantie: 18000, procent: 0, avans: 6000, artist: "orchestra de salon" },
        costuri: [
          { id: "r1", categorie: "Sală", nume: "Gallery Concept, cu catering", suma: 52000, platit: false },
          { id: "r2", categorie: "Altele", nume: "Artificii și decor", suma: 7500, platit: true },
        ],
        venituri: [],
      },
    }),
    ev({
      id: "past-meets-future-nye", name: "Past Meets Future · New Year’s Eve at Sip", venue: "Sip Coffee & Wine", city: "București", starts_at: "2026-12-31T20:00:00",
      capacity: 140, accent: "#2E6E6A", kind: "concert", outdoor: 0, status: "vanzare", poster: "grid", tagline: "DJ set · până dimineața", image: "/posters/past-meets-future.webp",
      categories: [{ name: "Intrare", price: 199, capacity: 140 }],
      contracts: { eventbook: contract(5, "contractul nr. 82/2026, art. 3") },
      sales: [{ platform: "eventbook", tickets: 97, retained: 5, kind: "xls" }],
      days: 28, peakFrac: 0.4, urls: urls("music/bilete-past-meets-future-new-years-eve-party-at-sip", ["eventbook"]),
    }),
    ev({
      id: "djabe-chieli-minucci", name: "Djabe & Chieli Minucci (Special EFX)", venue: "Muzeul Țării Crișului", city: "Oradea", starts_at: "2027-01-30T18:00:00",
      capacity: 450, accent: "#3E6FB0", kind: "concert", outdoor: 0, status: "vanzare", poster: "grid", tagline: "jazz fusion", image: "/posters/djabe.webp",
      categories: [{ name: "Intrare", price: 75, capacity: 450 }],
      contracts: { eventbook: contract(5, "contractul nr. 91/2026, art. 3"), iabilet: contract(6, "contractul nr. 362/2026, art. 4"), eventim: contract(7, "contractul nr. 2026-1503, art. 6") },
      sales: [{ platform: "eventbook", tickets: 168, retained: 5, kind: "xls" }, { platform: "iabilet", tickets: 71, retained: 6, kind: "link" }, { platform: "eventim", tickets: 38, retained: 7, kind: "pdf" }],
      days: 46, peakFrac: 0.25, urls: urls("music/bilete-concert-djabe-chieli-minucci", ["eventbook", "iabilet", "eventim"]),
      artists: [["Djabe", "HU", "firma", 6000, "EUR", 1, null], ["Chieli Minucci", "US", "persoana_fizica", 4500, "USD", 0, null]],
      rfq: { note: "control acces inclus, plata săptămânală, export cumpărători", at: `${addDays(today, -5)} 10:15:00` },
    }),
    ev({
      id: "power-of-storytelling-2027", name: "The Power of Storytelling 2027", venue: "NORD Events Center", city: "București", starts_at: "2027-04-03T10:00:00",
      capacity: 1200, accent: "#E0663A", kind: "conferinta", outdoor: 0, status: "presale", poster: "block", tagline: "conferința de storytelling", image: "/posters/storytelling.webp",
      categories: [{ name: "Early bird", price: 250, capacity: 500 }, { name: "Standard", price: 350, capacity: 500 }, { name: "VIP", price: 650, capacity: 200 }],
      contracts: { eventbook: contract(4.5, "contractul nr. 95/2026, art. 3"), eventim: contract(6.5, "contractul nr. 2026-1511, art. 7") },
      sales: [{ platform: "eventbook", tickets: 436, retained: 4.5, kind: "xls" }, { platform: "eventim", tickets: 62, retained: 6.5, kind: "pdf" }],
      days: 34, peakFrac: 0.15, urls: urls("other/register-the-power-of-storytelling-2027", ["eventbook", "eventim"]), tinta: { bilete: 1100 },
      artists: [["Speaker invitat din Marea Britanie", "GB", "persoana_fizica", 3500, "GBP", 1, null], ["Speaker invitat din SUA", "US", "persoana_fizica", 5000, "USD", 0, null]],
      share: [{ email: "parteneriate@sponsor.example", scope: "vanzari", freq: "luni" }],
    }),
    ev({
      id: "balkanik-festival-14", name: "Balkanik Festival #14", venue: "Parcul Tei", city: "București", starts_at: "2027-08-27T16:00:00",
      capacity: 15000, accent: "#E5482F", kind: "festival", outdoor: 1, status: "presale", poster: "sun", tagline: "Home of World Music · 27–29 august", image: "/posters/balkanik.webp",
      categories: [{ name: "Abonament 3 zile", price: 139, capacity: 6500 }, { name: "Abonament VIP", price: 349, capacity: 900 }, { name: "Bilet o zi", price: 89, capacity: 7600 }],
      contracts: {
        eventbook: contract(4.5, "contractul nr. 12/2026, art. 3"), iabilet: contract(6, "contractul nr. 233/2026, art. 4"),
        eventim: contract(7, "contractul nr. 2026-1188, art. 6"),
      },
      sales: [
        { platform: "eventbook", tickets: 1720, retained: 4.5, kind: "xls" }, { platform: "iabilet", tickets: 860, retained: 6, kind: "link" },
        { platform: "eventim", tickets: 330, retained: 7.8, kind: "pdf" },
      ],
      days: 92, peakFrac: 0.62, urls: urls("music/bilete-balkanik-festival-14-2027", ["eventbook", "iabilet", "eventim"]), installments: 64, tinta: { bilete: 13500 },
      momente: [{ data: addDays(today, -35), eticheta: "Early bird, primele 1.000 de abonamente" }],
      share: [{ email: "agent@artist.example", scope: "bilete", freq: "luni" }, { email: "parteneriate@sponsor.example", scope: "vanzari", freq: "luni" }],
      artists: [["Fanfară din Serbia", "RS", "firma", 9500, "EUR", 1, null], ["Trupă de world music din Bulgaria", "BG", "firma", 6000, "EUR", 0, null]],
      buget: {
        deal: { tip: "fix", garantie: 330000, procent: 0, avans: 60000, artist: "line-up de 24 de trupe" },
        costuri: [
          { id: "b1", categorie: "Sală", nume: "Parcul Tei: teren și autorizări", suma: 90000, platit: false },
          { id: "b2", categorie: "Producție (sunet, lumini, scenă)", nume: "3 scene, sunet, lumini", suma: 440000, platit: false },
          { id: "b3", categorie: "Marketing", nume: "Campanie early bird", suma: 22000, platit: true },
        ],
        venituri: [{ id: "bv1", nume: "Sponsor principal (în negociere)", suma: 160000, incasat: false }],
      },
    }),
  ];
}

/** Id-ul contului demo, creat dacă lipsește; parola e mereu cea din DEMO_ACCOUNT. */
async function demoUser(db: DatabaseSync): Promise<number> {
  const email = normalizeEmail(DEMO_ACCOUNT.email);
  const hash = await hashPassword(DEMO_ACCOUNT.password);
  const row = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: number } | undefined;
  if (row) {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, row.id);
    return row.id;
  }
  return Number(db.prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)").run(email, DEMO_ACCOUNT.name, hash).lastInsertRowid);
}

export function demoAccountId(db: DatabaseSync = getDb()): number | undefined {
  return (db.prepare("SELECT id FROM users WHERE email = ?").get(normalizeEmail(DEMO_ACCOUNT.email)) as { id: number } | undefined)?.id;
}

/**
 * Contul demo, cu datele lui. `force`: refă datele chiar dacă versiunea e aceeași. Întoarce id-ul contului și dacă
 * datele au fost refăcute.
 */
export async function ensureDemoAccount(opts: { force?: boolean } = {}): Promise<{ id: number; seeded: boolean; events: number }> {
  const db = getDb();
  const id = await demoUser(db);
  const key = `demo.account_v.${id}`;
  const had = (db.prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined)?.value;
  const count = () => (db.prepare("SELECT COUNT(*) n FROM events WHERE owner_id = ?").get(id) as { n: number }).n;
  if (!opts.force && had === VERSION && count() > 0) return { id, seeded: false, events: count() };

  const today = new Date().toISOString().slice(0, 10);
  tx((d) => {
    wipeOwnerData(d, id);
    // Canalele proprii ale contului: Eventbook (platforma lui) și casa de bilete.
    const eventbook = `eventbook-u${id}`;
    d.prepare("INSERT INTO platforms (id, name, color, kind, owner_id, email) VALUES (?, 'Eventbook', '#F25C3B', 'platforma', ?, NULL)").run(eventbook, id);
    // Id-urile evenimentelor sunt globale: dacă un alt cont are deja unul, contul demo primește o variantă.
    const list = events(today).map((e) => {
      let eid = e.id;
      for (let n = 2; d.prepare("SELECT 1 FROM events WHERE id = ?").get(eid); n++) eid = `${e.id}-${n}`;
      return { ...e, id: eid };
    });
    seedDemo(d, { owner: id, events: list, platformIds: { eventbook } });
    seedMarketingDemo(d, id, {
      eventIds: list.map((e) => e.id), contacts: 6500,
      urls: Object.fromEntries(list.map((e) => [e.id, e.urls?.eventbook ?? EB])),
      campaignEvent: list.find((e) => e.id.startsWith("sonoro"))?.id,
    });
    d.prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, VERSION);
  });
  return { id, seeded: true, events: count() };
}
