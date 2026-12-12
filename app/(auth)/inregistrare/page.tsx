import { redirect } from "next/navigation";
import { currentUser } from "@/server/session";
import { AuthForm } from "../AuthForm";

export const dynamic = "force-dynamic";

export default async function Inregistrare() {
  if (await currentUser()) redirect("/evenimente");
  return <AuthForm mode="signup" />;
}
