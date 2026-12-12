import { readFileSync } from "node:fs";
import { currentUser } from "@/server/session";
import { docPath } from "@/server/filings/plan";

// Descărcarea unui document al unei depuneri (PDF generat sau încărcat). Doar pentru utilizatori autentificați.
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string; file: string }> }) {
  if (!(await currentUser())) return new Response("neautentificat", { status: 401 });
  const { eventId, file } = await params;
  const p = docPath(eventId, decodeURIComponent(file));
  if (!p) return new Response("nu există", { status: 404 });
  return new Response(readFileSync(p), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${file}"` } });
}
