import { currentUser } from "@/server/session";
import { ownEvent } from "@/server/events";
import { csvTemplate } from "@/server/channels";
import { t } from "@/i18n";

// Șablonul CSV de vânzări pentru orice canal (inclusiv vânzarea proprie). Se încarcă apoi la Rapoarte și se citește fără AI.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response(t("neautentificat", "not signed in"), { status: 401 });
  const { id } = await params;
  const e = await ownEvent(id);
  if (!e) return new Response(t("nu există", "not found"), { status: 404 });
  return new Response(`﻿${csvTemplate(e)}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${t("sablon-vanzari", "sales-template")}-${id}.csv"` } });
}
