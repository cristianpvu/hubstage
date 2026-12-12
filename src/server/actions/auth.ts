"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { authenticate, createUser } from "@/server/auth";
import { endSession, startSession } from "@/server/session";

export type FormState = { error?: string; values?: { name?: string; email?: string } };

const safeNext = (next: FormDataEntryValue | null) => {
  const n = typeof next === "string" ? next : "";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/login") && !n.startsWith("/inregistrare") ? n : "/evenimente";
};

const LoginInput = z.object({
  email: z.string().trim().min(1, "Scrie adresa de email."),
  password: z.string().min(1, "Scrie parola."),
});

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const parsed = LoginInput.safeParse({ email: form.get("email"), password: form.get("password") });
  const email = String(form.get("email") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0].message, values: { email } };
  const user = await authenticate(parsed.data.email, parsed.data.password);
  if (!user) return { error: "Emailul sau parola nu sunt corecte.", values: { email } };
  await startSession(user.id);
  redirect(safeNext(form.get("next")));
}

const SignupInput = z.object({
  name: z.string().trim().min(2, "Scrie-ți numele.").max(80, "Numele e prea lung."),
  email: z.string().trim().pipe(z.email("Adresa de email nu pare corectă.")),
  password: z.string().min(8, "Parola trebuie să aibă cel puțin 8 caractere.").max(200, "Parola e prea lungă."),
});

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const values = { name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
  const parsed = SignupInput.safeParse({ name: form.get("name"), email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0].message, values };
  const user = await createUser(parsed.data);
  if (!user) return { error: "Există deja un cont cu acest email.", values };
  await startSession(user.id);
  redirect("/evenimente");
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}
