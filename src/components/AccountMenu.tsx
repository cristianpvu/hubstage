"use client";

import { useEffect, useRef, useState } from "react";
import { logout } from "@/server/actions/auth";

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export function AccountMenu({ name, email }: { name: string; email: string }) {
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

  return (
    <div className="acct" ref={ref}>
      <button type="button" className={`av${open ? " open" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-label="Contul tău" onClick={() => setOpen(!open)}>
        {initials(name)}
      </button>
      {open ? (
        <div className="acct-menu" role="menu">
          <div className="who">
            <span className="av big" aria-hidden="true">{initials(name)}</span>
            <span><b>{name}</b><small>{email}</small></span>
          </div>
          <form action={logout}>
            <button type="submit" className="out" role="menuitem">Ieși din cont</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
