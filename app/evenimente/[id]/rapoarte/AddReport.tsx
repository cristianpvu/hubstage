"use client";

import { useEffect, useRef, useState, useTransition } from "react";

type P = { id: string; name: string; color: string };

export function AddReport({ action, platforms }: { action: (f: FormData) => Promise<void>; platforms: P[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [platform, setPlatform] = useState(platforms[0]?.id ?? "");
  const [link, setLink] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const send = (files: File[], url = "") => {
    if (!files.length && !url) return;
    const fd = new FormData();
    fd.set("platform", platform);
    if (url) fd.set("link", url);
    for (const f of files) fd.append("files", f);
    setErr(null);
    start(async () => {
      try {
        await action(fd);
      } catch (e) {
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setErr(e instanceof Error ? e.message : "Încărcarea nu a mers. Încearcă din nou.");
      }
    });
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea")) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) { e.preventDefault(); send(files.map((f, i) => new File([f], f.name && f.name !== "image.png" ? f.name : `captura_${Date.now()}_${i}.png`, { type: f.type }))); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const color = platforms.find((p) => p.id === platform)?.color;

  return (
    <section
      className={`add${over ? " over" : ""}${busy ? " busy" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); send([...e.dataTransfer.files]); }}
    >
      <div className="txt">
        <h2>{busy ? "Se încarcă…" : over ? "Eliberează ca să adaugi." : "Adaugă aici orice raport."}</h2>
        <p>PDF, Excel, CSV sau o captură de ecran, de la orice platformă. Le citim, le verificăm și le adăugăm singuri în vânzări.</p>
        <div className="ways">
          <label className="from" style={{ ["--c" as string]: color }}>
            <i />
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platforma de pe care vine raportul">
              {platforms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <button type="button" className="main" disabled={busy} onClick={() => input.current?.click()}>Alege fișiere</button>
          <span className="hint">sau trage-le aici</span>
          <span className="hint">lipește o captură <kbd>⌘V</kbd></span>
          <button type="button" className="chip-l" onClick={() => setLinkOpen(!linkOpen)} aria-expanded={linkOpen}>Leagă un link public</button>
        </div>
        {linkOpen ? (
          <form className="link" onSubmit={(e) => { e.preventDefault(); send([], link.trim()); }}>
            <input type="url" required placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} aria-label="Link public de vânzări" autoFocus />
            <button type="submit" disabled={busy}>Leagă</button>
          </form>
        ) : null}
        {err ? <p className="err" role="alert">{err}</p> : null}
      </div>
      <div className="fan" aria-hidden="true">
        {[["PDF", "#7CC8FF", "d1"], ["XLS", "#FFB86B", "d2"], ["PNG", "#5FE0B5", "d3"]].map(([t, c, k]) => (
          <div key={k} className={`doc ${k}`}><i /><i /><i /><i /><b style={{ background: c }}>{t}</b></div>
        ))}
      </div>
      <input ref={input} type="file" multiple hidden accept=".pdf,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.heic" onChange={(e) => { send([...(e.target.files ?? [])]); e.target.value = ""; }} />
    </section>
  );
}
