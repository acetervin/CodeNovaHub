"use server";
import { revalidatePath } from "next/cache";
import { adminDb } from "@/lib/supabase";
import { redirectWithFlash } from "@/lib/flash";
import { CURRENCIES } from "@/lib/stages";
import { FormError, oneOf, required, text, uuid } from "@/lib/form";

/** Add or change one way to pay. Kevin only: adminDb() sends anyone else home. */
export async function savePayMethod(id: string | null, form: FormData) {
  const db = await adminDb();
  let problem: string | null = null;
  try {
    const link = text(form, "link", "Payment link", 500);
    if (link && !/^https:\/\/[^\s]+$/i.test(link)) throw new FormError("The payment link must start with https://");
    const row = {
      currency: oneOf(form, "currency", "Currency", CURRENCIES) ?? "KES",
      name: required(form, "name", "Name", 80),
      details: text(form, "details", "Details", 1000) ?? "",
      link,
    };
    const { error } = id ? await db.from("pay_methods").update(row).eq("id", uuid(id)) : await db.from("pay_methods").insert(row);
    if (error) throw new Error(error.message);
  } catch (e) {
    if (!(e instanceof FormError)) console.error(e);
    problem = e instanceof FormError ? e.message : "That didn't save. Try again; if it keeps failing, check Supabase and the server log.";
  }
  revalidatePath("/", "layout");
  if (problem) await redirectWithFlash("/pay", problem);
}

export async function deletePayMethod(id: string) {
  const db = await adminDb();
  const { error } = await db.from("pay_methods").delete().eq("id", uuid(id));
  if (error) console.error(error);
  revalidatePath("/", "layout");
  if (error) await redirectWithFlash("/pay", "That didn't delete. Try again.");
}
