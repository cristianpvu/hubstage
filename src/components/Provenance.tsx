import type { Provenance as P } from "@/server/legal/rules";
import { t } from "@/i18n";
import { dateRo } from "./format";

/**
 * De unde vine o cifră: act, articol, citat exact, cine a verificat și când. Apare lângă orice valoare juridică.
 * Titlul actului și citatul rămân în română: sunt textul oficial, nu o traducere.
 */
export function Provenance({ from }: { from: P }) {
  return (
    <div className="prov">
      {from.officialUrl ? <a href={from.officialUrl} target="_blank" rel="noreferrer">{from.sourceTitle}</a> : from.sourceTitle}
      {from.sourceRef ? `, ${from.sourceRef}` : ""}: <q>{from.quote}</q>
      <br />
      {from.verifiedBy === "verificare automată" ? t("verificată automat", "verified automatically") : t(`verificat de ${from.verifiedBy}`, `verified by ${from.verifiedBy}`)}, {dateRo(from.verifiedAt.slice(0, 10))}
      {t("", " · official Romanian text")}
    </div>
  );
}

export function Gap({ text }: { text: string }) {
  return <div className="gap">[{text}]</div>;
}
