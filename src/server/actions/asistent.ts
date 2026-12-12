"use server";

import { requireUser } from "@/server/session";
import { helpAnswer, type HelpAnswer } from "@/server/asistent";

export async function askHelp(q: string, eventId?: string): Promise<HelpAnswer> {
  await requireUser();
  return helpAnswer(q, eventId);
}
