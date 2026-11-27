"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminDb, session, supabase, supabaseAdmin } from "@/lib/supabase";
import { redirectWithFlash } from "@/lib/flash";
import { CURRENCIES, DOC_KIND_IDS, PLAN_IDS, STAGE_IDS } from "@/lib/stages";
import { FormError, date, email, whole, nairobiToday, oneOf, phone, required, text, url, uuid } from "@/lib/form";
import { fileProblem, thumbOk } from "@/lib/uploads";

type Db = Awaited<ReturnType<typeof adminDb>>;

type Page = "" | "tasks" | "files" | "payments" | "settings" | "messages";

/** What went wrong when it wasn't something they typed. Clients get a step they can take; the Supabase hint is Kevin's. */
async function failed() {
  return (await session()).isAdmin
    ? "That didn't save. Try again; if it keeps failing, check Supabase and the server log."
    : "That didn't save. Try again in a moment; if it keeps failing, message CodeNova on WhatsApp.";
}

/** Runs one change. Success re-renders in place; a problem comes back to the page the form is on (lib/flash.ts). */
const PAGES: Page[] = ["", "tasks", "files", "payments", "settings", "messages"];

async function run(projectId: unknown, page: Page, db: Db, fn: (db: Db, id: string) => Promise<unknown>) {
  const id = uuid(projectId);
  if (!PAGES.includes(page)) page = ""; // a bound argument, so it can be anything by the time it gets here
  let problem: string | null = null;
  try {
    await fn(db, id);
  } catch (e) {
    if (e instanceof FormError) problem = e.message;
    else {
      console.error(e);
      problem = await failed();
    }
  }
  revalidatePath(`/p/${id}`, "layout");
  if (problem) await redirectWithFlash(`/p/${id}${page && `/${page}`}`, problem);
}

/** A change only Kevin may make. */
const change = async (projectId: unknown, page: Page, fn: (db: Db, id: string) => Promise<unknown>) =>
  run(projectId, page, await adminDb(), fn);

const ok = <T,>({ error, data }: { error: { message: string; code?: string } | null; data?: T }) => {
  if (error?.code === "P0001") throw new FormError(error.message); // our own database functions, written for people
  if (error) throw new Error(error.message);
  return data as T;
};

export async function setStage(projectId: string, form: FormData) {
  await change(projectId, "settings", async (db, id) => {
    const status = oneOf(form, "status", "Stage", STAGE_IDS);
    if (!status) throw new FormError("Pick a stage.");
    ok(await db.from("projects").update({ status }).eq("id", id));
  });
}

export async function saveDetails(projectId: string, form: FormData) {
  await change(projectId, "settings", async (db, id) => {
    const review = text(form, "review_days", "Review window", 2);
    ok(await db.from("projects").update({
      name: required(form, "name", "Project name"),
      plan: oneOf(form, "plan", "Payment plan", PLAN_IDS),
      value: whole(form, "value", "Project value"),
      currency: oneOf(form, "currency", "Currency", CURRENCIES) ?? "KES",
      review_days: review ? (Number(review) === 5 || Number(review) === 10 ? Number(review) : null) : null,
      started_on: date(form, "started_on", "Start date"),
      live_url: url(form, "live_url", "Live link"),
      repo: text(form, "repo", "Repo", 200),
      worker: text(form, "worker", "Worker", 100),
      folder: text(form, "folder", "Folder", 200),
      next_step: text(form, "next_step", "Next step", 500),
      brief: text(form, "brief", "Brief", 5000),
    }).eq("id", id));
  });
}

export async function saveNote(projectId: string, form: FormData) {
  await change(projectId, "settings", async (db, id) => {
    const note = text(form, "note", "Note", 5000);
    if (note) ok(await db.from("project_notes").upsert({ project_id: id, note }));
    else ok(await db.from("project_notes").delete().eq("project_id", id));
  });
}

export async function addMilestone(projectId: string, form: FormData) {
  await change(projectId, "tasks", async (db, id) => {
    ok(await db.from("milestones").insert({
      project_id: id,
      title: required(form, "title", "Milestone", 200),
      due_on: date(form, "due_on", "Due date"),
      waiting_on: oneOf(form, "waiting_on", "Waiting on", ["codenova", "client"] as const) ?? "codenova",
      ask: oneOf(form, "ask", "What you need from them", ["review", "upload"] as const),
    }));
  });
}

export async function toggleMilestone(projectId: string, milestoneId: string, done: boolean) {
  await change(projectId, "tasks", async (db, id) => {
    ok(await db.from("milestones").update({ done_on: done ? nairobiToday() : null }).eq("id", uuid(milestoneId)).eq("project_id", id));
  });
}

export async function deleteMilestone(projectId: string, milestoneId: string) {
  await change(projectId, "tasks", async (db, id) => {
    ok(await db.from("milestones").delete().eq("id", uuid(milestoneId)).eq("project_id", id));
  });
}

export async function addPayment(projectId: string, form: FormData) {
  await change(projectId, "payments", async (db, id) => {
    const amount = whole(form, "amount", "Amount");
    if (!amount) throw new FormError("Amount is required.");
    ok(await db.from("payments").insert({
      project_id: id,
      label: required(form, "label", "What it's for", 120),
      amount: amount,
      due_on: date(form, "due_on", "Due date"),
    }));
  });
}

export async function markPaid(projectId: string, paymentId: string, form: FormData) {
  await change(projectId, "payments", async (db, id) => {
    ok(await db.from("payments").update({
      paid_on: date(form, "paid_on", "Paid on") ?? nairobiToday(),
      method: text(form, "method", "Payment reference", 120),
    }).eq("id", uuid(paymentId)).eq("project_id", id));
  });
}

export async function markUnpaid(projectId: string, paymentId: string) {
  await change(projectId, "payments", async (db, id) => {
    ok(await db.from("payments").update({ paid_on: null, method: null, claimed_at: null, claim_ref: null }).eq("id", uuid(paymentId)).eq("project_id", id));
  });
}

/** Kevin couldn't find the money the client says they sent: the payment is due again. */
export async function notReceived(projectId: string, paymentId: string) {
  await change(projectId, "payments", async (db, id) => {
    ok(await db.from("payments").update({ claimed_at: null, claim_ref: null }).eq("id", uuid(paymentId)).eq("project_id", id));
  });
}

/** Kevin hands a task back to the client, e.g. a design to review again after their changes. */
export async function handBack(projectId: string, milestoneId: string) {
  await change(projectId, "tasks", async (db, id) => {
    ok(await db.from("milestones").update({ waiting_on: "client" }).eq("id", uuid(milestoneId)).eq("project_id", id));
  });
}

// The client's own steps. They run as the signed-in person; the database functions check it's their project.

/** "Looks good", "Ask for changes" (needs a note) or "Done" on a task waiting on the client. */
export async function answerTask(projectId: string, milestoneId: string, ok_: boolean, page: Page, form: FormData) {
  await run(projectId, page, await supabase(), async (db) => {
    const note = text(form, "note", "Note", 2000);
    if (!ok_ && !note) throw new FormError("Say what you'd like changed.");
    ok(await db.rpc("answer_task", { task: uuid(milestoneId), ok: ok_ === true, note }));
  });
}

/** "I've paid", with the M-Pesa code or transaction reference. */
export async function sayPaid(projectId: string, paymentId: string, page: Page, form: FormData) {
  await run(projectId, page, await supabase(), async (db) => {
    ok(await db.rpc("say_paid", { payment: uuid(paymentId), ref: text(form, "ref", "Reference", 120) }));
  });
}

export async function sendMessage(projectId: string, form: FormData) {
  await run(projectId, "messages", await supabase(), async (db, id) => {
    ok(await db.from("messages").insert({ project_id: id, body: required(form, "body", "Message", 2000) }));
  });
}

export async function deletePayment(projectId: string, paymentId: string) {
  await change(projectId, "payments", async (db, id) => {
    ok(await db.from("payments").delete().eq("id", uuid(paymentId)).eq("project_id", id));
  });
}

export async function uploadDocument(projectId: string, form: FormData) {
  await change(projectId, "files", async (db, id) => {
    const file = form.get("file");
    if (!(file instanceof File)) throw new FormError("Choose a PDF to upload.");
    const problem = fileProblem(file, "pdf");
    if (problem) throw new FormError(problem);
    if (file.type !== "application/pdf") throw new FormError(`"${file.name}" isn't a real PDF. Export it as a PDF again and retry.`);
    const kind = oneOf(form, "kind", "Type", DOC_KIND_IDS);
    if (!kind) throw new FormError("Pick what kind of document it is.");
    const title = text(form, "title", "Title", 200) ?? file.name.replace(/\.pdf$/i, "");

    const path = `${id}/documents/${crypto.randomUUID()}.pdf`;
    ok(await db.storage.from("hub").upload(path, file, { contentType: "application/pdf" }));
    const { error } = await db.from("documents").insert({
      project_id: id, kind, title, path,
      ref: text(form, "ref", "Reference", 60),
      signed_on: date(form, "signed_on", "Signed on"),
    });
    if (error) {
      await db.storage.from("hub").remove([path]); // don't leave a file nothing points to
      throw new Error(error.message);
    }
  });
}

export async function deleteDocument(projectId: string, documentId: string) {
  await change(projectId, "files", async (db, id) => {
    const doc = ok<{ path: string } | null>(await db.from("documents").select("path").eq("id", uuid(documentId)).eq("project_id", id).maybeSingle());
    if (!doc) return;
    ok(await db.from("documents").delete().eq("id", uuid(documentId)));
    ok(await db.storage.from("hub").remove([doc.path]));
  });
}

export async function deleteAsset(projectId: string, assetId: string) {
  await change(projectId, "files", async (db, id) => {
    const asset = ok<{ path: string } | null>(await db.from("assets").select("path").eq("id", uuid(assetId)).eq("project_id", id).maybeSingle());
    if (!asset) return;
    ok(await db.from("assets").delete().eq("id", uuid(assetId)));
    ok(await db.storage.from("hub").remove([asset.path]));
  });
}

export async function addContact(projectId: string, clientId: string, form: FormData) {
  await change(projectId, "settings", async (db) => {
    const e = email(form, "email"), p = phone(form, "phone");
    if (!e && !p) throw new FormError("Add an email or a phone number, so they have a way to log in.");
    const { error } = await db.from("contacts").insert({ client_id: uuid(clientId), name: required(form, "name", "Name", 120), email: e, phone: p });
    if (error?.code === "23505") throw new FormError("Someone already logs in with that email or phone.");
    ok({ error });
    if (!e) return;
    // Their first login code goes out straight away (Supabase's Confirm signup email, our welcome template), with a
    // button to the hub, so they don't have to find it first.
    const admin = supabaseAdmin();
    const { error: mail } = await admin.auth.signInWithOtp({ email: e, options: { shouldCreateUser: true } });
    const { error: count } = mail ? { error: null } : await admin.rpc("login_code_sent", { e });
    if (mail || count) {
      console.error("access email failed", (mail ?? count)!.message);
      throw new FormError(`${e} has access, but the email didn't send (${(mail ?? count)!.message}). They can ask for a code on the login page.`);
    }
  });
}

export async function deleteContact(projectId: string, contactId: string) {
  await change(projectId, "settings", async (db) => {
    ok(await db.from("contacts").delete().eq("id", uuid(contactId)));
  });
}

/** A client (or Kevin) adds a file. Runs as the signed-in person, so storage and table rules decide. */
// Uploads to General files go straight from the browser to storage (lib/upload-queue.ts), so they can show
// progress and skip the 25 MB trip through this server. These are the two server steps around that.

/** Step 1: checks the file and hands back a one-time link (two hours) to send it to this project's assets/. */
export async function startUpload(projectId: string, file: { name: string; size: number }): Promise<{ path: string; url: string } | { error: string }> {
  try {
    const id = uuid(projectId);
    const db = await supabase();
    if (!(await db.auth.getClaims()).data) return { error: "You've been logged out. Log in again, then retry." };
    const name = String(file?.name ?? ""), size = Number(file?.size);
    const problem = fileProblem({ name, size }, "general");
    if (problem) return { error: problem };
    const safe = name.replace(/[^\w.-]+/g, "_").slice(-100);
    const path = `${id}/assets/${crypto.randomUUID()}-${safe}`;
    // Storage checks the upload rules here: only this project's people, only under assets/.
    const signed = ok(await db.storage.from("hub").createSignedUploadUrl(path))!;
    return { path, url: signed.signedUrl };
  } catch (e) {
    console.error(e);
    return { error: await failed() };
  }
}

/** Step 2: once the file is in storage, records it, taking the size from storage rather than the browser.
 *  shortcut: a file that's sent but never recorded stays in storage unseen; sweep assets/ objects without a row
 *  if that ever adds up. */
export async function finishUpload(projectId: string, input: { path: string; name: string; note: string; thumb: string | null; task?: string | null }): Promise<{ error?: string }> {
  try {
    const id = uuid(projectId);
    const db = await supabase();
    if (!(await db.auth.getClaims()).data) return { error: "You've been logged out. Log in again, then retry." };
    const path = String(input?.path ?? ""), name = String(input?.name ?? "").slice(0, 200);
    if (!path.startsWith(`${id}/assets/`) || path.includes("..")) throw new FormError("That upload isn't for this project.");
    const stored = ok(await db.storage.from("hub").info(path))!;
    const problem = fileProblem({ name, size: stored.size ?? 0 }, "general");
    if (problem) throw new FormError(problem);
    const note = String(input?.note ?? "").trim().slice(0, 500) || null;
    ok(await db.from("assets").insert({
      project_id: id, path, name, size_bytes: stored.size, note, thumb: thumbOk(input?.thumb) ? input.thumb : null,
      milestone_id: input?.task ? uuid(input.task) : null, // the database checks the task is in this project
    }));
    revalidatePath(`/p/${id}`, "layout");
    return {};
  } catch (e) {
    if (e instanceof FormError) return { error: e.message };
    console.error(e);
    return { error: await failed() };
  }
}
