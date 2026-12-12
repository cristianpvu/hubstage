import { runCycle } from "@/server/legal/cycle";

// Alternativă la timerul systemd: POST /api/legal/sync cu Authorization: Bearer $CRON_SECRET rulează ciclul juridic.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "neautorizat" }, { status: 401 });
  return Response.json(await runCycle({ forceSync: new URL(req.url).searchParams.has("all") }));
}
