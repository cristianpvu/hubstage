// Numele în engleză pentru textele care vin din date (reguli, obligații pe țări, avize, depuneri, declarații).
// Datele legale rămân în română (sunt verificate pe textul oficial); aici e doar traducerea pentru interfață, pe id.
// Un id fără traducere se afișează cu textul din date.
import { t } from "./i18n.ts";

const RULES: Record<string, string> = {
  "tva.bilete.cota": "Standard VAT rate (applies to tickets, which aren't on a reduced rate)",
  "tva.declaratie.termen": "VAT return (D300) deadline",
  "curs.valutar.vanzari": "Exchange rate used to convert foreign-currency ticket sales into RON",
  "impozit.spectacole.cota": "Entertainment tax",
  "impozit.spectacole.termen": "Entertainment tax payment and filing deadline",
  "timbru.muzical.cota": "Music stamp duty",
  "timbru.muzical.termen": "Stamp duty payment deadline (music, theatre, cinema, entertainment)",
  "timbru.teatral.cota": "Theatre stamp duty",
  "timbru.cinematografic.cota": "Cinema stamp duty",
  "timbru.divertisment.cota": "Entertainment stamp duty",
  "crucea-rosie.timbru": "Red Cross stamp",
  "ucmr-ada.spectacol": "UCMR-ADA royalties for music shows (the “Show” line, not festivals or clubs)",
  "ucmr-ada.festival": "UCMR-ADA royalties for festivals",
  "credidam.remuneratie": "Performers' royalties (CREDIDAM) for recordings played at events",
  "upfr.remuneratie": "Record producers' royalties (UPFR) for recordings played at events",
  "bilete.fiscalizare": "Ticket registration with the city hall",
  "isu.aviz.cand": "When the fire safety (ISU) permit is required",
  "primarie.acord.cand": "Prior notice to the city hall for outdoor public gatherings (and its exemptions)",
  "paza.plan.cand": "Mandatory order and safety measures at sports events (organizer)",
  "ucmr-ada.termen-raport": "Deadline for sending the calculation report to UCMR-ADA",
  "credidam.termen": "CREDIDAM royalty payment deadline for events",
  "upfr.termen": "UPFR royalty payment deadline for events",
  "crucea-rosie.termen": "Red Cross stamp payment deadline",
  // obligații pe țări
  "eu.tva.loc-prestare": "Place of supply for admission to in-person events (where VAT is due)",
  "eu.tva.online": "Events streamed online to consumers: VAT is due in the buyer's country",
  "eu.tva.scutire-culturala": "VAT exemption for cultural services by public or recognised cultural bodies",
  "de.drepturi-autor": "Concert registration and setlist (Musikfolge) with GEMA",
  "de.artisti-straini.cota": "Withholding tax on non-resident artists' fees (plus solidarity surcharge)",
  "de.artisti-straini.prag": "Per-performance threshold below which no tax is withheld from non-resident artists",
  "de.artisti-straini.termen": "Quarterly withholding tax return deadline (Steueranmeldung with BZSt)",
  "gb.tva.bilete": "VAT rate for concert and show tickets",
  "gb.tva.scutire-culturala": "VAT exemption for cultural performances by eligible bodies",
  "gb.drepturi-autor": "Live music licence and setlist reporting (PRS for Music)",
  "gb.artisti-straini.cota": "Tax withheld from payments to foreign entertainers (basic rate)",
  "gb.artisti-straini.termen": "Deadline for the quarterly FEU1 return and payment of tax withheld",
  "bg.moneda": "Bulgaria's official currency and euro changeover date",
  "ro.artisti-straini.pf": "Tax on non-resident individual artists from the EU or treaty countries (with a residence certificate)",
  "ro.artisti-straini.firma": "Tax on non-resident artists' companies",
  "ro.artisti-straini.fara-certificat": "Tax withheld from non-resident artists without a tax residence certificate on the payment date",
  "ro.artisti-straini.termen": "Deadline to file and pay tax withheld from non-residents (D100)",
  "ro.artisti-straini.declaratie-anuala": "Annual information return on tax withheld from non-residents (form 207)",
  "ro.artisti-straini.curs": "Rate for non-residents' foreign-currency fees: the BNR rate on the payment day",
};

// Obligațiile la fel în mai multe țări: id-ul e „<țară>.<cheie>”, traducerea e pe cheie.
const PER_COUNTRY: Record<string, (org: string) => string> = {
  "tva.bilete": () => "VAT rate for show and concert tickets",
  "taxa-locala": () => "Local or entertainment taxes on tickets",
  "drepturi-autor": (org) => `Licence for performed music and setlist reporting${org ? ` (${org})` : ""}`,
  "artisti-straini.cota": () => "Withholding tax on non-resident artists' fees",
  "artisti-straini.termen": () => "Deadline to file and pay tax withheld from non-resident artists",
};

/** Numele unei reguli sau obligații, în limba interfeței. */
export function ruleLabel(id: string, ro: string): string {
  let en = RULES[id];
  if (!en) {
    const key = id.replace(/^[a-z]{2}\./, "");
    const org = /\(([^)]+)\)\s*$/.exec(ro)?.[1] ?? "";
    en = PER_COUNTRY[key]?.(org === "organismul de gestiune colectivă" ? "collecting society" : org) ?? "";
  }
  return en ? t(ro, en) : ro;
}

const AUTHORITIES: Record<string, string> = {
  "ANAF · D300, prin contabil": "ANAF · D300, via your accountant",
  "ANAF, D300 prin contabil": "ANAF, D300 via your accountant",
  "primăria localității": "the local city hall",
  "Primăria localității": "Local city hall",
  "Ministerul Culturii (organizațiile de creatori)": "Ministry of Culture (creators' organisations)",
  "Societatea Națională de Cruce Roșie": "Romanian Red Cross",
  "UCMR-ADA · drepturi de autor": "UCMR-ADA · copyright",
  "CREDIDAM · artiști interpreți": "CREDIDAM · performers",
  "UPFR · producători de fonograme": "UPFR · record producers",
  "ISU (Inspectoratul pentru Situații de Urgență) județean": "County ISU (Emergency Situations Inspectorate)",
  "Poliția / Jandarmeria": "Police / Gendarmerie",
  "Compartimentul de impozite și taxe locale": "Local tax office",
  "administrația fiscală din țara evenimentului": "the tax authority in the event's country",
  "OSS (ghișeul unic), în țara de înregistrare": "OSS (one-stop shop), in your country of registration",
  "ANAF · formularul 207": "ANAF · form 207",
};
/** O autoritate (ANAF, primăria, ISU…), în limba interfeței. */
export const authorityName = (ro: string | null | undefined) => (ro ? t(ro, AUTHORITIES[ro] ?? ro) : ro ?? null);

const DECLARATIONS: Record<string, string> = {
  "tva": "VAT", "impozit-spectacole": "Entertainment tax", "timbru-muzical": "Music stamp duty", "timbru-teatral": "Theatre stamp duty",
  "timbru-cinematografic": "Cinema stamp duty", "timbru-divertisment": "Entertainment stamp duty", "crucea-rosie": "Red Cross",
  "ucmr-ada": "UCMR-ADA", "credidam": "CREDIDAM", "upfr": "UPFR",
};
/** Eticheta scurtă a unei declarații (Timbru muzical, UCMR-ADA…). */
export const declarationName = (id: string, ro: string) => t(ro, DECLARATIONS[id] ?? ro);

const PERMITS: Record<string, { name: string; documents: string[] }> = {
  isu: { name: "Fire safety permit", documents: ["Fire safety plan", "Site plan with evacuation routes"] },
  primarie: { name: "Prior notice to the city hall (outdoor public gatherings)", documents: ["Prior notice (only if the event isn't exempt)"] },
  paza: { name: "Security and public order plan", documents: ["Contract with a licensed security company", "Security plan"] },
  fiscalizare: { name: "Ticket registration", documents: ["Application to register ticket series"] },
};
export const permitName = (id: string, ro: string) => t(ro, PERMITS[id]?.name ?? ro);
export const permitDocument = (id: string, i: number, ro: string) => t(ro, PERMITS[id]?.documents[i] ?? ro);

const FILINGS: Record<string, string> = {
  "ucmr-ada.raport": "Calculation report for UCMR-ADA",
  "upfr.raport": "Calculation report for UPFR (record producers)",
  "credidam.raport": "Calculation report for CREDIDAM (performers)",
  "impozit-spectacole.decont": "Entertainment tax return",
  "isu.aviz": "Fire safety permit application",
  "tva.contabil": "VAT (D300) statement for your accountant",
  "timbre.plata": "Stamp duty payment (music, theatre, cinema, entertainment)",
};
const UPLOADS: Record<string, string> = {
  scenariu: "Fire safety plan (drawn up by a certified specialist, with a qualified e-signature)",
  plan: "Site plan with evacuation routes",
};
export const filingName = (id: string, ro: string) => t(ro, FILINGS[id] ?? ro);
export const uploadName = (id: string, ro: string) => t(ro, UPLOADS[id] ?? ro);

const COUNTRIES: Record<string, string> = {
  RO: "Romania", MD: "Moldova", HU: "Hungary", BG: "Bulgaria", RS: "Serbia", PL: "Poland", AT: "Austria", DE: "Germany", GB: "United Kingdom",
  CZ: "Czechia", IT: "Italy", ES: "Spain", FR: "France", NL: "Netherlands", GR: "Greece", EU: "European Union", UA: "Ukraine", SK: "Slovakia",
  US: "United States", BE: "Belgium", PT: "Portugal", SE: "Sweden", DK: "Denmark", FI: "Finland", IE: "Ireland", HR: "Croatia", SI: "Slovenia",
  CH: "Switzerland", NO: "Norway", TR: "Türkiye",
};
const COUNTRIES_RO: Record<string, string> = {
  RO: "România", MD: "Moldova", HU: "Ungaria", BG: "Bulgaria", RS: "Serbia", PL: "Polonia", AT: "Austria", DE: "Germania", GB: "Marea Britanie",
  CZ: "Cehia", IT: "Italia", ES: "Spania", FR: "Franța", NL: "Țările de Jos", GR: "Grecia", EU: "Uniunea Europeană", UA: "Ucraina", SK: "Slovacia",
  US: "Statele Unite", BE: "Belgia", PT: "Portugalia", SE: "Suedia", DK: "Danemarca", FI: "Finlanda", IE: "Irlanda", HR: "Croația", SI: "Slovenia",
  CH: "Elveția", NO: "Norvegia", TR: "Turcia",
};
/** Numele unei țări după cod; `ro` = numele din date, dacă există. */
export const countryLabel = (cc: string, ro?: string) => t(ro ?? COUNTRIES_RO[cc] ?? cc, COUNTRIES[cc] ?? ro ?? cc);
