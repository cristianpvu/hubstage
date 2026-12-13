"use client";

import { useState, useTransition } from "react";
import { askAction } from "./actions";
import type { AskResult } from "@/server/legal/ask";
import { t } from "@/i18n";

const LABEL = (): Record<AskResult["outcome"], string> => ({
  raspuns: t("răspuns cu citate verificate", "answer with verified quotes"),
  fara_surse: t("nu găsesc în surse", "not found in the sources"),
  citat_invalid: t("respins: citat care nu se regăsește în sursă", "rejected: quote not found in the source"),
  fara_cheie: t("fără cheie API", "no API key"),
  eroare: t("eroare", "error"),
});

export function AskBox() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<AskResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="panel stack">
      <h3>{t("Întreabă sursele", "Ask the sources")}</h3>
      <p className="s">{t("Răspunsul vine doar din articolele în vigoare sincronizate, iar fiecare citat e verificat literal. Dacă sursele nu acoperă întrebarea, primești „nu găsesc”.", "The answer comes only from synced articles in force, and every quote is checked literally. If the sources don't cover the question, you get “not found”.")}</p>
      <form
        onSubmit={(e) => { e.preventDefault(); if (q.trim()) start(async () => setRes(await askAction(q))); }}
        style={{ display: "flex", gap: 10 }}
      >
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("ex. Pe ce bază se calculează timbrul muzical?", "e.g. What is the music stamp calculated on?")} />
        <button className="btn" disabled={pending}>{pending ? t("Caut…", "Searching…") : t("Întreabă", "Ask")}</button>
      </form>
      {res ? (
        <div className="stack">
          <span className={`tag ${res.outcome === "raspuns" ? "ok" : res.outcome === "citat_invalid" || res.outcome === "eroare" ? "bad" : "warn"}`}>{LABEL()[res.outcome]}</span>
          {res.message ? <p className="s">{res.message}</p> : null}
          {res.outcome === "raspuns" || res.outcome === "citat_invalid" ? (
            <div style={{ lineHeight: 1.7 }}>
              {res.segments.map((s, i) => (
                <span key={i}>
                  <span style={{ color: s.citations.length ? "var(--t)" : "var(--m)" }}>{s.text}</span>
                  {s.citations.map((c, j) => (
                    <sup key={j} title={c.citedText} style={{ color: c.ok ? "var(--ok)" : "var(--bad)", marginLeft: 2 }}>[{c.sourceId} {c.ref}]</sup>
                  ))}
                </span>
              ))}
            </div>
          ) : null}
          {res.segments.flatMap((s) => s.citations).map((c, i) => (
            <div key={i} className={`quote ${c.ok ? "" : "bad"}`}>
              <b>{c.sourceTitle}, {c.ref}</b> {c.officialUrl ? <a href={c.officialUrl} target="_blank" rel="noreferrer">({t("text oficial", "official text")})</a> : null}
              <div>„{c.citedText}”</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
