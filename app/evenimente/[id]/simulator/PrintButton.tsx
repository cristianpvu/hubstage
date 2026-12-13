"use client";

/** Pagina simulatorului se tipărește curat (fără meniu) ca memoriu de o pagină. */
export function PrintButton() {
  return <button type="button" className="btn" onClick={() => window.print()}>Exportă pentru memoriu</button>;
}
