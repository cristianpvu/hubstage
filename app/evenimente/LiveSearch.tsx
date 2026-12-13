"use client";

import { useEffect, useState } from "react";
import { t } from "@/i18n";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Căutare pe loc: ascunde cardurile (elementele cu data-q din #grid) care nu se potrivesc, la fiecare tastă.
 * Textul rămâne în URL (?q=), ca să supraviețuiască unui refresh sau schimbării filtrului.
 */
export function LiveSearch({ initial }: { initial: string }) {
  const [q, setQ] = useState(initial);
  useEffect(() => {
    const n = norm(q);
    let shown = 0;
    document.querySelectorAll<HTMLElement>("#grid [data-q]").forEach((el) => {
      const ok = !n || norm(el.dataset.q ?? "").includes(n);
      el.hidden = !ok;
      if (ok) shown++;
    });
    const add = document.querySelector<HTMLElement>("#grid .new");
    if (add) add.hidden = !!n;
    const empty = document.getElementById("grid-empty");
    if (empty) empty.hidden = shown > 0;
    const url = new URL(location.href);
    if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
    history.replaceState(history.state, "", url);
  }, [q]);
  return (
    <label className="search">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Caută eveniment", "Search events")} aria-label={t("Caută eveniment", "Search events")} />
    </label>
  );
}
