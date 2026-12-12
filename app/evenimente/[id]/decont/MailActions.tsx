"use client";

import { useState } from "react";

/** Mailul nu pleacă din aplicație: îl deschidem în clientul de email al organizatorului sau îl copiem. */
export function MailActions({ subject, body }: { subject: string; body: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mf">
      <a className="p" href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>Deschide în email</a>
      <a
        className="g"
        href="#"
        onClick={async (e) => {
          e.preventDefault();
          await navigator.clipboard.writeText(`${subject}\n\n${body}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }}
      >
        {copied ? "Copiat" : "Copiază textul"}
      </a>
    </div>
  );
}
