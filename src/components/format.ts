const nf = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf1 = new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
export const lei = (n: number) => nf.format(n);
export const lei2 = (n: number) => nf2.format(n);
export const num1 = (n: number) => nf1.format(n);
/** −1.702 cu minus tipografic, sau +18.920 */
export const signed = (n: number, f: (n: number) => string = lei) => (n < 0 ? "−" : n > 0 ? "+" : "") + f(Math.abs(n));

const MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"];
/** „16 dec” */
export const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** „16.12.2026” */
export const dateRo = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
/** Zile întregi între două date ISO (b − a). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
