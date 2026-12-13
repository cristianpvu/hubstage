import { currentUser } from "@/server/session";
import { ownEvent } from "@/server/events";
import { listing, listingCsv, variants } from "@/server/publicare";
import { t } from "@/i18n";

// Pachetul de listare: JSON (pentru integrări) sau CSV (se deschide în Excel), cu textele pe lungimi.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response(t("neautentificat", "not signed in"), { status: 401 });
  const { id } = await params;
  const e = await ownEvent(id);
  if (!e) return new Response(t("Evenimentul nu există", "Event not found"), { status: 404 });
  const l = listing(e);
  if (new URL(req.url).searchParams.get("f") === "csv") {
    return new Response(`﻿${listingCsv(l)}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="listare-${id}.csv"` } });
  }
  return new Response(JSON.stringify({ ...l, variante: variants(l) }, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="listare-${id}.json"` } });
}
