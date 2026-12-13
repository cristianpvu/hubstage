import { readFileSync } from "node:fs";
import { currentUser } from "@/server/session";
import { ownEvent } from "@/server/events";
import { docPath } from "@/server/filings/plan";
import { t } from "@/i18n";

// Descărcarea unui document al unei depuneri (PDF generat sau încărcat). Doar pentru utilizatori autentificați.
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string; file: string }> }) {
  if (!(await currentUser())) return new Response(t("neautentificat", "not signed in"), { status: 401 });
  const { eventId, file } = await params;
  if (!(await ownEvent(eventId))) return new Response(t("Documentul nu există.", "The document doesn't exist."), { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const p = docPath(eventId, decodeURIComponent(file));
  if (!p) return new Response(t("Documentul nu există.", "The document doesn't exist."), { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const eml = file.endsWith(".eml");
  return new Response(readFileSync(p), { headers: { "Content-Type": eml ? "message/rfc822" : "application/pdf", "Content-Disposition": `${eml ? "attachment" : "inline"}; filename="${file}"` } });
}
