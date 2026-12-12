import { SurseView } from "./SurseView";

export const dynamic = "force-dynamic";

export default async function Surse({ searchParams }: { searchParams: Promise<{ eroare?: string; f?: string }> }) {
  const { eroare, f } = await searchParams;
  return <SurseView eroare={eroare} f={f} />;
}
