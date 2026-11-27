import { rows, session } from "@/lib/supabase";
import { shortDate } from "@/lib/stages";
import { Textarea } from "@/components/fields";
import { Submit } from "@/components/Submit";
import { ScrollToEnd } from "@/components/ScrollToEnd";
import { Empty, TopBar } from "@/components/ui";
import * as act from "../actions";

export const dynamic = "force-dynamic";

const time = (at: string) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });

// One thread per project between the client and CodeNova. The database stamps who sent what; nobody edits or deletes.
export default async function Messages({ params }: PageProps<"/p/[id]/messages">) {
  const { id } = await params;
  const { db, isAdmin } = await session();
  // shortcut: the latest 200; add "Load earlier" once a project's thread outgrows that
  const list = rows(await db.from("messages").select("id, at, author, from_client, body").eq("project_id", id)
    .order("id", { ascending: false }).limit(200)).reverse();

  return (
    // Fills the screen so the message box sits at the bottom, like any chat; the negative margin lines it up with its sticky spot.
    <div className="-mb-10 flex min-h-[calc(100dvh-108px)] flex-col gap-5 lg:-mb-6 lg:min-h-[calc(100dvh-48px)]">
      <TopBar title="Messages" back={`/p/${id}`} />

      {list.length === 0 ? (
        <Empty icon="message">{isAdmin ? "No messages yet. Write the first one below." : "Ask CodeNova anything about your project. The reply shows up here."}</Empty>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {list.map((m, i) => {
            const mine = m.from_client !== isAdmin; // the client's own, or Kevin's own
            const day = shortDate(m.at), newDay = i === 0 || shortDate(list[i - 1].at) !== day;
            const newAuthor = newDay || list[i - 1].author !== m.author;
            return (
              <li key={m.id} className="flex flex-col">
                {newDay && <p className="my-3 text-center text-xs text-faint">{day}</p>}
                {newAuthor && !mine && <p className="mb-1 mt-2 px-3 text-xs text-muted">{m.author}</p>}
                <div className={`flex max-w-[85%] flex-col rounded-[20px] px-4 py-2.5 sm:max-w-[70%] ${mine ? "self-end rounded-br-md bg-ink text-white" : "self-start rounded-bl-md bg-card"}`}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <time dateTime={m.at} className={`self-end text-[11px] tabular-nums ${mine ? "text-white/60" : "text-faint"}`}>{time(m.at)}</time>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <ScrollToEnd last={list.at(-1)?.id} />

      {/* Stays above the phone tab bar while the thread scrolls. */}
      <form action={act.sendMessage.bind(null, id)}
        className="sticky bottom-[calc(88px+env(safe-area-inset-bottom,0px))] mt-auto flex items-end gap-2 rounded-[26px] bg-card p-2 shadow-[0_8px_30px_rgba(0,0,0,0.08)] lg:bottom-6">
        <Textarea name="body" required maxLength={2000} rows={2} enterKeyHint="send" aria-label="Message"
          placeholder={isAdmin ? "Write to the client" : "Write to CodeNova"} className="min-h-12 flex-1 resize-none" />
        <Submit pending="Sending…" className="shrink-0">Send</Submit>
      </form>
    </div>
  );
}
