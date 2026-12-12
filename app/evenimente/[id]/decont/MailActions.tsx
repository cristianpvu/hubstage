"use client";

import { useState } from "react";

/** Mailul nu pleacă din aplicație: îl deschidem în clientul de email al organizatorului sau îl copiem. */
export function MailActions({ to, subject, body }: { to?: string; subject: string; body: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mf">
      <a className="p" href={`mailto:${to ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>Deschide în email</a>
      <a
        className="g"
        href="#"
        onClick={async (e) => {
          e.preventDefault();
          await navigator.clipboard.writeText(`${to ? `Către: ${to}\n` : ""}Subiect: ${subject}\n\n${body}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }}
      >
        {copied ? "Copiat" : "Copiază textul"}
      </a>
    </div>
  );
}
