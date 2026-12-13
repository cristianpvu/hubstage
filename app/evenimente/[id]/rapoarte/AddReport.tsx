"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { t } from "@/i18n";

type P = { id: string; name: string };

export function AddReport({ action, platforms }: { action: (f: FormData) => Promise<void>; platforms: P[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [platform, setPlatform] = useState(platforms[0]?.id ?? "");
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const send = (files: File[]) => {
    if (!files.length) return;
    const fd = new FormData();
    fd.set("platform", platform);
    for (const f of files) fd.append("files", f);
    setErr(null);
    start(async () => {
      try {
        await action(fd);
      } catch (e) {
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setErr(e instanceof Error ? e.message : t("Încărcarea nu a mers. Încearcă din nou.", "The upload failed. Try again."));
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

  return (
    <section
      className={`add${over ? " over" : ""}${busy ? " busy" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); send([...e.dataTransfer.files]); }}
    >
      <div className="fan" aria-hidden="true">
        {[["PDF", "#7CC8FF", "d1"], ["XLS", "#FFB86B", "d2"], ["PNG", "#5FE0B5", "d3"]].map(([ty, c, k]) => (
          <div key={k} className={`doc ${k}`}><i /><i /><i /><i /><b style={{ background: c }}>{ty}</b></div>
        ))}
      </div>
      <div className="txt">
        <h2>{busy ? t("Se încarcă…", "Uploading…") : over ? t("Eliberează ca să adaugi.", "Drop to add.") : t("Adaugă aici orice raport.", "Drop any report here.")}</h2>
        <p>{t("PDF, Excel, CSV sau o captură de ecran, de la orice platformă. Le citim, le verificăm și le adăugăm singuri în vânzări.", "PDF, Excel, CSV or a screenshot, from any platform. We read them, check them and add them to your sales.")}</p>
        <div className="ways">
          <label className="from">
            <span>{t("Platforma", "Platform")}</span>
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label={t("Platforma de pe care vine raportul", "The platform the report comes from")}>
              {platforms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <button type="button" className="main" disabled={busy} onClick={() => input.current?.click()}>{t("Alege fișiere", "Choose files")}</button>
        </div>
        {err ? <p className="err" role="alert">{err}</p> : null}
      </div>
      <input ref={input} type="file" multiple hidden accept=".pdf,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.heic" onChange={(e) => { send([...(e.target.files ?? [])]); e.target.value = ""; }} />
    </section>
  );
}
