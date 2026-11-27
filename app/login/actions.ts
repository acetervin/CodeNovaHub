"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabase, supabaseAdmin } from "@/lib/supabase";

// The email the code went to, kept for an hour so /login/code knows who is logging in. A cookie, not the address
// bar, so emails stay out of browser history and server logs.
const SENT_TO = "login_email";
const remember = async (email: string) =>
  (await cookies()).set(SENT_TO, email, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 3600, path: "/login" });
const formEmail = (form: FormData) => {
  const e = String(form.get("email") ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null;
};

/** Emails a 6-digit code, but only to Kevin or a known client contact. Everyone moves on to the code page. */
export async function sendCode(form: FormData) {
  const email = formEmail(form);
  if (!email) redirect("/login?error=email");

  // Any failure (no secret key on the server, Supabase down, the mailer refusing) shows "couldn't send".
  // A failed lookup must not read as "not a client", or the page would say a code is coming when none is.
  let failed = false;
  try {
    const admin = supabaseAdmin();
    const [known, contact] = await Promise.all([
      admin.from("admins").select("email").eq("email", email).maybeSingle(),
      admin.from("contacts").select("id").eq("email", email).maybeSingle(),
    ]);
    if (known.error || contact.error) throw new Error(`lookup: ${(known.error ?? contact.error)!.message}`);
    if (known.data || contact.data) {
      // The email templates carry {{ .Token }}, so Supabase sends a code rather than a link.
      const { error } = await admin.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) throw new Error(`send: ${error.message}`);
      const { error: count } = await admin.rpc("login_code_sent", { e: email });
      if (count) throw new Error(`count: ${count.message}`);
    }
  } catch (e) {
    console.error("login code not sent", e);
    failed = true;
  }
  // Outside the try: redirect() works by throwing. "Send a new code" fails back onto the code page.
  if (failed) redirect(form.get("resend") ? "/login/code?error=send" : "/login?error=send");
  await remember(email);
  redirect("/login/code");
}

/** The code is already in their inbox (the welcome email): straight to the code page, nothing sent. */
export async function haveCode(form: FormData) {
  const email = formEmail(form);
  if (!email) redirect("/login?error=email");
  await remember(email);
  redirect("/login/code");
}

/** Checks the code. Wrong, expired, out of guesses and unknown email all get the same answer. */
export async function verifyCode(form: FormData) {
  const email = (await cookies()).get(SENT_TO)?.value;
  if (!email) redirect("/login");
  const code = String(form.get("code") ?? "").replace(/\D/g, ""); // a pasted "123 456" still works
  if (code.length < 6 || code.length > 10) redirect("/login/code?error=code");

  let outcome: "in" | "code" | "failed" = "failed";
  try {
    // At most 5 guesses per code, 10 an hour and 20 a day per email (login_guess_caps migration); past that we don't even ask Supabase.
    const { data: allowed, error } = await supabaseAdmin().rpc("login_code_guess", { e: email });
    if (error) throw new Error(`count: ${error.message}`);
    if (!allowed) outcome = "code";
    else {
      const { error: bad } = await (await supabase()).auth.verifyOtp({ email, token: code, type: "email" });
      if (bad && (bad.status ?? 0) >= 500) throw new Error(`verify: ${bad.message}`);
      outcome = bad ? "code" : "in";
    }
  } catch (e) {
    console.error("login code not checked", e);
  }
  if (outcome !== "in") redirect(`/login/code?error=${outcome}`);
  (await cookies()).delete({ name: SENT_TO, path: "/login" });
  redirect("/");
}

export async function signOut() {
  await (await supabase()).auth.signOut();
  redirect("/login");
}
