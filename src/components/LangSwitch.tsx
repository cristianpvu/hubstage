"use client";

import { useTransition } from "react";
import { setLang } from "@/server/actions/lang";
import { lang, t, type Lang } from "@/i18n";

/** Alegerea limbii acolo unde nu există încă meniul contului (intrarea în cont, crearea contului). */
export function LangSwitch() {
  const [pending, start] = useTransition();
  const current = lang();
  const choose = (l: Lang) => { if (l !== current) start(async () => { await setLang(l); window.location.reload(); }); };
  return (
    <div className="lang-sw" role="group" aria-label={t("Limba interfeței", "Interface language")}>
      {(["en", "ro"] as Lang[]).map((l) => (
        <button key={l} type="button" disabled={pending} aria-pressed={l === current} className={l === current ? "on" : undefined} onClick={() => choose(l)}>
          {l === "en" ? "English" : "Română"}
        </button>
      ))}
    </div>
  );
}
