import { cookies } from "next/headers";
import { LinkError } from "@/components/LinkError";
import { Submit } from "@/components/Submit";
import { Icon, Mark } from "@/components/icons";
import { control } from "@/components/fields";
import { haveCode, sendCode } from "./actions";

const errors: Record<string, string> = {
  email: "That doesn't look like an email address.",
  send: "We couldn't send a code just now. Try again in a minute.",
  link: "That link has expired or was already used. Ask for a code instead.", // older emails still carry links
};

// Step 1 of 2: the email. Sending a code opens /login/code, a page with only the code on it.
export default async function Login({ searchParams }: PageProps<"/login">) {
  const { error } = await searchParams;
  const lastEmail = (await cookies()).get("login_email")?.value;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="rounded-card bg-card p-6 sm:p-8">
        <span className="grid size-12 place-items-center rounded-full bg-nova text-white"><Mark /></span>
        <h1 className="mt-6 text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em]">
          Hey there.
          <span className="block text-faint">Follow your <span className="text-nova">project.</span></span>
        </h1>
        <LinkError />
        <form action={sendCode} className="mt-6 flex flex-col gap-3">
          <label htmlFor="email" className="px-1 text-sm text-muted">Your email</label>
          <input id="email" name="email" type="email" required autoComplete="email" autoCapitalize="none" enterKeyHint="send"
            defaultValue={lastEmail} className={control} />
          {typeof error === "string" && errors[error] && <p role="alert" className="px-1 text-sm text-danger">{errors[error]}</p>}
          <Submit pending="Sending…" className="mt-1 !py-3.5">Email me a code</Submit>
          {/* For the welcome email, which already carries a code: asking for another would replace it. */}
          <button formAction={haveCode} className="btn self-center px-2 py-1 text-sm text-muted underline underline-offset-2">
            I already have a code
          </button>
        </form>
      </div>
      <p className="mt-5 flex items-start gap-2 px-2 text-sm text-muted">
        <Icon name="shield" className="mt-0.5 size-4 shrink-0 text-ok" />
        No passwords. Each code works once, and you only see your own projects.
      </p>
    </main>
  );
}
