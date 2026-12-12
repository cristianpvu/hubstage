"use client";

import { useRef, useState, useTransition } from "react";

type P = { id: string; name: string };

/** Zona de încărcare: tragi fișierele sau le alegi; cu platforma aleasă, pleacă la server singure. */
export function DropForm({ action, platforms }: { action: (f: FormData) => Promise<void>; platforms: P[] }) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const send = (files?: FileList | null) => {
    if (!form.current) return;
    const fd = new FormData(form.current);
    if (files) { fd.delete("files"); for (const f of files) fd.append("files", f); }
    setErr(null);
    start(async () => {
      try { await action(fd); } catch (e) {
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setErr(e instanceof Error ? e.message : "Încărcarea nu a mers. Încearcă din nou.");
      }
    });
  };

  return (
    <form ref={form} onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div
        className={`drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}
      >
        <div className="ic">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" style={{ stroke: "var(--accent)" }} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M6 10l6-6 6 6M4 20h16" /></svg>
        </div>
        <b>{busy ? "Se încarcă…" : "Trage rapoartele aici"}</b>
        <p>sau lipește linkul public de vânzări de la iaBilet</p>
        <div className="upl">
          <select name="platform" aria-label="Platforma" defaultValue={platforms[0]?.id}>
            {platforms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input name="link" type="url" placeholder="https://" aria-label="Link public" />
          <button type="submit" className="btn ghost" disabled={busy}>Adaugă linkul</button>
        </div>
        <input ref={input} name="files" type="file" multiple hidden accept=".pdf,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.heic" onChange={(e) => send(e.target.files)} />
        <button type="button" className="btn light" disabled={busy} onClick={() => input.current?.click()}>Alege fișiere</button>
        {err ? <p className="err" role="alert">{err}</p> : null}
      </div>
    </form>
  );
}
