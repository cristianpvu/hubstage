"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type SwitcherEvent = { id: string; name: string; accent: string; where: string; when: string; past: boolean };

/**
 * Selectorul din dreapta sus: pe un eveniment arată evenimentul curent; pe listă, „Toate evenimentele”.
 * La click se deschide lista tuturor evenimentelor; alegerea păstrează secțiunea în care ești (Decont → Decont).
 */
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
    <Link key={e.id} href={href(e.id)} className={`sw-it${e.id === current?.id ? " on" : ""}`} onClick={() => setOpen(false)} role="menuitem">
      <i style={{ background: e.accent }} />
      <span><b>{e.name}</b><small>{e.where}</small></span>
      <em>{e.when}</em>
    </Link>
  );

  return (
    <div className="sw" ref={ref}>
      <button type="button" className={`ev${open ? " open" : ""}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{current ? current.name : "Toate evenimentele"}</b>
        {current ? current.meta : null}
        <i>C</i>
      </button>
      {open ? (
        <div className="sw-menu" role="menu">
          <Link href="/evenimente" className={`sw-all${current ? "" : " on"}`} onClick={() => setOpen(false)} role="menuitem">
            <span className="sw-grid" aria-hidden="true"><i /><i /><i /><i /></span>
            <span><b>Vezi toate evenimentele</b><small>{events.length} evenimente</small></span>
          </Link>
          {upcoming.length ? <><div className="sw-h">Viitoare</div>{upcoming.map(item)}</> : null}
          {past.length ? <><div className="sw-h">Trecute</div>{past.map(item)}</> : null}
        </div>
      ) : null}
    </div>
  );
}
