import { requireAdmin } from "@/server/session";

// Camera de control juridică: doar echipa HubStage (organizatorii văd rezultatele, nu mecanismul).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return children;
}
