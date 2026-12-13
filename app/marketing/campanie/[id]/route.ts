import { currentUser } from "@/server/session";
import { campaignRecipients } from "@/server/marketing";
import { today } from "@/server/legal/rules";
import { t } from "@/i18n";

// Destinatarii unei campanii, în CSV: doar cei cu consimțământ, gata de importat în programul de newsletter.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response(t("Neautorizat", "Unauthorized"), { status: 401 });
  const { id } = await params;
  const rows = campaignRecipients(user.id, Number(id), today());
  const cell = (v: unknown) => { const s = v == null ? "" : String(v); return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [["email", "first_name", "last_name", "city"], ...rows.map((p) => [p.email, p.first_name, p.last_name, p.city])].map((r) => r.map(cell).join(",")).join("\n");
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${t("destinatari", "recipients")}-${id}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
