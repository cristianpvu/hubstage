"use client";

import { useState } from "react";
import { t } from "@/i18n";

/** Copiază un text în clipboard (pachetul de listare, linkuri). */
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn sm" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>
      {done ? t("Copiat", "Copied") : label ?? t("Copiază", "Copy")}
    </button>
  );
}
