"use client";
import { t } from "@/i18n";

/** Pagina simulatorului se tipărește curat (fără meniu) ca memoriu de o pagină. */
export function PrintButton() {
  return <button type="button" className="btn" onClick={() => window.print()}>{t("Exportă pentru memoriu", "Export as a brief")}</button>;
}
