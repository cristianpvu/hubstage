import { redirect } from "next/navigation";
import "../styles/login.css";
import { currentUser } from "@/server/session";
import { AuthPage } from "./AuthPage";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await currentUser()) redirect("/evenimente");
  const { next } = await searchParams;
  return <AuthPage mode="login" next={next} />;
}
