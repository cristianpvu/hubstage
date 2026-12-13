"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { draftFromEmail } from "@/server/intake-draft";

// Un email redirecționat (în demo: lipit aici) devine o ciornă de eveniment, cu sursa păstrată.
export async function inboxAction(form: FormData) {
  const user = await requireUser();
  let q = "";
  try {
    const id = await draftFromEmail(user.id, String(form.get("text") ?? ""));
    q = `?creat=${encodeURIComponent(id)}`;
  } catch (e) {
    q = `?eroare=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath("/evenimente");
  redirect(`/evenimente/nou/inbox${q}`);
}
