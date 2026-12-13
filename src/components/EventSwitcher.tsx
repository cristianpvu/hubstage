"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";

export type SwitcherEvent = { id: string; name: string; when: string; past: boolean };

export function EventSwitcher({ current, section, events }: { current?: { id: string; name: string; meta: string }; section?: string; events: SwitcherEvent[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);

  const upcoming = events.filter((e) => !e.past);
  const past = events.filter((e) => e.past);
  const href = (id: string) => `/evenimente/${id}/${section ?? "tablou"}`;
  const item = (e: SwitcherEvent) => (
    <Link key={e.id} href={href(e.id)} className={`sw-it${e.id === current?.id ? " on" : ""}${e.past ? " past" : ""}`} onClick={() => setOpen(false)} role="menuitem">
      <span>{e.name}</span>
      <em>{e.when}</em>
    </Link>
  );

  return (
    <div className="sw" ref={ref}>
      <button type="button" className={`ev${open ? " open" : ""}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{current ? current.name : t("Toate evenimentele", "All events")}</b>
        {current ? current.meta : null}
      </button>
      {open ? (
        <div className="sw-menu" role="menu">
          <Link href="/evenimente" className={`sw-all${current ? "" : " on"}`} onClick={() => setOpen(false)} role="menuitem">
            <span>{t("Toate evenimentele", "All events")}</span>
            <em>{events.length}</em>
          </Link>
          <div className="sw-list">
            {upcoming.map(item)}
            {past.length ? <div className="sw-sep">{t("Trecute", "Past")}</div> : null}
            {past.map(item)}
          </div>
        </div>
      ) : null}
    </div>
  );
}
