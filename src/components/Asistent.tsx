"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { askHelp } from "@/server/actions/asistent";
import type { GuideSection, HelpAnswer } from "@/server/asistent";

// Asistentul din colțul paginii: „Despre pagina asta” (ghidul, fără AI) și întrebări. Pentru platformă răspunde din
// ghid; pentru taxe, termene, avize, din textele oficiale, cu citate verificate. Niciun răspuns fără sursă.
type Msg = { q: string; a: HelpAnswer | null };

export function Asistent({ guide }: { guide: GuideSection[] }) {
  const path = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [pending, start] = useTransition();
  const eventId = /^\/evenimente\/([^/]+)\//.exec(path)?.[1];
  const here = guide.filter((s) => path.replace(/\/+$/, "").endsWith(s.pagina));
  const page = here.length ? here : guide.filter((s) => s.id === "evenimente");
  const base = eventId ? `/evenimente/${eventId}` : "/evenimente";
  const hrefOf = (s: GuideSection) => (["evenimente", "eveniment-nou", "marketing"].includes(s.id) ? s.pagina : `${base}${s.pagina}`);
  const send = (text: string) => {
    const t = text.trim();
    if (!t || pending) return;
    setQ("");
    setMsgs((m) => [...m, { q: t, a: null }]);
    start(async () => {
      const a = await askHelp(t, eventId).catch(() => ({ kind: "nimic" as const, message: "Nu am putut răspunde acum. Încearcă din nou." }));
      setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, a } : x)));
    });
  };

  return (
    <>
      <button type="button" className="as-fab" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Asistentul HubStage">{open ? "×" : "?"}<span>Asistent</span></button>
      {open ? (
        <aside className="as-panel" aria-label="Asistent">
          <div className="as-h"><b>Asistent</b><span>despre platformă, taxe, termene, avize</span></div>
          <div className="as-body">
            {page.map((s) => (
              <div key={s.id} className="as-page">
                <span className="tag">pagina asta</span>
                <h4>{s.titlu}</h4>
                <p>{s.text}</p>
              </div>
            ))}
            <div className="as-sug">
              {[...page.flatMap((s) => s.intrebari), "Când se plătește timbrul muzical?", "Ce bază are impozitul pe spectacole?"].slice(0, 5).map((x) => (
                <button key={x} type="button" onClick={() => send(x)} disabled={pending}>{x}</button>
              ))}
            </div>
            {msgs.map((m, i) => (
              <div key={i} className="as-msg">
                <div className="as-q">{m.q}</div>
                {!m.a ? <div className="as-a sub">{/(tax|timbru|tva|impozit|termen|aviz|ucmr|lege)/i.test(m.q) ? "Caut în textele oficiale…" : "Caut în ghid…"}</div> : <Answer a={m.a} hrefOf={hrefOf} />}
              </div>
            ))}
          </div>
          <form className="as-f" onSubmit={(e) => { e.preventDefault(); send(q); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Întreabă orice: cum fac…, când se plătește…" aria-label="Întrebarea ta" />
            <button className="btn" disabled={pending || !q.trim()}>Întreabă</button>
          </form>
        </aside>
      ) : null}
    </>
  );
}

function Answer({ a, hrefOf }: { a: HelpAnswer; hrefOf: (s: GuideSection) => string }) {
  if (a.kind === "nimic") return <div className="as-a sub">{a.message}</div>;
  if (a.kind === "ghid") {
    return (
      <div className="as-a">
        {a.mode === "ai" ? (
          <p>{a.segments.map((s, i) => <span key={i}>{s.text}{s.refs.length ? <sup title={s.refs.map((r) => `„${r.citat}”`).join("\n")}>[ghid]</sup> : null}</span>)}</p>
        ) : a.sections.map((s) => <p key={s.id}><b>{s.titlu}.</b> {s.text}</p>)}
        <div className="as-src">Din ghidul HubStage: {a.sections.map((s) => <Link key={s.id} href={hrefOf(s)}>{s.titlu}</Link>)}</div>
      </div>
    );
  }
  const r = a.legal;
  const cits = r.segments.flatMap((s) => s.citations);
  return (
    <div className="as-a">
      {r.outcome === "raspuns" ? (
        <>
          <p>{r.segments.map((s, i) => <span key={i}>{s.text}{s.citations.map((c, j) => <sup key={j} title={`„${c.citedText}”`}>[{c.ref}]</sup>)}</span>)}</p>
          <div className="as-src">
            {cits.map((c, i) => (
              <div key={i} className="as-quote"><b>{c.sourceTitle}, {c.ref}</b>{c.officialUrl ? <> · <a href={c.officialUrl} target="_blank" rel="noreferrer">textul oficial</a></> : null}<div>„{c.citedText}”</div></div>
            ))}
            <span className="tag ok">citate verificate literal în textul oficial</span>
          </div>
        </>
      ) : a.rules.length ? (
        <>
          <p>Din regulile verificate pe textul oficial:</p>
          <div className="as-src">
            {a.rules.map((x) => (
              <div key={x.id} className="as-quote"><b>{x.label}</b> · {x.source}{x.ref ? `, ${x.ref}` : ""}{x.url ? <> · <a href={x.url} target="_blank" rel="noreferrer">textul oficial</a></> : null}<div>„{x.quote}”</div></div>
            ))}
            <span className="tag ok">citate verificate literal în textul oficial</span>
          </div>
        </>
      ) : (
        <p className="sub">{r.outcome === "fara_surse" ? "Nu găsesc asta în textele oficiale pe care le avem. Nu răspundem din auzite: dacă e important, îți arătăm unde să întrebi." : r.outcome === "fara_cheie" ? "Asistentul juridic e oprit acum; textele oficiale sunt la Declarații, lângă fiecare sumă." : r.outcome === "citat_invalid" ? "Răspunsul găsit avea un citat care nu se regăsește exact în lege, așa că nu ți-l arătăm." : "Nu am putut răspunde acum. Încearcă din nou."}</p>
      )}
      {a.sections.length ? <div className="as-src">Vezi și: {a.sections.map((s) => <Link key={s.id} href={hrefOf(s)}>{s.titlu}</Link>)}</div> : null}
    </div>
  );
}
