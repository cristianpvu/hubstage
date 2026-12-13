"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { askHelp, quickAnswer } from "@/server/actions/asistent";
import type { GuideSection, HelpAnswer, VerifiedRule } from "@/server/asistent";
import { t } from "@/i18n";

// Asistentul din colțul paginii: „Despre pagina asta” (ghidul, fără AI) și întrebări. Pentru platformă răspunde din
// ghid; pentru taxe, termene, avize, din textele oficiale, cu citate verificate. Niciun răspuns fără sursă.
type Quick = { legal: boolean; rules: VerifiedRule[]; sections: GuideSection[] };
type Msg = { q: string; quick: Quick | null; a: HelpAnswer | null };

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
    const qq = text.trim();
    if (!qq || pending) return;
    setQ("");
    setMsgs((m) => [...m, { q: qq, quick: null, a: null }]);
    const idx = msgs.length;
    // Pasul 1, instant: ce știm sigur (reguli verificate, ghid). Pasul 2: răspunsul formulat, cu citate verificate.
    quickAnswer(qq).then((quick) => setMsgs((m) => m.map((x, i) => (i === idx ? { ...x, quick } : x)))).catch(() => {});
    start(async () => {
      const a = await askHelp(qq, eventId).catch(() => ({ kind: "nimic" as const, message: t("Nu am putut răspunde acum. Încearcă din nou.", "I couldn't answer right now. Try again.") }));
      setMsgs((m) => m.map((x, i) => (i === idx ? { ...x, a } : x)));
    });
  };

  return (
    <>
      <button type="button" className="as-fab" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t("Asistentul HubStage", "HubStage assistant")}>{open ? "×" : "?"}<span>{t("Asistent", "Assistant")}</span></button>
      {open ? (
        <aside className="as-panel" aria-label={t("Asistent", "Assistant")}>
          <div className="as-h"><b>{t("Asistent", "Assistant")}</b><span>{t("despre platformă, taxe, termene, avize", "about the platform, taxes, deadlines, permits")}</span></div>
          <div className="as-body">
            {page.map((s) => (
              <div key={s.id} className="as-page">
                <span className="tag">{t("pagina asta", "this page")}</span>
                <h4>{s.titlu}</h4>
                <p>{s.text}</p>
              </div>
            ))}
            <div className="as-sug">
              {[...page.flatMap((s) => s.intrebari), t("Când se plătește timbrul muzical?", "When is the music stamp duty paid?"), t("Ce bază are impozitul pe spectacole?", "What is the entertainment tax based on?")].slice(0, 5).map((x) => (
                <button key={x} type="button" onClick={() => send(x)} disabled={pending}>{x}</button>
              ))}
            </div>
            {msgs.map((m, i) => (
              <div key={i} className="as-msg">
                <div className="as-q">{m.q}</div>
                {!m.a ? (
                  <>
                    {m.quick?.rules.length ? <Rules rules={m.quick.rules} /> : null}
                    {m.quick && !m.quick.legal && m.quick.sections.length ? <div className="as-a">{m.quick.sections.map((s) => <p key={s.id}><b>{s.titlu}.</b> {s.text}</p>)}</div> : null}
                    <div className="as-a sub">{m.quick?.legal ? t("Formulez răspunsul din textele oficiale, cu citate verificate (poate dura până la un minut)…", "Writing the answer from the official texts, with verified quotes (this can take up to a minute)…") : t("Formulez răspunsul…", "Writing the answer…")}</div>
                  </>
                ) : <Answer a={m.a} hrefOf={hrefOf} />}
              </div>
            ))}
          </div>
          <form className="as-f" onSubmit={(e) => { e.preventDefault(); send(q); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Întreabă orice: cum fac…, când se plătește…", "Ask anything: how do I…, when is … due…")} aria-label={t("Întrebarea ta", "Your question")} />
            <button className="btn" disabled={pending || !q.trim()}>{t("Întreabă", "Ask")}</button>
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
          <p>{a.segments.map((s, i) => <span key={i}>{s.text}{s.refs.length ? <sup title={s.refs.map((r) => `„${r.citat}”`).join("\n")}>[{t("ghid", "guide")}]</sup> : null}</span>)}</p>
        ) : a.sections.map((s) => <p key={s.id}><b>{s.titlu}.</b> {s.text}</p>)}
        <div className="as-src">{t("Din ghidul HubStage", "From the HubStage guide")}: {a.sections.map((s) => <Link key={s.id} href={hrefOf(s)}>{s.titlu}</Link>)}</div>
      </div>
    );
  }
  const r = a.legal;
  const cits = r.segments.flatMap((s) => s.citations);
  return (
    <div className="as-a">
      {r.outcome === "raspuns" ? (
        <>
          <p>{r.segments.map((s, i) => <span key={i} style={s.citations.length ? undefined : { color: "var(--m)" }}>{s.text}{s.citations.map((c, j) => <sup key={j} title={`„${c.citedText}”`}>[{c.ref}]</sup>)}</span>)}</p>
          <div className="as-src">
            {cits.map((c, i) => (
              <div key={i} className="as-quote"><b>{c.sourceTitle}, {c.ref}</b>{c.officialUrl ? <> · <a href={c.officialUrl} target="_blank" rel="noreferrer">{t("textul oficial", "official text")}</a></> : null}<div>„{c.citedText}”</div></div>
            ))}
            <span className="tag ok">{t("citate verificate literal în textul oficial", "quotes checked word for word against the official text")}</span>
          </div>
        </>
      ) : null}
      {a.rules.length ? <Rules rules={a.rules} /> : r.outcome === "raspuns" ? null : (
        <p className="sub">{r.outcome === "fara_surse" ? t("Nu găsesc asta în textele oficiale pe care le avem. Nu răspundem din auzite: dacă e important, îți arătăm unde să întrebi.", "I can't find this in the official texts we hold. We don't answer from hearsay: if it matters, we'll show you where to ask.") : r.outcome === "fara_cheie" ? t("Asistentul juridic e oprit acum; textele oficiale sunt la Declarații, lângă fiecare sumă.", "The legal assistant is switched off right now; the official texts are under Taxes, next to each amount.") : r.outcome === "citat_invalid" ? t("Răspunsul găsit avea un citat care nu se regăsește exact în lege, așa că nu ți-l arătăm.", "The answer had a quote that doesn't appear exactly in the law, so we're not showing it.") : t("Nu am putut răspunde acum. Încearcă din nou.", "I couldn't answer right now. Try again.")}</p>
      )}
      {a.sections.length ? <div className="as-src">{t("Vezi și", "See also")}: {a.sections.map((s) => <Link key={s.id} href={hrefOf(s)}>{s.titlu}</Link>)}</div> : null}
    </div>
  );
}

function Rules({ rules }: { rules: VerifiedRule[] }) {
  return (
    <div className="as-a">
      <p>{t("Regulile verificate legate de întrebare:", "Verified rules related to your question:")}</p>
      <div className="as-src">
        {rules.map((x) => (
          <div key={x.id} className="as-quote"><b>{x.label}</b> · {x.source}{x.ref ? `, ${x.ref}` : ""}{x.url ? <> · <a href={x.url} target="_blank" rel="noreferrer">{t("textul oficial", "official text")}</a></> : null}<div>„{x.quote}”</div></div>
        ))}
        <span className="tag ok">{t("citate verificate literal în textul oficial", "quotes checked word for word against the official text")}</span>
      </div>
    </div>
  );
}
