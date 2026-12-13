import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { getDb, json } from "../db.ts";
import { resolveRule } from "../legal/rules.ts";
import { computeDeclarations } from "../calc/declaratii.ts";
import { contactFor, countyOf } from "../contacts.ts";
import { organizationOf, type Organization } from "../company.ts";
import { renderDoc, type DocSpec } from "./pdf.ts";
import type { EventRow } from "../events.ts";
import { planWithholding } from "../calc/artisti-straini.ts";
import { t } from "../../i18n.ts";

// Planul de depuneri al unui eveniment: pentru fiecare obligație din data/legal/depuneri.json pregătim tot ce se poate
// pregăti automat (documentele completate, destinatarul verificat, termenul, suma) și spunem exact ce lipsește.
// Nimic nu pleacă de aici: trimiterea e în send.ts, doar după aprobarea organizatorului.

export type Obligation = {
  id: string; nume: string; institutie: string | null; canal: "email" | "contabil" | "plata" | "portal"; cand: "inainte" | "dupa" | "lunar";
  declaratie?: string | string[]; termen_regula?: string; regula_obligatie?: string; semnatura: string;
  documente: string[]; incarcari: { id: string; nume: string }[]; subiect: string;
};
export type FilingRow = {
  id: number; event_id: string; obligation: string; period: string | null; status: string; channel: string | null; recipient: string | null;
  institution_id: string | null; subject: string | null; body: string | null; documents: string; missing: string; due_on: string | null;
  approved_by: string | null; approved_at: string | null; sent_at: string | null; message_id: string | null; error: string | null;
};
export type FilingDoc = { nume: string; fisier: string; generat: boolean; semnatura: string };

/** Ce lipsește până la semnătură; pagina îl recunoaște după prefix, deci e o constantă (în limba curentă). */
export const SIGNATURE_MISSING = () => t("semnătura electronică calificată a reprezentantului pe documente (încarcă documentele semnate)", "the representative's qualified e-signature on the documents (upload the signed documents)");
export const obligations = (): Obligation[] => JSON.parse(readFileSync(path.resolve("data/legal/depuneri.json"), "utf8")).depuneri;
export const filingDir = (eventId: string) => path.join(process.cwd(), "data", "filings", eventId.replace(/[^a-z0-9-]/gi, ""));

const lei = (n: number) => `${n.toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} lei`;
const dateRo = (iso: string) => new Date(iso).toLocaleDateString("ro-RO", { day: "2-digit", month: "long", year: "numeric" });

/** Termenul dintr-o regulă verificată: {zi, luna: "urmatoare"} sau {zile_dupa: n} (de la eveniment). */
// Calcul pe dată calendaristică (an, lună, zi din textul datei), fără fus orar: „16 decembrie + 25 de zile” e
// 10 ianuarie oriunde rulează serverul.
export function dueFrom(value: { zi?: number | string; luna?: string; an?: string; zile_dupa?: number; zile?: number; zile_lucratoare_dupa?: number; periodicitate?: string; exceptie_decembrie?: { zi: number; luna?: string } }, eventDate: string): string | null {
  const [y, m, d] = eventDate.slice(0, 10).split("-").map(Number);
  if (typeof value.zile_lucratoare_dupa === "number") {
    // Zile lucrătoare: sărim sâmbăta și duminica (sărbătorile legale nu sunt încă în calcul: termenul poate ieși cu o zi mai devreme, deci în siguranță).
    const dt = new Date(Date.UTC(y, m - 1, d));
    for (let left = value.zile_lucratoare_dupa; left > 0;) { dt.setUTCDate(dt.getUTCDate() + 1); if (dt.getUTCDay() % 6 !== 0) left--; }
    return dt.toISOString().slice(0, 10);
  }
  // Legea spune doar „trimestrial”, fără zi (ex. Crucea Roșie): luăm, prudent, ultima zi a trimestrului evenimentului.
  if (value.periodicitate === "trimestrial") return new Date(Date.UTC(y, Math.ceil(m / 3) * 3, 0)).toISOString().slice(0, 10);
  // Excepție pentru luna decembrie (ex. timbrele: „cu excepția lunii decembrie, pentru care termenul este 31 ianuarie”).
  if (m === 12 && value.exceptie_decembrie) return new Date(Date.UTC(y + 1, 0, value.exceptie_decembrie.zi)).toISOString().slice(0, 10);
  if (typeof value.zile_dupa === "number" || typeof value.zile === "number") {
    const n = (value.zile_dupa ?? value.zile)!;
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  // „Ultima zi a lunii februarie a anului următor” (ex. declarația informativă 207): o lună numită, din anul următor.
  const MONTHS = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];
  const named = value.luna ? MONTHS.indexOf(value.luna) : -1;
  if (named >= 0 && value.an === "urmator") {
    return value.zi === "ultima" ? new Date(Date.UTC(y + 1, named + 1, 0)).toISOString().slice(0, 10)
      : typeof value.zi === "number" ? new Date(Date.UTC(y + 1, named, value.zi)).toISOString().slice(0, 10) : null;
  }
  if (value.zi === "ultima" && value.luna?.startsWith("urmatoare")) return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  if (typeof value.zi === "number" && value.luna?.startsWith("urmatoare")) {
    return new Date(Date.UTC(y, m, value.zi)).toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Firma care depune: a proprietarului evenimentului, sau a utilizatorului care pregătește depunerea. Niciodată „prima
 * firmă găsită”: într-o platformă cu mai mulți organizatori, datele unei firme nu ajung în documentele alteia.
 */
function owner(e: EventRow, actingUserId?: number): { org: Organization | undefined; userEmail: string | null } {
  const db = getDb();
  const ownerId = (e as EventRow & { owner_id?: number | null }).owner_id ?? actingUserId;
  if (!ownerId) return { org: undefined, userEmail: null };
  const u = db.prepare("SELECT email FROM users WHERE id = ?").get(ownerId) as { email: string } | undefined;
  return { org: organizationOf(ownerId), userEmail: u?.email ?? null };
}

export async function planFilings(eventId: string, actingUserId?: number): Promise<FilingRow[]> {
  const db = getDb();
  const e = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId) as EventRow | undefined;
  if (!e) throw new Error(t("Evenimentul nu există.", "Event not found."));
  const meta = json<{ sector?: string; judet?: string }>(e.meta, {});
  const { org } = owner(e, actingUserId);
  const decl = computeDeclarations(eventId);
  const county = meta.judet ?? countyOf(e.city);
  const locality = e.city === "București" && meta.sector ? `București Sector ${meta.sector}` : e.city;
  const period = e.starts_at.slice(0, 7);
  const dir = filingDir(eventId);
  mkdirSync(dir, { recursive: true });

  for (const o of obligations()) {
    // Perioada: luna, pentru deconturile lunare; șir gol pentru cele legate de eveniment (NULL nu e unic în SQLite).
    const per = o.cand === "lunar" ? period : "";
    const existing = db.prepare("SELECT * FROM filings WHERE event_id = ? AND obligation = ? AND period = ?").get(eventId, o.id, per) as FilingRow | undefined;
    if (existing && ["trimis", "confirmat"].includes(existing.status)) continue;
    // Eveniment în altă țară: depunerile românești nu se aplică (obligațiile de acolo sunt în Internațional).
    if ((e.country || "RO").toUpperCase() !== "RO") {
      if (existing) db.prepare("DELETE FROM filings WHERE id = ?").run(existing.id);
      continue;
    }
    // Documentele deja semnate nu se regenerează (s-ar pierde semnătura): depunerea rămâne cum a semnat-o organizatorul.
    if (existing && json<FilingDoc[]>(existing.documents, []).some((d) => d.semnatura === "simulata" || d.semnatura === "calificata_aplicata")) continue;
    const missing: string[] = [];

    // Obligația se aplică? (ex. avizul ISU: regula verificată spune când e obligatoriu)
    if (o.regula_obligatie) {
      const r = resolveRule(o.regula_obligatie);
      if (!r.ok) missing.push(t(`dacă e obligatoriu pentru acest eveniment: ${r.gap}`, `whether it's required for this event: ${r.gap}`));
    }

    // Suma, din Declarații
    const ids = o.declaratie ? (Array.isArray(o.declaratie) ? o.declaratie : [o.declaratie]) : [];
    const lines = decl.lines.filter((l) => ids.includes(l.id));
    // Declarația nu se aplică acestui tip de eveniment (ex. Crucea Roșie la un concert): nici depunerea nu există.
    if (lines.length && lines.every((l) => l.ok && l.na)) {
      if (existing) db.prepare("DELETE FROM filings WHERE id = ?").run(existing.id);
      continue;
    }
    if (ids.length && decl.totals.gross <= 0 && !decl.fxGap) missing.push(t("nu există încă vânzări confirmate pentru eveniment (Rapoarte)", "there are no confirmed sales for the event yet (Reports)"));
    // Documentele scriu încasările în lei: cu vânzări în valută neconvertibile, totalul lor n-ar fi complet.
    if (ids.length && decl.fxGap && !lines.some((l) => !l.ok && l.gap === decl.fxGap)) missing.push(t(`încasările în lei: ${decl.fxGap}`, `revenue in RON: ${decl.fxGap}`));
    for (const l of lines) if (!l.ok) missing.push(t(`suma ${l.label}: ${l.gap}`, `${l.label} amount: ${l.gap}`));
    const amount = lines.reduce((a, l) => a + (l.ok ? l.amount : 0), 0);

    // Termenul
    let due: string | null = null;
    if (o.termen_regula) {
      const r = resolveRule<{ zi?: number; luna?: string; zile_dupa?: number }>(o.termen_regula);
      // Un termen încă neverificat nu blochează depunerea: apare „—”, iar documentul se poate trimite oricum din timp.
      if (r.ok) due = dueFrom(r.value, e.starts_at);
    }

    // Destinatarul (doar contacte verificate pe pagina oficială)
    let recipient: string | null = null, institutionId: string | null = null;
    if (o.canal === "email" && o.institutie) {
      if (o.institutie === "ditl" && e.city === "București" && !meta.sector) missing.push(t("sectorul în care are loc evenimentul (pentru direcția de taxe competentă)", "the Bucharest sector of the event (for the competent tax office)"));
      else {
        const c = contactFor(o.institutie, county, locality);
        institutionId = c.inst?.id ?? null;
        if (c.contact?.email) recipient = c.contact.email; else missing.push(c.gap ?? t("adresa instituției", "the institution's address"));
      }
    }
    if (o.canal === "contabil") { recipient = org?.email_contabil ?? null; if (!recipient) missing.push(t("emailul contabilului (o singură dată, în datele firmei)", "your accountant's email (once, in the company details)")); }

    // Firma, semnătura, documentele organizatorului
    if (!org) missing.push(t("datele firmei: CUI-ul (restul se completează automat de la ANAF)", "company details: the tax ID (CUI); the rest is filled in from ANAF"));
    if (o.semnatura === "calificata") missing.push(SIGNATURE_MISSING());
    const uploads = existing ? json<FilingDoc[]>(existing.documents, []).filter((d) => !d.generat) : [];
    for (const u of o.incarcari) if (!uploads.some((d) => d.nume === u.nume)) missing.push(u.nume);

    // Documentele generate
    const docs: FilingDoc[] = [];
    for (const kind of o.documente) {
      const spec = docSpec(kind, { e, org, decl, lines, amount, due, o, period });
      if (!spec) continue;
      const fisier = `${o.id}${o.cand === "lunar" ? `-${period}` : ""}-${kind}.pdf`;
      writeFileSync(path.join(dir, fisier), await renderDoc(spec));
      docs.push({ nume: spec.title, fisier, generat: true, semnatura: o.semnatura });
    }

    const fill = (s: string) => s.replace("{eveniment}", e.name).replace("{data}", dateRo(e.starts_at)).replace("{organizator}", org?.denumire ?? "organizator")
      .replace("{cui}", org?.cui ?? "—").replace("{luna}", period).replace("{loc}", [e.venue, e.city].filter(Boolean).join(", "));
    const subject = fill(o.subiect);
    const body = emailBody(o, e, org, amount, due);
    const status = missing.length ? "lipsa_date" : "pregatit";
    db.prepare(
      `INSERT INTO filings (event_id, obligation, period, status, channel, recipient, institution_id, subject, body, documents, missing, due_on, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(event_id, obligation, period) DO UPDATE SET status = CASE WHEN filings.status IN ('aprobat') AND excluded.status = 'pregatit' THEN filings.status ELSE excluded.status END,
         channel = excluded.channel, recipient = excluded.recipient, institution_id = excluded.institution_id, subject = excluded.subject,
         body = excluded.body, documents = excluded.documents, missing = excluded.missing, due_on = excluded.due_on, updated_at = datetime('now')`,
    ).run(eventId, o.id, per, status, o.canal, recipient, institutionId, subject, body,
      JSON.stringify([...docs, ...uploads]), JSON.stringify(missing), due);
  }
  // Impozitul reținut artiștilor nerezidenți (România sau țara evenimentului).
  planWithholding(e, actingUserId);
  return db.prepare("SELECT * FROM filings WHERE event_id = ? ORDER BY due_on IS NULL, due_on, id").all(eventId) as FilingRow[];
}

function emailBody(o: Obligation, e: EventRow, org: Organization | undefined, amount: number, due: string | null): string {
  const who = org?.denumire ? `${org.denumire} (CUI ${org.cui})` : "organizatorul evenimentului";
  return [
    "Bună ziua,",
    "",
    `Vă transmitem, în numele ${who}, ${o.nume.toLowerCase()} pentru evenimentul „${e.name}” (${[e.venue, e.city].filter(Boolean).join(", ")}, ${dateRo(e.starts_at)}).`,
    amount > 0 ? `Suma calculată: ${lei(amount)}.` : "",
    due ? `Termen: ${dateRo(due)}.` : "",
    "Documentele sunt atașate. Pentru orice clarificare, vă rugăm să răspundeți la acest mesaj.",
    "",
    "Cu stimă,",
    org?.reprezentant ?? who,
    "",
    "Mesaj transmis prin HubStage.",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}

type Ctx = { e: EventRow; org: Organization | undefined; decl: ReturnType<typeof computeDeclarations>; lines: ReturnType<typeof computeDeclarations>["lines"]; amount: number; due: string | null; o: Obligation; period: string };

/** Ce remunerație acoperă raportul de calcul, pe organism de gestiune colectivă. */
const RAPORT_TITLU: Record<string, string> = {
  "ucmr-ada": "remunerația autorilor pentru comunicarea publică a operelor muzicale",
  credidam: "remunerația artiștilor interpreți pentru comunicarea publică a fonogramelor",
  upfr: "remunerația producătorilor de fonograme pentru comunicarea publică",
};

function docSpec(kind: string, c: Ctx): DocSpec | null {
  const { e, org, decl } = c;
  const firm: [string, string][] = [
    ["Organizator", org?.denumire ?? "de completat (CUI)"], ["CUI", org?.cui ?? "—"], ["Sediu", org?.adresa ?? "—"],
    ["Eveniment", e.name], ["Loc", [e.venue, e.city].filter(Boolean).join(", ")], ["Data", dateRo(e.starts_at)],
  ];
  const computed = c.lines.length > 0 && c.lines.every((l) => l.ok);
  const provenance = c.lines.flatMap((l) => (l.ok ? [`${l.label}: ${l.formula}. Sursa: ${l.from.sourceTitle}${l.from.sourceRef ? `, ${l.from.sourceRef}` : ""}: „${l.from.quote.slice(0, 220)}${l.from.quote.length > 220 ? "…" : ""}”`] : []));
  const byPlatform = { head: ["Platformă", "Bilete", "Încasări (lei)"], rows: decl.platforms.map((p) => [p.name, String(p.tickets), lei(p.gross)]), widths: [235, 90, 170] };
  const sig = { label: "Reprezentant legal", name: org?.reprezentant ?? "" };

  switch (kind) {
    case "raport_calcul": return {
      title: `Raport de calcul: ${RAPORT_TITLU[c.o.institutie ?? ""] ?? "remunerația pentru comunicarea publică"}`,
      subtitle: `Către ${(c.o.institutie ?? "").toUpperCase()} · ${e.name} · generat ${dateRo(new Date().toISOString())}`,
      sections: [
        { rows: firm },
        { heading: "Încasări din vânzarea biletelor, pe platforme", table: byPlatform },
        { rows: [["Total bilete", String(decl.totals.tickets)], ["Încasări brute", lei(decl.totals.gross)], ["Baza fără TVA", decl.vatBase.ok ? lei(decl.vatBase.value) : "—"], ["Remunerația calculată", computed ? lei(c.amount) : "de completat"]] },
        { small: provenance },
      ],
      signature: sig,
    };
    case "decont_impozit": return {
      title: `Decont impozit pe spectacole · luna ${c.period}`,
      subtitle: `Către direcția de impozite și taxe locale · ${e.city ?? ""}`,
      sections: [
        { rows: firm },
        { heading: "Bilete vândute și încasări", table: byPlatform },
        { rows: [["Încasări fără TVA (baza impozitului)", decl.vatBase.ok ? lei(decl.vatBase.value) : "—"], ["Impozit datorat", computed ? lei(c.amount) : "de completat: cota stabilită de consiliul local"], ["Termen de plată", c.due ? dateRo(c.due) : "—"]] },
        { small: provenance },
      ],
      signature: sig,
    };
    case "cerere_isu": return {
      title: "Cerere pentru emiterea avizului / autorizației de securitate la incendiu",
      subtitle: `Către Inspectoratul pentru Situații de Urgență · ${e.city ?? ""}`,
      sections: [
        { rows: [...firm, ["Capacitate", e.capacity ? `${e.capacity} persoane` : "—"], ["Tip", `${e.kind}${e.outdoor ? ", în aer liber" : ""}`]] },
        { paragraphs: [`Subsemnatul, în calitate de reprezentant legal al ${org?.denumire ?? "organizatorului"}, solicit emiterea avizului / autorizației de securitate la incendiu pentru evenimentul de mai sus. Anexez scenariul de securitate la incendiu și planul amplasamentului cu căile de evacuare.`] },
      ],
      signature: sig,
    };
    case "situatie_tva": return {
      title: `Situația TVA din vânzarea biletelor · luna ${c.period}`,
      subtitle: `Pentru contabil (decontul de TVA, D300) · ${e.name}`,
      sections: [
        { rows: firm },
        { heading: "Încasări pe platforme", table: byPlatform },
        { rows: [["Încasări brute (cu TVA)", lei(decl.totals.gross)], ["Baza impozabilă", decl.vatBase.ok ? lei(decl.vatBase.value) : "—"], ["TVA colectată", computed ? lei(c.amount) : "—"], ["Termen D300", c.due ? dateRo(c.due) : "—"]] },
        { small: provenance },
      ],
    };
    case "instructiuni_plata": return {
      title: `Plata timbrelor · luna ${c.period}`,
      subtitle: e.name,
      sections: [
        { rows: firm },
        { heading: "Sume de plată", table: { head: ["Timbru", "Calcul", "Sumă"], rows: c.lines.map((l) => [l.label, l.ok ? l.formula : l.gap.slice(0, 80), l.ok ? lei(l.amount) : "—"]), widths: [130, 250, 115] } },
        { paragraphs: ["Beneficiarul și contul se completează din sursa oficială a organizației de creatori; până la verificarea lor, plata nu se inițiază."] },
        { small: provenance },
      ],
    };
  }
  return null;
}

export function filingsOf(eventId: string): FilingRow[] {
  return getDb().prepare("SELECT * FROM filings WHERE event_id = ? ORDER BY due_on IS NULL, due_on, id").all(eventId) as FilingRow[];
}

export function docPath(eventId: string, fisier: string): string | null {
  const p = path.join(filingDir(eventId), path.basename(fisier));
  return existsSync(p) ? p : null;
}
