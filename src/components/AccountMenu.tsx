"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { logout } from "@/server/actions/auth";
import { setLang } from "@/server/actions/lang";
import { lang, t, type Lang } from "@/i18n";

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

const LANG_NAMES: [Lang, string][] = [["en", "English"], ["ro", "Română"]];

export function AccountMenu({ name, email }: { name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const current = lang();

  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);

  // O limbă nouă schimbă fiecare text și format de pe pagină: reîncărcăm pagina întreagă, nu doar datele ei.
  const choose = (l: Lang) => {
    if (l === current) return;
    start(async () => { await setLang(l); window.location.reload(); });
  };

  return (
    <div className="acct" ref={ref}>
      <button type="button" className={`av${open ? " open" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-label={t("Contul tău", "Your account")} onClick={() => setOpen(!open)}>
        {initials(name)}
      </button>
      {open ? (
        <div className="acct-menu" role="menu">
          <div className="who">
            <span className="av big" aria-hidden="true">{initials(name)}</span>
            <span><b>{name}</b><small>{email}</small></span>
          </div>
          <label className="lang">
            <span>{t("Limbă", "Language")}</span>
            <select value={current} disabled={pending} onChange={(e) => choose(e.target.value as Lang)} aria-label={t("Limba interfeței", "Interface language")}>
              {LANG_NAMES.map(([l, n]) => <option key={l} value={l}>{n}</option>)}
            </select>
          </label>
          <form action={logout}>
            <button type="submit" className="out" role="menuitem">{t("Ieși din cont", "Sign out")}</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
