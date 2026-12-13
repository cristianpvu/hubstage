"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { t } from "@/i18n";

export function ReportSearch() {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");

  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (q.trim()) next.set("q", q.trim()); else next.delete("q");
      next.delete("p");
      router.replace(`?${next}`, { scroll: false });
    }, 250);
    return () => clearTimeout(timer);
  }, [q, params, router]);

  return (
    <label className="search">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Caută fișier sau platformă", "Search file or platform")} aria-label={t("Caută rapoarte", "Search reports")} />
    </label>
  );
}
