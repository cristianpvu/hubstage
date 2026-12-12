"use client";

import { useState, useTransition } from "react";
import { askAction } from "./actions";
import type { AskResult } from "@/server/legal/ask";

const LABEL: Record<AskResult["outcome"], string> = {
  raspuns: "răspuns cu citate verificate",
  fara_surse: "nu găsesc în surse",
  citat_invalid: "respins: citat care nu se regăsește în sursă",
  fara_cheie: "fără cheie API",
  eroare: "eroare",
};

export function AskBox() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<AskResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="panel stack">
      <h3>Întreabă sursele</h3>
      <p className="s">Răspunsul vine doar din articolele în vigoare sincronizate, iar fiecare citat e verificat literal. Dacă sursele nu acoperă întrebarea, primești „nu găsesc”.</p>
      <form
        onSubmit={(e) => { e.preventDefault(); if (q.trim()) start(async () => setRes(await askAction(q))); }}
        style={{ display: "flex", gap: 10 }}
      >
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ex. Pe ce bază se calculează timbrul muzical?" />
        <button className="btn" disabled={pending}>{pending ? "Caut…" : "Întreabă"}</button>
      </form>
      {res ? (
        <div className="stack">
          <span className={`tag ${res.outcome === "raspuns" ? "ok" : res.outcome === "citat_invalid" || res.outcome === "eroare" ? "bad" : "warn"}`}>{LABEL[res.outcome]}</span>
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
              <b>{c.sourceTitle}, {c.ref}</b> {c.officialUrl ? <a href={c.officialUrl} target="_blank" rel="noreferrer">(text oficial)</a> : null}
              <div>„{c.citedText}”</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
