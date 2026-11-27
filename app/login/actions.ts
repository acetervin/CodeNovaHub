"use server";
import { redirect } from "next/navigation";
import { supabase, supabaseAdmin } from "@/lib/supabase";

/** Sends a login link, but only to Kevin or a known client contact. Everyone sees the same reply. */
export async function sendLink(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) redirect("/login?error=email");

  // Any failure (no secret key on the server, Supabase down, the mailer refusing) shows "couldn't send" on the form.
  // A failed lookup must not read as "not a client", or the page would say a link is coming when none is.
  let failed = false;
  try {
    const admin = supabaseAdmin();
    const [known, contact] = await Promise.all([
      admin.from("admins").select("email").eq("email", email).maybeSingle(),
      admin.from("contacts").select("id").eq("email", email).maybeSingle(),
    ]);
    if (known.error || contact.error) throw new Error(`lookup: ${(known.error ?? contact.error)!.message}`);
    if (known.data || contact.data) {
      const { error } = await (await supabase()).auth.signInWithOtp({
        email,
        options: { shouldCreateUser: true, emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/confirm` },
      });
      if (error) throw new Error(`send: ${error.message}`);
    }
  } catch (e) {
    console.error("login link failed", e);
    failed = true;
  }
  redirect(failed ? "/login?error=send" : "/login?sent=1"); // outside the try: redirect() works by throwing
}

export async function signOut() {
  await (await supabase()).auth.signOut();
  redirect("/login");
}
