import { bridgeAuthorized } from "@/server/bridge-auth";
import { claimJob, markWorkerSeen } from "@/server/ai-bridge";

// GET /api/ai-bridge/next?worker=nume — long-poll: întoarce un job imediat ce apare unul (sau 204 după ~25 s).
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!bridgeAuthorized(req)) return Response.json({ error: "neautorizat" }, { status: 401 });
  const worker = new URL(req.url).searchParams.get("worker") || "worker";
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline && !req.signal.aborted) {
    markWorkerSeen(worker);
    const job = claimJob(worker);
    if (job) return Response.json(job);
    await new Promise((r) => setTimeout(r, 500));
  }
  return new Response(null, { status: 204 });
}
