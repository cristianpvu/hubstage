import { hit } from "@/server/marketing";
import { t } from "@/i18n";

// Link de tracking HubStage (public): numără clicul (ora și site-ul de proveniență, nimic despre persoană) și trimite
// la pagina de bilete, oricare ar fi platforma, cu UTM-urile campaniei adăugate.
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const to = /^[a-z0-9]{3,16}$/i.test(code) ? hit(code, req.headers.get("referer")) : null;
  if (!to) return new Response(t("Linkul nu există.", "This link doesn't exist."), { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer-when-downgrade" } });
}
