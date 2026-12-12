// Modul demo (implicit, pentru hackathon): tot ce ar ieși din platformă e simulat, cu aceeași formă ca fluxul real.
//   - emailurile se construiesc complet (.eml, cu atașamente) dar NU se trimit; instituția „confirmă” cu un număr simulat;
//   - semnătura electronică calificată e un bloc vizibil „SIMULARE” pe PDF, fără valoare juridică;
//   - plata (inițiere PSD2) e un flux simulat: banca, consimțământul, referința; niciun ban nu se mișcă.
// Calculele, sursele juridice, contactele verificate și documentele sunt reale. HUBSTAGE_DEMO=0 dezactivează modul.
export const demoMode = () => process.env.HUBSTAGE_DEMO !== "0";

export function demoRef(prefix: string): string {
  const d = new Date();
  return `${prefix}-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${Math.floor(Math.random() * 90000 + 10000)}`;
}
