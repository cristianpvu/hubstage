import { syncDue } from "@/server/legal/sync";

// Pentru cron (ex. o dată pe oră): POST /api/legal/sync cu header-ul Authorization: Bearer $CRON_SECRET.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "neautorizat" }, { status: 401 });
  const force = new URL(req.url).searchParams.has("all");
  return Response.json({ results: await syncDue(force) });
}
