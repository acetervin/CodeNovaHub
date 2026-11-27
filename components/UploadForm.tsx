"use client";
import { useState } from "react";
import { toast } from "sonner";
import { GENERAL_LIMITS, TOO_BIG_TIP } from "@/lib/uploads";
import { upload } from "@/lib/upload-queue";
import { answerTask } from "@/app/p/[id]/actions";
import { Field, Textarea } from "./fields";
import { FileInput } from "./FileInput";

/** The Upload sheet's form. Pressing Upload closes the sheet at once; the files then upload on their own tiles.
 *  With `task`, the files are for that task, and once they're all in, the task goes back to CodeNova. */
export function UploadForm({ projectId, inputClassName, task }: { projectId: string; inputClassName: string; task?: { id: string; title: string } }) {
  const [round, setRound] = useState(0); // a fresh picker and preview after each send
  return (
    <form key={round} className="flex flex-col gap-4" onSubmit={(e) => {
      e.preventDefault(); // the browser has already refused a file that breaks the rules (FileInput)
      const form = e.currentTarget, data = new FormData(form);
      const files = data.getAll("file").filter((f): f is File => f instanceof File && !!f.name);
      if (!files.length) return;
      const note = String(data.get("note") ?? "").trim(), thumbs = data.getAll("thumb").map(String);
      const sends = files.map((f, i) => upload(projectId, f, task ? "" : note, thumbs[i] || null, task?.id ?? null));
      if (task) {
        const reply = new FormData();
        reply.set("note", note);
        toast.promise(Promise.all(sends).then(async (done) => {
          if (done.includes(false)) throw new Error("not all");
          await answerTask(projectId, task.id, true, "", reply);
        }), {
          loading: `Sending ${files.length === 1 ? files[0].name : `${files.length} files`}…`,
          success: `Sent to CodeNova for "${task.title}"`,
          error: "Some files didn't upload. Retry them, then send again.",
        });
      }
      form.closest<HTMLElement>("[popover]")?.hidePopover();
      setRound((r) => r + 1);
    }}>
      <Field label={task ? "Files" : "File"} hint={`${GENERAL_LIMITS} ${TOO_BIG_TIP}`}><FileInput kind="general" multiple className={inputClassName} /></Field>
      <Field label={task ? "Message for CodeNova (optional)" : "Note (optional)"}>
        <Textarea name="note" maxLength={task ? 2000 : 500} placeholder={task ? "Here are the three photos of the office." : "This is the logo with the white background."} />
      </Field>
      <button className="btn rounded-full bg-ink px-5 py-3 font-medium text-white">{task ? "Send to CodeNova" : "Upload"}</button>
    </form>
  );
}
