import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Submit } from "@/components/Submit";
import { Icon, Mark } from "@/components/icons";
import { control } from "@/components/fields";
import { sendCode, verifyCode } from "../actions";

const errors: Record<string, string> = {
  code: "That code is wrong or has expired. Check the latest email from us, or send a new code.",
  failed: "We couldn't check the code just now. Try again in a minute.",
  send: "We couldn't send a new code just now. Wait a minute, then try again.",
};

// Step 2 of 2: only the code. The email it went to was given on /login and sits in a cookie for an hour.
export default async function Code({ searchParams }: PageProps<"/login/code">) {
  const { error } = await searchParams;
  const email = (await cookies()).get("login_email")?.value;
  if (!email) redirect("/login");
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="rounded-card bg-card p-6 sm:p-8">
        <span className="grid size-12 place-items-center rounded-full bg-nova text-white"><Mark /></span>
        <h1 className="mt-6 text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em]">
          Check your email.
          <span className="block text-faint">Enter your code.</span>
        </h1>
        <p className="mt-4 text-muted">
          If <span className="break-all font-medium text-ink">{email}</span> is on one of our projects, we&rsquo;ve emailed it a
          6-digit code. <Link href="/login" className="whitespace-nowrap underline underline-offset-2">Wrong email?</Link>
        </p>
        <form action={verifyCode} className="mt-6 flex flex-col gap-3">
          <label htmlFor="code" className="sr-only">6-digit code</label>
          <input id="code" name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,12}"
            maxLength={12} enterKeyHint="go" className={`${control} text-center text-2xl font-semibold tracking-[0.35em] tabular-nums`} />
          {typeof error === "string" && errors[error] && <p role="alert" className="px-1 text-sm text-danger">{errors[error]}</p>}
          <Submit pending="Checking…" className="mt-1 !py-3.5">Log in</Submit>
        </form>
        <form action={sendCode} className="mt-3">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="resend" value="1" />
          <Submit look="quiet" pending="Sending…" className="w-full !py-3">Send a new code</Submit>
        </form>
      </div>
      <p className="mt-5 flex items-start gap-2 px-2 text-sm text-muted">
        <Icon name="shield" className="mt-0.5 size-4 shrink-0 text-ok" />
        Codes expire after an hour, and only the newest one works.
      </p>
    </main>
  );
}
