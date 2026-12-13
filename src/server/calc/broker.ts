import { t as tr } from "../../i18n.ts";
import { money } from "../../components/format.ts";

// Brokerul de ticketing, partea de calcul: costul efectiv al unei oferte pentru organizator, prețul plătit de fan,
// clauzele de risc și pachetul „HubStage Fair Terms”. Sunt termeni comerciali, nu reguli legale: formulele sunt aici,
// iar ipotezele (costul banilor, vânzarea uniformă în perioada de vânzare) se afișează lângă cifre și se pot schimba.
//
// Cost efectiv = comision − rabat + taxa pe bilet suportată de organizator + costul așteptării banilor − valoarea avansului
//   costul așteptării: banii nets × (1 − (1 + r)^(−d/365)), d = întârzierea medie de la vânzare până la virament
//   valoarea avansului: A × (1 − (1 + r)^(−h/365)), h = câte zile ții avansul până se recuperează din vânzări

export type PayoutMode = "dupa_eveniment" | "saptamanal" | "lunar";
export type Party = "platforma" | "organizator" | "impartit";

export type Terms = {
  commission: number | null;             // % din încasări reținut de platformă
  buyer_fee: number | null;              // lei pe bilet
  fee_payer: "cumparator" | "organizator" | null; // cine plătește taxa pe bilet (outside / inside fee)
  payout_mode: PayoutMode | null;
  payout_days: number | null;            // după eveniment, sau după închiderea perioadei (săptămână / lună)
  rebate_pct: number | null;             // % din încasări returnat organizatorului
  advance: number | null;                // lei primiți înainte
  advance_recoup: "din_vanzari" | "dupa_eveniment" | null;
  exclusivity_pct: number | null;        // % din bilete doar prin platforma asta (0 = fără exclusivitate)
  term_years: number | null;
  auto_renew: boolean | null;
  refund_liability: Party | null;        // cine returnează banii la anulare
  chargeback: Party | null;
  data_export: boolean | null;           // organizatorul primește emailurile cumpărătorilor
  segregated: boolean | null;            // banii stau într-un cont separat / escrow
};

export type SaleScenario = {
  gross: number;        // încasări estimate pe tot evenimentul (lei)
  tickets: number;
  avgPrice: number;
  sellDays: number;     // cât durează vânzarea până la eveniment
  rate: number;         // costul banilor, % pe an (ex. 15)
};

export type Cost = {
  total: number; pct: number;
  commission: number; rebate: number; insideFee: number; waiting: number; advanceValue: number;
  avgDelayDays: number; fanPrice: number;
};

const pv = (amount: number, days: number, rate: number) => amount * (1 - Math.pow(1 + rate / 100, -Math.max(0, days) / 365));
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Întârzierea medie (zile) de la o vânzare până la virament, cu vânzarea uniformă pe perioada de vânzare. */
export function avgDelay(t: Pick<Terms, "payout_mode" | "payout_days">, sellDays: number): number {
  const lag = t.payout_days ?? 0;
  if (t.payout_mode === "saptamanal") return 3.5 + lag;
  if (t.payout_mode === "lunar") return 15 + lag;
  return sellDays / 2 + lag; // după eveniment (sau nespecificat): toți banii vin după eveniment
}

export function effectiveCost(t: Terms, s: SaleScenario): Cost {
  const commission = (s.gross * (t.commission ?? 0)) / 100;
  const rebate = (s.gross * (t.rebate_pct ?? 0)) / 100;
  const insideFee = t.fee_payer === "organizator" ? s.tickets * (t.buyer_fee ?? 0) : 0;
  const net = s.gross - commission + rebate - insideFee;
  const d = avgDelay(t, s.sellDays);
  const waiting = pv(net, d, s.rate);
  let advanceValue = 0;
  if (t.advance && t.advance > 0) {
    // Recuperat din vânzări: la ritm uniform, avansul e „acoperit” după (A / net) din perioada de vânzare.
    const h = t.advance_recoup === "din_vanzari" ? Math.min(s.sellDays, (t.advance / Math.max(1, net)) * s.sellDays) : s.sellDays + (t.payout_days ?? 0);
    advanceValue = pv(t.advance, h, s.rate);
  }
  const total = commission - rebate + insideFee + waiting - advanceValue;
  return {
    total: r2(total), pct: s.gross ? r2((total / s.gross) * 100) : 0,
    commission: r2(commission), rebate: r2(rebate), insideFee: r2(insideFee), waiting: r2(waiting), advanceValue: r2(advanceValue),
    avgDelayDays: Math.round(d), fanPrice: r2(s.avgPrice + (t.fee_payer === "organizator" ? 0 : t.buyer_fee ?? 0)),
  };
}

export type Flag = { id: string; grav: boolean; titlu: string; explicatie: string; contraclauza: string };

/** Clauzele de risc dintr-o ofertă, cu explicația și clauza de cerut în schimb. Câmpurile necompletate nu se marchează. */
export function redFlags(t: Terms): Flag[] {
  const out: Flag[] = [];
  if (t.auto_renew) out.push({ id: "reinnoire", grav: false, titlu: tr("Se reînnoiește automat", "Renews automatically"), explicatie: tr("Contractul continuă singur dacă uiți să-l denunți la timp.", "The contract carries on by itself if you forget to end it in time."), contraclauza: tr("Contractul încetează la termen; o prelungire se face doar prin act adițional semnat de ambele părți.", "The contract ends at its term; any extension needs an addendum signed by both parties.") });
  if ((t.exclusivity_pct ?? 0) >= 100) out.push({ id: "exclusivitate", grav: true, titlu: tr("Exclusivitate pe toate biletele", "Exclusivity on every ticket"), explicatie: tr("Nu mai poți vinde prin alte platforme, nici la casa proprie.", "You can't sell through other platforms, not even at your own box office."), contraclauza: tr("Exclusivitatea acoperă cel mult 80% din bilete; restul pot fi vândute prin alte canale și la casa proprie.", "Exclusivity covers at most 80% of tickets; the rest can be sold through other channels and at the organizer's own box office.") });
  if ((t.term_years ?? 0) > 4) out.push({ id: "durata", grav: false, titlu: tr(`Contract pe ${t.term_years} ani`, `${t.term_years}-year contract`), explicatie: tr("Te leagă de platformă mai mult de 4 ani, chiar dacă apar oferte mai bune.", "It ties you to the platform for more than 4 years, even if better offers come along."), contraclauza: tr("Durata contractului este de cel mult 4 ani, fără reînnoire automată.", "The contract term is at most 4 years, with no automatic renewal.") });
  if (t.data_export === false) out.push({ id: "date", grav: false, titlu: tr("Fără datele cumpărătorilor", "No buyer data"), explicatie: tr("Nu primești emailurile fanilor, deci nu le poți scrie pentru evenimentul următor.", "You don't get your fans' emails, so you can't reach them for your next event."), contraclauza: tr("Platforma pune la dispoziția organizatorului, la cerere, exportul cumpărătorilor care și-au dat consimțământul.", "On request, the platform provides the organizer with an export of buyers who gave their consent.") });
  if (t.refund_liability === "organizator") out.push({ id: "retururi", grav: true, titlu: tr("Retururile cad pe tine", "Refunds fall on you"), explicatie: tr("La anulare, organizatorul returnează banii, deși platforma i-a încasat și îi ține.", "On cancellation, the organizer refunds buyers even though the platform collected and holds the money."), contraclauza: tr("La anulare, platforma returnează cumpărătorilor sumele încasate și nevirate organizatorului.", "On cancellation, the platform refunds buyers any amounts collected and not yet paid to the organizer.") });
  if (t.segregated === false) out.push({ id: "cont-separat", grav: true, titlu: tr("Banii nu stau separat", "Money isn't kept separate"), explicatie: tr("Dacă platforma intră în insolvență, banii pe bilete pot fi pierduți (s-a întâmplat la Festicket).", "If the platform goes insolvent, ticket money can be lost (it happened with Festicket)."), contraclauza: tr("Încasările din bilete se păstrează într-un cont separat (escrow), distinct de fondurile proprii ale platformei.", "Ticket revenue is held in a separate (escrow) account, apart from the platform's own funds.") });
  if ((t.payout_mode ?? "dupa_eveniment") === "dupa_eveniment" && (t.payout_days ?? 0) > 30) out.push({ id: "plata-tarzie", grav: false, titlu: tr(`Banii vin la ${t.payout_days} zile după eveniment`, `Money arrives ${t.payout_days} days after the event`), explicatie: tr("Plătești artiștii, sala și taxele înainte să primești banii din bilete.", "You pay artists, the venue and taxes before you receive the ticket money."), contraclauza: tr("Platforma virează încasările săptămânal, iar soldul final în cel mult 7 zile de la eveniment.", "The platform pays revenue out weekly, with the final balance within 7 days of the event.") });
  if (t.chargeback === "organizator") out.push({ id: "chargeback", grav: false, titlu: tr("Contestațiile la plată cad pe tine", "Chargebacks fall on you"), explicatie: tr("Plățile contestate de cumpărători se scad din banii tăi.", "Payments disputed by buyers are deducted from your money."), contraclauza: tr("Riscul de contestare a plăților (chargeback) rămâne la platformă, care procesează plata.", "Chargeback risk stays with the platform, which processes the payment.") });
  return out;
}

/** HubStage Fair Terms: toate condițiile corecte cunoscute și fără niciun semnal de risc. */
export function fairTerms(t: Terms): boolean {
  return redFlags(t).length === 0 && t.data_export === true && t.segregated === true && t.auto_renew === false
    && (t.term_years ?? 99) <= 4 && (t.exclusivity_pct ?? 100) < 100 && (t.refund_liability ?? "organizator") !== "organizator"
    && ((t.payout_mode ?? "dupa_eveniment") !== "dupa_eveniment" || (t.payout_days ?? 99) <= 7);
}

/** Cum spunem plata în română: „săptămânal (+3 zile)”, „la 7 zile după eveniment”. */
export function payoutLabel(t: Pick<Terms, "payout_mode" | "payout_days">): string {
  const plus = t.payout_days ? tr(` (+${t.payout_days} zile)`, ` (+${t.payout_days} days)`) : "";
  if (t.payout_mode === "saptamanal") return tr("săptămânal", "weekly") + plus;
  if (t.payout_mode === "lunar") return tr("lunar", "monthly") + plus;
  return t.payout_days != null ? tr(`la ${t.payout_days} zile după eveniment`, `${t.payout_days} days after the event`) : "—";
}

export type Ranked<T> = { item: T; cost: Cost; flags: Flag[]; fair: boolean };

/**
 * Recomandarea: cea mai ieftină ofertă fără riscuri grave; dacă toate au, cea mai ieftină. Explicația spune, simplu,
 * de ce: cât costă mai puțin pe tot evenimentul și cum plătește față de următoarea.
 */
export function recommend<T>(rows: Ranked<T>[], name: (t: T) => string, terms: (t: T) => Terms): { best: Ranked<T>; why: string } | null {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => a.cost.total - b.cost.total);
  const safe = sorted.filter((r) => !r.flags.some((f) => f.grav));
  const best = (safe[0] ?? sorted[0]);
  const other = sorted.find((r) => r !== best);
  const parts: string[] = [];
  if (other) {
    const diff = other.cost.total - best.cost.total;
    const risks = other.flags.filter((f) => f.grav).map((f) => f.titlu.toLowerCase()).join(", ");
    if (diff > 0.5) parts.push(tr(`costă cu ${money(Math.round(diff))} mai puțin pe tot evenimentul decât ${name(other.item)}`, `costs ${money(Math.round(diff))} less over the whole event than ${name(other.item)}`));
    else if (diff < -0.5) parts.push(tr(`e cu ${money(Math.round(-diff))} mai scumpă decât ${name(other.item)}, dar ${name(other.item)} are riscuri grave (${risks})`, `is ${money(Math.round(-diff))} more expensive than ${name(other.item)}, but ${name(other.item)} carries serious risks (${risks})`));
    const pb = payoutLabel(terms(best.item)), po = payoutLabel(terms(other.item));
    if (best.cost.avgDelayDays < other.cost.avgDelayDays) parts.push(tr(`plătește ${pb} în loc de ${po}`, `pays ${pb} instead of ${po}`));
  }
  if (best.fair) parts.push(tr("respectă toate condițiile HubStage Fair Terms", "meets every HubStage Fair Terms condition"));
  else if (!best.flags.length) parts.push(tr("nu are clauze de risc", "has no risky clauses"));
  if (!safe.length) parts.push(tr("atenție: toate ofertele au riscuri grave, cere contraoferte", "careful: every offer carries serious risks, so ask for counter-offers"));
  return { best, why: parts.length ? parts.join("; ") : tr("e singura ofertă primită", "it is the only offer received") };
}
