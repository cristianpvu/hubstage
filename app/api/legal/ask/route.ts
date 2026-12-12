import { ask } from "@/server/legal/ask";

// POST {"question": "...", "eventId"?: "..."} → răspuns cu citate verificate (sau motivul pentru care nu există unul).
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { question?: string; eventId?: string };
  if (!body.question?.trim()) return Response.json({ error: "lipsește question" }, { status: 400 });
  return Response.json(await ask(body.question, body.eventId));
}
