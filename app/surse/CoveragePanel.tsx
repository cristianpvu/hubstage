import { computeCoverage, type CoverageItem } from "@/server/legal/coverage";

// Harta acoperirii (doar echipa): pe ce sursă oficială se sprijină fiecare lucru pe care îl primește organizatorul.
const AREA: Record<CoverageItem["area"], string> = {
  surse: "Surse oficiale", declaratii: "Taxe și declarații", termene: "Termene", avize: "Avize", depuneri: "Depuneri", institutii: "Instituții",
};

export function CoveragePanel() {
  const cov = computeCoverage();
  const areas = Object.keys(AREA) as CoverageItem["area"][];
  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="ph2">
        <h3>Acoperire cu surse oficiale</h3>
        <div className="r">
          <span className={`tag ${cov.gaps ? "bad" : "ok"}`}>{cov.gaps ? `${cov.gaps} goluri` : "fără goluri"}</span>
        </div>
      </div>
      <div style={{ padding: "4px 22px 18px" }}>
        <p className="sub">
          Fiecare sumă, termen, aviz, depunere și adresă pe care o vede organizatorul trebuie să vină dintr-o sursă oficială adusă la zi și
          dintr-o regulă verificată pe ea. Verificarea rulează în cod la fiecare ciclu; un gol nou apare în jurnal.
        </p>
        <div className="stack" style={{ marginTop: 12, gap: 14 }}>
          {areas.map((a) => {
            const items = cov.items.filter((i) => i.area === a);
            if (!items.length) return null;
            const bad = items.filter((i) => !i.ok);
            return (
              <div key={a}>
                <h3 style={{ fontSize: 14, marginBottom: 6 }}>
                  {AREA[a]} <span className="sub2">· {items.length - bad.length}/{items.length} acoperite</span>
                </h3>
                {[...bad, ...items.filter((i) => i.ok)].map((i) => (
                  <div key={i.key} style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: 12, alignItems: "baseline", fontSize: 13, padding: "3px 0" }}>
                    <span className={`tag ${i.ok ? "ok" : "bad"}`}>{i.ok ? "acoperit" : "gol"}</span>
                    <span><b style={{ fontWeight: 500 }}>{i.label}</b> <span className="sub2">· {i.detail}</span></span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
