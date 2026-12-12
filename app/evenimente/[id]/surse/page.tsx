import { requireAdmin } from "@/server/session";
import { SurseView } from "../../../surse/SurseView";
import { requireEvent, pill } from "@/server/events";

export const dynamic = "force-dynamic";

export default async function EventSurse({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ eroare?: string; f?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const { eroare, f } = await searchParams;
  const event = await requireEvent(id);
  return <SurseView eroare={eroare} f={f} event={pill(event)} />;
}
