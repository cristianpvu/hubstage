"use server";

import { cookies } from "next/headers";
import { asLang, LANG_COOKIE } from "@/i18n";

/** Schimbă limba interfeței (ținută un an, pe dispozitivul acesta). */
export async function setLang(value: string): Promise<void> {
  const l = asLang(value);
  if (!l) return;
  (await cookies()).set(LANG_COOKIE, l, { path: "/", maxAge: 365 * 86400, sameSite: "lax" });
}
