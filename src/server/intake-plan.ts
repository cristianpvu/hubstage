import { readFileSync } from "node:fs";
import path from "node:path";
import { appliesTo, resolveRule } from "./legal/rules.ts";
import { permitsFor } from "./permits.ts";
import type { EventRow } from "./events.ts";
import { t } from "../i18n.ts";
import { countryLabel, ruleLabel } from "../i18n-data.ts";

// „Ce face HubStage pentru evenimentul ăsta”, calculat din tipul lui, înainte să existe. Nu conține nicio valoare
// legală: doar numele obligațiilor, din reguli. Dacă o regulă e verificată, spunem dacă se aplică tipului; dacă nu,
// obligația apare „în pregătire” (o completăm din sursa oficială), nu presupusă.

export type ChecklistItem = { group: "declaratii" | "avize" | "rapoarte" | "tara"; name: string; status: "da" | "nu" | "pregatire"; note: string };

type RuleRow = { id: string; kind: string; presentation?: { declaratie?: string | string[]; eticheta?: string; autoritate?: string } };
const rules = (): RuleRow[] => JSON.parse(readFileSync(path.resolve("data/legal/rules.json"), "utf8")).rules;

export function checklistFor(p: { kind: string; outdoor: boolean; free: boolean; country: string; capacity: number | null; platforms: number; own: boolean }): ChecklistItem[] {
  const out: ChecklistItem[] = [];
  const country = (p.country || "RO").toUpperCase();
  if (country !== "RO") {
    out.push({ group: "tara", name: t(`Obligațiile din ${countryLabel(country)}`, `Obligations in ${countryLabel(country)}`), status: "pregatire", note: t("Le adunăm din sursele oficiale ale țării; până atunci nu calculăm nimic presupus.", "We gather them from the country's official sources; until then we don't calculate anything assumed.") });
  } else {
    // Declarațiile: o intrare pe declarație, din regula ei de cotă / sumă (nu din cea de termen).
    const seen = new Set<string>();
    for (const r of rules()) {
      const d = r.presentation?.declaratie;
      if (!d || Array.isArray(d) || r.kind === "termen" || seen.has(d)) continue;
      seen.add(d);
      const res = resolveRule(r.id);
      const name = ruleLabel(r.id, r.presentation?.eticheta ?? (d.length <= 4 ? d.toUpperCase() : d));
      if (!res.ok) { out.push({ group: "declaratii", name, status: "pregatire", note: t("O completăm din sursa oficială; nu ai nimic de făcut.", "We complete it from the official source; nothing for you to do.") }); continue; }
      if (!appliesTo(res.from, p.kind)) { out.push({ group: "declaratii", name, status: "nu", note: t("Nu se aplică tipului ales.", "Doesn't apply to the chosen type.") }); continue; }
      out.push({ group: "declaratii", name, status: "da", note: p.free ? t("Fără încasări din bilete nu se calculează nimic din vânzări; o păstrăm în listă dacă regula cere raportare.", "With no ticket revenue nothing is calculated from sales; it stays on the list if the rule requires a report.") : t("O calculăm din vânzările de pe toate canalele.", "We calculate it from sales on every channel.") });
    }
    const fake = { id: "_nou", name: "", venue: null, city: null, starts_at: new Date().toISOString(), capacity: p.capacity, accent: "#000000", kind: p.kind, outdoor: p.outdoor ? 1 : 0, meta: "{}", venue_id: null } satisfies EventRow;
    for (const it of permitsFor(fake)) {
      out.push({ group: "avize", name: it.name, status: it.status === "obligatoriu" ? "da" : it.status === "nu_e_necesar" ? "nu" : "pregatire", note: it.status === "de_confirmat" ? t("De confirmat din regulă; îți spunem când e clar.", "To be confirmed from the rule; we'll tell you when it's clear.") : it.authority });
    }
  }
  if (p.platforms || p.own) out.push({ group: "rapoarte", name: t(`Rapoarte de vânzări de la ${p.platforms} ${p.platforms === 1 ? "platformă" : "platforme"}${p.own ? " și vânzarea proprie" : ""}`, `Sales reports from ${p.platforms} ${p.platforms === 1 ? "platform" : "platforms"}${p.own ? " and your own sales" : ""}`), status: "da", note: t("Le cerem într-un singur email și le citim automat.", "We request them in one email and read them automatically.") });
  if (!p.free) out.push({ group: "rapoarte", name: t("Decontul cu fiecare platformă", "Settlement with each platform"), status: "da", note: t("Verificăm comisionul reținut față de contract.", "We check the commission withheld against the contract.") });
  return out;
}
