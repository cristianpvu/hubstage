import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, deleteSession, userForSession, type User } from "./auth.ts";

export const SESSION_COOKIE = "hs_session";

export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? userForSession(token) : null;
});

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function startSession(userId: number): Promise<void> {
  const { token, expires } = createSession(userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(token);
  jar.delete(SESSION_COOKIE);
}

/**
 * Echipa HubStage (camera de control juridică: surse, reguli, sincronizare). Organizatorii nu văd Surse și nu
 * declanșează sincronizări: totul rulează automat, iar ei văd doar rezultatul, cu proveniența lui.
 * HUBSTAGE_ADMINS = emailurile echipei, separate prin virgulă.
 */
export function isAdmin(user: { email: string } | null): boolean {
  if (!user) return false;
  const admins = (process.env.HUBSTAGE_ADMINS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return admins.includes(user.email.toLowerCase());
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (!isAdmin(user)) redirect("/evenimente");
  return user;
}
