"use client";

import { useState } from "react";
import { t } from "@/i18n";

/** Mailul nu pleacă din aplicație: îl deschidem în clientul de email al organizatorului sau îl copiem. */
export function MailActions({ to, subject, body }: { to?: string; subject: string; body: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mf">
      <a className="p" href={`mailto:${to ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>{t("Deschide în email", "Open in email")}</a>
      <a
        className="g"
        href="#"
        onClick={async (e) => {
          e.preventDefault();
          await navigator.clipboard.writeText(`${to ? `${t("Către", "To")}: ${to}\n` : ""}${t("Subiect", "Subject")}: ${subject}\n\n${body}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }}
      >
        {copied ? t("Copiat", "Copied") : t("Copiază textul", "Copy text")}
      </a>
    </div>
  );
}
