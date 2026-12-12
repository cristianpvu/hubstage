"use client";

import { useState } from "react";

/** Copiază un text în clipboard (pachetul de listare, linkuri). */
export function CopyButton({ text, label = "Copiază" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn sm" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>
      {done ? "Copiat" : label}
    </button>
  );
}
