import Link from "next/link";
import { price, shortDate } from "@/lib/stages";
import { answerTask, sayPaid } from "@/app/p/[id]/actions";
import { Field, Input, Textarea } from "./fields";
import { Submit } from "./Submit";
import { CopyButton } from "./CopyButton";
import { UploadForm } from "./UploadForm";
import { Sheet } from "./ui";
import { Icon } from "./icons";

// What the client can do from a card, in one or two taps: approve, ask for changes, send files, say it's done, pay.
// Used on their Overview ("Your turn") and on the Tasks and Payments pages, so it works the same everywhere.

type Page = "" | "tasks" | "payments";
export type ClientTask = { id: string; title: string; ask: string | null; reply: string | null };
export type ClientPayment = { id: string; label: string; amount: number; due_on: string | null; claimed_at: string | null; claim_ref: string | null };
export type PayMethod = { id: string; name: string; details: string; link: string | null };

const fileInput = "py-2.5 file:mr-3 file:rounded-full file:border-0 file:bg-ink file:px-4 file:py-2 file:text-sm file:text-white";
// `dark`: the buttons sit on the one ink card at the top of Overview.
const primary = (dark?: boolean) => `btn flex-1 rounded-full px-5 py-3 text-sm font-medium sm:flex-none ${dark ? "bg-white text-ink" : "bg-ink text-white"}`;
const secondary = (dark?: boolean) => `btn flex-1 rounded-full px-5 py-3 text-sm font-medium sm:flex-none ${dark ? "bg-white/15 text-white" : "bg-paper text-ink"}`;

/** One plain line under a task, telling the client what's asked. */
export function taskHint(t: ClientTask) {
  if (t.ask === "review") return t.reply ? `Your last note: “${t.reply}”` : "Have a look, then approve it or ask for changes.";
  if (t.ask === "upload") return "Send CodeNova the files for this.";
  return "Tell CodeNova once it's done.";
}

export function TaskButtons({ projectId, task, page, dark }: { projectId: string; task: ClientTask; page: Page; dark?: boolean }) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {task.ask === "review" ? (
          <>
            <form action={answerTask.bind(null, projectId, task.id, true, page)} className="contents">
              <Submit pending="Sending…" look={dark ? "light" : "primary"} className="flex-1 sm:flex-none">Looks good</Submit>
            </form>
            <button popoverTarget={`changes-${task.id}`} className={secondary(dark)}>Ask for changes</button>
          </>
        ) : task.ask === "upload" ? (
          <button popoverTarget={`send-${task.id}`} className={primary(dark)}>Send files</button>
        ) : (
          <form action={answerTask.bind(null, projectId, task.id, true, page)} className="contents">
            <Submit pending="Sending…" look={dark ? "light" : "primary"} className="flex-1 sm:flex-none">It&rsquo;s done</Submit>
          </form>
        )}
      </div>

      {task.ask === "review" && (
        <Sheet id={`changes-${task.id}`} title={`Changes to “${task.title}”`}>
          <form action={answerTask.bind(null, projectId, task.id, false, page)} className="flex flex-col gap-4">
            <Field label="What would you like changed?" hint="Be as specific as you can. CodeNova sees this straight away.">
              <Textarea name="note" required rows={5} maxLength={2000} placeholder="Make the logo bigger, and use the blue from our flyer." />
            </Field>
            <Submit pending="Sending…">Send changes</Submit>
          </form>
        </Sheet>
      )}
      {task.ask === "upload" && (
        <Sheet id={`send-${task.id}`} title={`Send “${task.title}”`}>
          <UploadForm projectId={projectId} inputClassName={fileInput} task={{ id: task.id, title: task.title }} />
        </Sheet>
      )}
    </>
  );
}

/** "Pay" opens how to pay in the project's currency, then "I've paid" with the reference. */
export function PayButton({ projectId, pay, currency, methods, page, dark }: {
  projectId: string; pay: ClientPayment; currency: string; methods: PayMethod[]; page: Page; dark?: boolean;
}) {
  const amount = price(pay.amount, currency);
  return (
    <>
      <button popoverTarget={`pay-${pay.id}`} className={primary(dark)}>Pay {amount}</button>
      <Sheet id={`pay-${pay.id}`} title={`Pay “${pay.label}”`}>
        <div className="flex flex-col gap-5">
          <div className="flex items-end justify-between gap-3 rounded-[20px] bg-paper p-4">
            <div>
              <p className="text-3xl font-semibold tracking-[-0.02em] tabular-nums">{amount}</p>
              <p className="text-sm text-muted">{pay.due_on ? `Due ${shortDate(pay.due_on)}` : "No due date"}</p>
            </div>
            <CopyButton value={String(pay.amount)} label="the amount" />
          </div>

          {methods.length === 0 ? (
            <p className="text-muted">
              CodeNova hasn&rsquo;t added how to pay in {currency} yet. <Link href={`/p/${projectId}/messages`} className="text-ink underline underline-offset-2">Ask in Messages</Link> and you&rsquo;ll get the details.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {methods.map((m) => (
                <li key={m.id} className="rounded-[20px] border border-line p-4">
                  <h3 className="font-medium">{m.name}</h3>
                  {/* "Paybill: 123456" lines get a copy button for the part after the colon. */}
                  <dl className="mt-2 flex flex-col gap-2">
                    {m.details.split("\n").map((line) => line.trim()).filter(Boolean).map((line, i) => {
                      const at = line.indexOf(": ");
                      return at > 0 ? (
                        <div key={i} className="flex items-center gap-3">
                          <dt className="w-24 shrink-0 text-sm text-muted">{line.slice(0, at)}</dt>
                          <dd className="min-w-0 flex-1 break-all font-medium tabular-nums">{line.slice(at + 2)}</dd>
                          <CopyButton value={line.slice(at + 2)} label={line.slice(0, at)} />
                        </div>
                      ) : <p key={i} className="text-sm text-muted">{line}</p>;
                    })}
                  </dl>
                  {m.link && (
                    <a href={m.link} target="_blank" rel="noopener noreferrer"
                      className="btn mt-3 flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-medium text-white">
                      <Icon name="link" className="size-4" />Pay with {m.name}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form action={sayPaid.bind(null, projectId, pay.id, page)} className="flex flex-col gap-3 border-t border-line pt-5">
            <Field label={currency === "KES" ? "M-Pesa code or bank reference" : "Transaction reference"} hint="Once you've paid. CodeNova checks it and marks the payment paid.">
              <Input name="ref" maxLength={120} autoCapitalize="characters" autoComplete="off" placeholder={currency === "KES" ? "SKF3XY12AB" : "PayPal or bank transfer ID"} />
            </Field>
            <Submit pending="Sending…">I&rsquo;ve paid</Submit>
          </form>
        </div>
      </Sheet>
    </>
  );
}
