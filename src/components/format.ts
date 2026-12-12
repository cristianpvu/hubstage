const nf = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const lei = (n: number) => nf.format(n);
export const lei2 = (n: number) => nf2.format(n);
