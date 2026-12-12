import { currentUser } from "@/server/session";
import { getEvent } from "@/server/events";
import { csvTemplate } from "@/server/channels";

// Șablonul CSV de vânzări pentru orice canal (inclusiv vânzarea proprie). Se încarcă apoi la Rapoarte și se citește fără AI.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("neautentificat", { status: 401 });
  const { id } = await params;
  const e = getEvent(id);
  if (!e) return new Response("nu există", { status: 404 });
  return new Response(`﻿${csvTemplate(e)}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="vanzari-${id}.csv"` } });
}
