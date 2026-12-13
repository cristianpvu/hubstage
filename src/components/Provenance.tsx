import type { Provenance as P } from "@/server/legal/rules";
import { t } from "@/i18n";
import { dateRo } from "./format";

/**
 * De unde vine o cifră: act, articol, citat exact, cine a verificat și când. Apare lângă orice valoare juridică.
 * Titlul actului și citatul rămân în română: sunt textul oficial, nu o traducere.
 */
export function Provenance({ from }: { from: P }) {
  return (
    <div className="prov" title={from.quote}>
      <span className="pv-src">
        {from.officialUrl ? <a href={from.officialUrl} target="_blank" rel="noreferrer">{from.sourceTitle}</a> : from.sourceTitle}
        {from.sourceRef ? `, ${from.sourceRef}` : ""} · {t("verificat pe", "verified on")} {dateRo(from.verifiedAt.slice(0, 10))}
        {t("", " · official Romanian text")}
      </span>
      <q>{from.quote}</q>
    </div>
  );
}

// Ce completăm noi („în pregătire…”, „o completăm noi…”) nu e o eroare a organizatorului: se arată neutru, fără roșu.
const OURS = /^(în pregătire|o completăm noi|legea s-a modificat recent|being prepared|we'll complete|the law changed recently)|nu ai nimic de făcut|nothing for you to do/i;
export function Gap({ text }: { text: string }) {
  return OURS.test(text) ? <div className="gap soft">{text}</div> : <div className="gap">[{text}]</div>;
}
