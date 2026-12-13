import { lang, locale } from "../i18n.ts";

// Formatul numerelor și al datelor urmează limba interfeței: 1.234,5 în română, 1,234.5 în engleză.
const fmt = (min: number, max: number) => (n: number) =>
  new Intl.NumberFormat(locale(), { minimumFractionDigits: min, maximumFractionDigits: max }).format(n);
export const lei = fmt(0, 0);
export const lei2 = fmt(2, 2);
export const num1 = fmt(0, 1);
/** −1.702 cu minus tipografic, sau +18.920 */
export const signed = (n: number, f: (n: number) => string = lei) => (n < 0 ? "−" : n > 0 ? "+" : "") + f(Math.abs(n));

const MONTHS = {
  ro: ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};
const MONTHS_LONG = {
  ro: ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
export const monthShort = (m: number) => MONTHS[lang()][m];
export const monthLong = (m: number) => MONTHS_LONG[lang()][m];
/** „16 dec” / „16 Dec” */
export const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${monthShort(Number(iso.slice(5, 7)) - 1)}`;
/** „16 decembrie 2026” / „16 December 2026” */
export const dateLong = (iso: string) => `${Number(iso.slice(8, 10))} ${monthLong(Number(iso.slice(5, 7)) - 1)} ${iso.slice(0, 4)}`;
/** „16.12.2026” / „16 Dec 2026” */
export const dateRo = (iso: string) =>
  lang() === "ro" ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : `${Number(iso.slice(8, 10))} ${monthShort(Number(iso.slice(5, 7)) - 1)} ${iso.slice(0, 4)}`;
/** Zile întregi între două date ISO (b − a). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);

/** Unitatea afișată: „lei” pentru RON în română, altfel codul ISO. */
export const curUnit = (currency = "RON") => (currency === "RON" && lang() === "ro" ? "lei" : currency);
/** „1.234 lei”, „1,234 EUR”: suma cu moneda ei. `dec` = cu două zecimale. */
export const money = (n: number, currency = "RON", dec = false) => `${(dec ? lei2 : lei)(n)} ${curUnit(currency)}`;
/** Mai multe monede, fără să le adune: „1.200 lei + 300 EUR”. */
export const moneyList = (m: Record<string, number>, dec = false) => {
  const keys = Object.keys(m).filter((c) => Math.abs(m[c]) > 0.004).sort((a, b) => (a === "RON" ? -1 : b === "RON" ? 1 : a.localeCompare(b)));
  return keys.length ? keys.map((c) => money(m[c], c, dec)).join(" + ") : money(0);
};

/**
 * Perioada unui virament: „2026-12-01/2026-12-07” → „1 dec – 7 dec”, „toata” → „toată vânzarea”.
 * Perioadele vechi, scrise ca text („1 dec – 7 dec”), se traduc lună cu lună.
 */
export function periodText(p: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(p);
  if (m) return `${dayMonth(m[1])} – ${dayMonth(m[2])}`;
  if (p === "toata" || p === "toată vânzarea") return lang() === "ro" ? "toată vânzarea" : "whole sale";
  if (lang() === "ro") return p;
  return p.replace(/\b(ian|feb|mar|apr|mai|iun|iul|aug|sep|oct|nov|dec)\b/g, (x) => MONTHS.en[MONTHS.ro.indexOf(x)] ?? x);
}
