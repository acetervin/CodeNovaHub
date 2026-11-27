import Link from "next/link";
import { getProject, rows, session } from "@/lib/supabase";
import { nairobiToday } from "@/lib/form";
import { STAGES, price, shortDate, stageLabel } from "@/lib/stages";
import { daysBetween } from "@/lib/progress";
import { PayButton, TaskButtons, taskHint, type ClientPayment, type ClientTask } from "@/components/ClientSteps";
import { Avatar, Card, DayLog, Empty, LogRow, SectionHead, ago } from "@/components/ui";
import { Icon, Mark } from "@/components/icons";

// The client's Overview, built for a phone: what they need to do first, each a tap or two, then where the project is.
export async function ClientHome({ id }: { id: string }) {
  const [{ db, name, login }, p] = await Promise.all([session(), getProject(id)]);
  const [tasksQ, paysQ, methodsQ, logQ, msgQ] = await Promise.all([
    db.from("milestones").select("id, title, ask, reply, due_on").eq("project_id", id).eq("waiting_on", "client").is("done_on", null)
      .order("due_on", { nullsFirst: false }),
    db.from("payments").select("id, label, amount, due_on, claimed_at, claim_ref").eq("project_id", id).is("paid_on", null)
      .order("due_on", { nullsFirst: false }),
    db.from("pay_methods").select("id, name, details, link").eq("currency", p.currency).order("position").order("created_at"),
    db.from("activity").select("id, at, actor, summary, kind").eq("project_id", id).order("at", { ascending: false }).order("id", { ascending: false }).limit(300), // shortcut: All updates shows the latest 300; page it once a project outgrows that
    db.from("messages").select("at, author, from_client, body").eq("project_id", id).order("id", { ascending: false }).limit(1),
  ]);
  const tasks = rows(tasksQ) as (ClientTask & { due_on: string | null })[], pays = rows(paysQ) as ClientPayment[];
  const methods = rows(methodsQ), log = rows(logQ), lastMsg = rows(msgQ)[0];

  const today = nairobiToday();
  const late = (due: string | null) => !!due && due < today;
  // Their turn: every open task of theirs, and payments due within two weeks or late that they haven't paid yet.
  const steps = [
    ...tasks.map((t) => ({ kind: "task" as const, key: t.id, due: t.due_on, t })),
    ...pays.filter((x) => !x.claimed_at && x.due_on && daysBetween(today, x.due_on) <= 14).map((x) => ({ kind: "pay" as const, key: x.id, due: x.due_on, x })),
  ].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const claimed = pays.filter((x) => x.claimed_at);
  const stage = STAGES.findIndex(([s]) => s === p.status);
  const first = (name ?? "").split(" ")[0] || "there";
  const base = `/p/${id}`;
  const moreLog = log.length > 5;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between lg:hidden">
        <span className="grid size-12 place-items-center rounded-full bg-nova text-white"><Mark /></span>
        <Avatar name={name ?? login} className="size-12 text-base" />
      </div>

      <h1 className="text-[clamp(1.85rem,4.2vw,2.6rem)] font-semibold leading-[1.12] tracking-[-0.025em]">
        Hi {first}
        <span className="block text-faint">{steps.length ? `${steps.length === 1 ? "One thing needs" : `${steps.length} things need`} you on ${p.name}.` : `Here's where ${p.name} is.`}</span>
      </h1>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-3">
          <SectionHead title="Your turn" />
          {steps.length === 0 && <Empty icon="check">Nothing needs you right now. CodeNova is working on the next step.</Empty>}
          {/* The first one is the screen's one dark card: the thing to do now. */}
          {steps.map((s, i) => {
            const dark = i === 0;
            const due = s.due ? `${late(s.due) ? "Was due" : "Due"} ${shortDate(s.due)}` : null;
            return (
              <article key={s.key} className={`rounded-[24px] p-4 ${dark ? "bg-ink text-white" : "bg-card"}`}>
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-full ${dark ? "bg-white/10" : "bg-nova-soft text-nova"}`}>
                    <Icon name={s.kind === "pay" ? "wallet" : s.t.ask === "review" ? "approve" : s.t.ask === "upload" ? "upload" : "tasks"} className="size-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-medium leading-snug">{s.kind === "pay" ? s.x.label : s.t.title}</h2>
                    <p className={`text-sm ${dark ? "text-white/75" : "text-muted"}`}>
                      {s.kind === "pay" ? price(s.x.amount, p.currency) : taskHint(s.t)}
                    </p>
                    {due && <p className={`text-sm ${late(s.due) ? (dark ? "font-medium text-white" : "text-danger") : dark ? "text-white/75" : "text-faint"}`}>{due}</p>}
                  </div>
                </div>
                <div className="mt-4">
                  {s.kind === "pay"
                    ? <div className="flex"><PayButton projectId={id} pay={s.x} currency={p.currency} methods={methods} page="" dark={dark} /></div>
                    : <TaskButtons projectId={id} task={s.t} page="" dark={dark} />}
                </div>
              </article>
            );
          })}
          {claimed.map((x) => (
            <p key={x.id} className="flex items-start gap-2 px-1 text-sm text-muted">
              <Icon name="check" className="mt-0.5 size-4 shrink-0 text-ok" />
              <span>You paid {price(x.amount, p.currency)} for {x.label}{x.claim_ref ? ` (ref ${x.claim_ref})` : ""}. CodeNova will confirm it.</span>
            </p>
          ))}

          {lastMsg && !lastMsg.from_client && (
            <Link href={`${base}/messages`} className="btn mt-2 flex items-start gap-3 rounded-[24px] bg-card p-4">
              <Avatar name="CodeNova" />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">Message from CodeNova</span>
                  <time dateTime={lastMsg.at} className="shrink-0 text-xs text-faint">{ago(lastMsg.at)}</time>
                </p>
                <p className="line-clamp-2 text-sm text-muted">{lastMsg.body}</p>
                <span className="mt-2 inline-block text-sm font-medium underline underline-offset-2">Reply</span>
              </div>
            </Link>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-medium">Stage</h2>
              <span className="text-sm"><span className="font-medium">{stageLabel[p.status]}</span> <span className="text-faint">step {stage + 1} of {STAGES.length}</span></span>
            </div>
            <ol aria-label={`Stage ${stage + 1} of ${STAGES.length}: ${stageLabel[p.status]}`} className="mt-3 flex gap-1">
              {STAGES.map(([s], i) => (
                <li key={s} className={`h-1.5 flex-1 rounded-full ${i < stage ? "bg-ink" : i === stage ? "bg-nova" : "bg-black/[0.08]"}`} />
              ))}
            </ol>
            {p.next_step && (
              <div className="mt-4 border-t border-line pt-4">
                <p className="text-sm text-muted">Next step</p>
                <p className="mt-0.5 leading-snug">{p.next_step}</p>
              </div>
            )}
          </Card>

          <section id={moreLog ? undefined : "updates"} className="flex scroll-mt-6 flex-col gap-3">
            <SectionHead title="Latest updates" href={moreLog ? "#updates" : undefined} more={`View all ${log.length}`} />
            {log.length === 0 ? <Empty icon="history">Every change to your project shows up here.</Empty> : (
              <Card className="p-2"><ul>{log.slice(0, 5).map((a) => <LogRow key={a.id} a={a} when={ago(a.at)} />)}</ul></Card>
            )}
          </section>
        </div>
      </div>

      {moreLog && (
        <section id="updates" className="flex scroll-mt-6 flex-col gap-3">
          <SectionHead title="All updates"><span className="text-sm text-muted">{log.length} changes</span></SectionHead>
          <p className="flex items-start gap-2 px-1 text-sm text-muted">
            <Icon name="shield" className="mt-0.5 size-4 shrink-0 text-ok" />
            <span>The hub writes these by itself whenever a task, payment, stage or file changes. Nobody can edit or delete them.</span>
          </p>
          <DayLog log={log} />
        </section>
      )}
    </div>
  );
}
