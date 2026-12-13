"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";
import { saveMeta } from "@/server/channels";
import { t } from "@/i18n";
import { requireEvent } from "@/server/events";

// Termenii de plată ai platformelor și rezerva pentru retururi, din ecranul Bani.
const num = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim().replace(/\./g, "").replace(",", "."); return s === "" ? null : Number(s); };

async function run(id: string, f: () => void) {
  await requireUser();
  let err: string | undefined;
  try { f(); } catch (e) { err = e instanceof Error ? e.message : String(e); }
  revalidatePath(`/evenimente/${id}`, "layout");
  redirect(`/evenimente/${id}/bani${err ? `?eroare=${encodeURIComponent(err)}` : ""}#termeni`);
}

export async function payoutTermsAction(id: string, platformId: string, form: FormData) {
  await requireEvent(id);
  await run(id, () => {
    const zile = num(form.get("zile")), avans = num(form.get("avans"));
    if (zile != null && (!Number.isInteger(zile) || zile < 0 || zile > 365)) throw new Error(t("Zilele de plată: un număr întreg între 0 și 365.", "Payout days: a whole number from 0 to 365."));
    if (avans != null && (!Number.isFinite(avans) || avans < 0)) throw new Error(t("Avansul trebuie să fie o sumă pozitivă.", "The advance must be a positive amount."));
    saveMeta(id, (m) => {
      const c = (m.contracts ??= {})[platformId] ?? { procent: 0 };
      if (zile == null) delete c.plata_zile; else c.plata_zile = zile;
      if (!avans) delete c.avans; else c.avans = avans;
      m.contracts[platformId] = c;
    });
  });
}

export async function reserveAction(id: string, form: FormData) {
  await requireEvent(id);
  await run(id, () => {
    const p = num(form.get("rezerva"));
    if (p != null && (!Number.isFinite(p) || p < 0 || p > 50)) throw new Error(t("Rezerva trebuie să fie între 0 și 50%.", "The reserve must be between 0 and 50%."));
    saveMeta(id, (m) => { if (p) m.rezerva_retur = p; else delete m.rezerva_retur; });
  });
}
