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

export function Gap({ text }: { text: string }) {
  return <div className="gap">[de completat: {text}]</div>;
}
