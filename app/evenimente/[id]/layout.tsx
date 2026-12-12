import { notFound } from "next/navigation";
import { getEvent } from "@/server/events";

// Culoarea evenimentului (din design: „Culoarea pe eveniment”) se aplică pe :root, deci recolorează toată pagina.
export default async function EventLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = getEvent(id);
  if (!event) notFound();
  const accent = /^#[0-9a-f]{6}$/i.test(event.accent) ? event.accent : "#7B5CFF";
  return (
    <>
      <style>{`:root{--accent:${accent}}`}</style>
      {children}
    </>
  );
}
