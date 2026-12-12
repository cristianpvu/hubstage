import type { Provenance as P } from "@/server/legal/rules";

/** De unde vine o cifră: act, articol, citat exact, cine a verificat și când. Apare lângă orice valoare juridică. */
export function Provenance({ from }: { from: P }) {
  return (
    <div className="prov">
      {from.officialUrl ? <a href={from.officialUrl} target="_blank" rel="noreferrer">{from.sourceTitle}</a> : from.sourceTitle}
      {from.sourceRef ? `, ${from.sourceRef}` : ""}: <q>{from.quote}</q>
      <br />
      {from.verifiedBy === "verificare automată" ? "verificată automat" : `verificat de ${from.verifiedBy}`}, {from.verifiedAt.slice(0, 10)}
    </div>
  );
}

// Ce completăm noi („în pregătire…”, „o completăm noi…”) nu e o eroare a organizatorului: se arată neutru, fără roșu.
const OURS = /^(în pregătire|o completăm noi|legea s-a modificat recent)|nu ai nimic de făcut/i;
export function Gap({ text }: { text: string }) {
  return OURS.test(text) ? <div className="gap soft">{text}</div> : <div className="gap">[{text}]</div>;
}
