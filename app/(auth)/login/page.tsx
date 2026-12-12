import { redirect } from "next/navigation";
import { currentUser } from "@/server/session";
import { AuthForm } from "../AuthForm";
import { demoMode } from "@/server/demo-mode";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await currentUser()) redirect("/evenimente");
  const { next } = await searchParams;
  return <AuthForm mode="login" next={next} demo={demoMode()} />;
}
