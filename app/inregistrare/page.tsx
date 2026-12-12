import { redirect } from "next/navigation";
import "../styles/login.css";
import { currentUser } from "@/server/session";
import { AuthPage } from "../login/AuthPage";

export const dynamic = "force-dynamic";

export default async function Inregistrare() {
  if (await currentUser()) redirect("/evenimente");
  return <AuthPage mode="signup" />;
}
