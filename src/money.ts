// Monede. Orice sumă din aplicație are o monedă (cod ISO 4217): un rând de vânzare, un virament, prețul unei categorii.
// Sumele în monede diferite nu se adună niciodată direct: fie rămân separate (Money), fie se convertesc explicit, la un
// curs cu dată și sursă (src/server/fx.ts). Leul (RON) e moneda implicită, peste tot unde nu scrie altceva.
// Fișierul e pur (fără bază de date), ca să-l poată folosi și formularele din browser.
import { lang } from "./i18n.ts";

export const BASE = "RON";

/** Monedele pe care le poate alege organizatorul: cele pentru care BNR publică un curs de referință, plus leul. */
export const CURRENCIES = ["RON", "EUR", "USD", "GBP", "CHF", "HUF", "PLN", "CZK", "BGN", "MDL", "RSD", "SEK", "DKK", "NOK", "TRY", "UAH", "CAD", "AUD", "JPY", "ILS", "AED"] as const;

const NAMES_EN: Record<string, string> = {
  RON: "Romanian leu", EUR: "Euro", USD: "US dollar", GBP: "Pound sterling", CHF: "Swiss franc", HUF: "Hungarian forint",
  PLN: "Polish zloty", CZK: "Czech koruna", BGN: "Bulgarian lev", MDL: "Moldovan leu", RSD: "Serbian dinar", SEK: "Swedish krona",
  DKK: "Danish krone", NOK: "Norwegian krone", TRY: "Turkish lira", UAH: "Ukrainian hryvnia", CAD: "Canadian dollar",
  AUD: "Australian dollar", JPY: "Japanese yen", ILS: "Israeli shekel", AED: "UAE dirham",
};
const NAMES: Record<string, string> = {
  RON: "Leu românesc", EUR: "Euro", USD: "Dolar american", GBP: "Liră sterlină", CHF: "Franc elvețian", HUF: "Forint maghiar",
  PLN: "Zlot polonez", CZK: "Coroană cehă", BGN: "Leva bulgărească", MDL: "Leu moldovenesc", RSD: "Dinar sârbesc", SEK: "Coroană suedeză",
  DKK: "Coroană daneză", NOK: "Coroană norvegiană", TRY: "Liră turcească", UAH: "Grivnă ucraineană", CAD: "Dolar canadian",
  AUD: "Dolar australian", JPY: "Yen japonez", ILS: "Shekel israelian", AED: "Dirham EAU",
};
export const currencyName = (c: string) => (lang() === "ro" ? NAMES : NAMES_EN)[c] ?? c;

/** Un cod de monedă valid (trei litere mari), sau null. Nu ghicește: „lei” → RON, „€” → EUR, restul doar ca cod ISO. */
export function parseCurrency(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  if (/^(lei|leu|ron|lei noi)$/i.test(s)) return "RON";
  if (s === "€" || /^euro?$/i.test(s)) return "EUR";
  if (s === "$") return "USD";
  if (s === "£") return "GBP";
  return /^[A-Za-z]{3}$/.test(s) ? s.toUpperCase() : null;
}

/** Sume pe monede: { RON: 1200, EUR: 300 }. Nu are „total”: un total cere conversie. */
export type Money = Record<string, number>;

export function addTo(m: Money, currency: string, amount: number): Money {
  m[currency] = Math.round(((m[currency] ?? 0) + amount) * 100) / 100;
  return m;
}
export const currenciesOf = (m: Money) => Object.keys(m).filter((c) => Math.abs(m[c]) > 0.004).sort((a, b) => (a === BASE ? -1 : b === BASE ? 1 : a.localeCompare(b)));

/** Cum se scrie moneda lângă o sumă: „lei” pentru RON în română, altfel codul ISO („RON”, „EUR”, „USD”). */
export const unit = (c: string) => (c === "RON" && lang() === "ro" ? "lei" : c);
