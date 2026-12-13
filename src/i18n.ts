// Limba interfeței: engleză implicit, română la alegere (meniul contului). Fiecare text are ambele variante, scrise
// lângă locul unde apare: t("Ieși din cont", "Sign out"). Limba se citește din cookie, sincron, oriunde:
//  - pe server (componente, acțiuni, rute), prin cererea curentă (vezi instrumentation.ts);
//  - în browser, din document.cookie;
//  - în scripturi și teste, din HUBSTAGE_LANG.
export type Lang = "en" | "ro";
export const LANGS: Lang[] = ["en", "ro"];
export const LANG_COOKIE = "hs_lang";
export const DEFAULT_LANG: Lang = "en";

const g = globalThis as { __hsLang?: () => Lang | undefined; __hsForce?: Lang };
export const asLang = (v: unknown): Lang | undefined => (v === "en" || v === "ro" ? v : undefined);

/** Serverul înregistrează aici cum citește cookie-ul cererii curente. */
export function registerLangResolver(fn: () => Lang | undefined) {
  g.__hsLang = fn;
}

export function lang(): Lang {
  if (g.__hsForce) return g.__hsForce;
  if (typeof document !== "undefined") {
    const m = document.cookie.match(new RegExp(`(?:^|; )${LANG_COOKIE}=(en|ro)`));
    return asLang(m?.[1]) ?? DEFAULT_LANG;
  }
  return g.__hsLang?.() ?? asLang(process.env.HUBSTAGE_LANG) ?? DEFAULT_LANG;
}

/**
 * Rulează `fn` (sincron) într-o limbă anume: pentru texte care se salvează în ambele limbi (verificările unui raport,
 * notele lui), ca pagina să-l arate apoi în limba aleasă de cine o deschide.
 */
export function withLang<T>(l: Lang, fn: () => T): T {
  const prev = g.__hsForce;
  g.__hsForce = l;
  try { return fn(); } finally { g.__hsForce = prev; }
}

/** Un text în ambele limbi, ca să fie salvat: { ro, en }. */
export const both = (fn: () => string) => ({ ro: withLang("ro", fn), en: withLang("en", fn) });

/** Textul în limba curentă: t(română, engleză). */
export const t = (ro: string, en: string): string => (lang() === "ro" ? ro : en);

/** Plural simplu: plural(n, ["bilet", "bilete"], ["ticket", "tickets"]) → „1 bilet”, „3 tickets”. */
export function plural(n: number, ro: [string, string], en: [string, string]) {
  const [one, many] = lang() === "ro" ? ro : en;
  return n === 1 ? one : many;
}

export const locale = () => (lang() === "ro" ? "ro-RO" : "en-GB");
