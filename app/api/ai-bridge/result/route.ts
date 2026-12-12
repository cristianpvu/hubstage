import { z } from "zod";
import { bridgeAuthorized } from "@/server/bridge-auth";
import { completeJob } from "@/server/ai-bridge";

// POST /api/ai-bridge/result — worker-ul trimite rezultatul unui job.
const Body = z.union([
  z.object({ id: z.number().int(), ok: z.literal(true), data: z.unknown(), model: z.string().optional(), usage: z.unknown().optional() }),
  z.object({ id: z.number().int(), ok: z.literal(false), error: z.string() }),
]);

export async function POST(req: Request) {
  if (!bridgeAuthorized(req)) return Response.json({ error: "neautorizat" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "corp invalid" }, { status: 400 });
  const { id, ...rest } = parsed.data;
  completeJob(id, rest as Parameters<typeof completeJob>[1]);
  return Response.json({ ok: true });
}
