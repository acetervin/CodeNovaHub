// Run: npm run test:db
// Runs the hub migration + seed on in-process Postgres with Supabase stubs, then checks who can see what.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";

import { fileURLToPath } from "node:url";
const hub = fileURLToPath(new URL("..", import.meta.url));
const db = new PGlite();

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create schema auth; grant usage on schema auth to authenticated;
  create table auth.users (id uuid primary key);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create schema storage; grant usage on schema storage to authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`);
for (const f of readdirSync(`${hub}migrations`).sort()) await db.exec(readFileSync(`${hub}migrations/${f}`, "utf8"));
await db.exec(readFileSync(`${hub}seed.sql`, "utf8"));

const kevin = "00000000-0000-0000-0000-000000000001";
const tetezi = "00000000-0000-0000-0000-000000000002";
const stranger = "00000000-0000-0000-0000-000000000003";
const phoneUser = "00000000-0000-0000-0000-000000000004";
await db.exec(`
  insert into auth.users values ('${kevin}'), ('${tetezi}'), ('${stranger}'), ('${phoneUser}');
  insert into contacts (client_id, name, email) select id, 'Tetezi owner', 'owner@tetezi.test' from clients where name = 'Tetezi Properties';
  insert into contacts (client_id, name, phone) select id, 'FPA lead', '254712345678' from clients where name = 'Family Peace Association Kenya';
`);
const ids = Object.fromEntries((await db.query("select name, id from projects")).rows.map((r) => [r.name, r.id]));
const teteziProject = ids["Tetezi Properties website"], fpaProject = ids["FPA website 2.0"];

async function as(claims, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claims', '${JSON.stringify(claims)}', false);`);
  try { return (await db.query(sql)).rows; } finally { await db.exec("reset role;"); }
}
const rejects = async (claims, sql) => assert.rejects(() => as(claims, sql));
const K = { sub: kevin, email: "kamaukevin871@gmail.com" };
const T = { sub: tetezi, email: "Owner@Tetezi.test" }; // case differs on purpose
const S = { sub: stranger, email: "someone@else.test" };
const P = { sub: phoneUser, phone: "254712345678" };

// Kevin sees all 11 projects and the internal note.
assert.equal((await as(K, "select id from projects")).length, 11);
assert.match((await as(K, `select note from project_notes where project_id = '${teteziProject}'`))[0].note, /Phase 2/);
assert.equal((await as(K, "select email from admins")).length, 1);

// A client sees only their own project, via email (any case) or phone.
assert.deepEqual((await as(T, "select name from projects")).map((r) => r.name), ["Tetezi Properties website"]);
assert.deepEqual((await as(P, "select name from projects")).map((r) => r.name), ["FPA website 2.0"]);
assert.equal((await as(S, "select id from projects")).length, 0);
assert.equal((await as(T, "select id from clients")).length, 1);

// Clients never see Kevin's notes, other contacts, or the admin list.
assert.equal((await as(T, "select note from project_notes")).length, 0);
await rejects(T, `insert into project_notes values ('${teteziProject}', 'x')`);
assert.deepEqual((await as(T, "select name from contacts")).map((r) => r.name), ["Tetezi owner"]); // only themselves
assert.equal((await as(T, "select email from admins")).length, 0);

// Clients can't change projects or record payments.
await rejects(T, `insert into projects (client_id, name) select client_id, 'x' from projects limit 1`);
assert.equal((await as(T, `update projects set name = 'hacked' returning id`)).length, 0);
await rejects(T, `insert into payments (project_id, label, amount) values ('${teteziProject}', 'x', 1)`);

// Uploads: own project only, under assets/, recorded as themselves.
await as(T, `insert into assets (project_id, path, name, size_bytes, thumb) values ('${teteziProject}', '${teteziProject}/assets/logo.png', 'logo.png', 100, 'data:image/webp;base64,UklGRg==')`);
// Thumbnails: only small WebP/JPEG data URLs, never SVG (it can carry script) or anything huge.
await rejects(T, `insert into assets (project_id, path, name, size_bytes, thumb) values ('${teteziProject}', '${teteziProject}/assets/s.svg', 's.svg', 100, 'data:image/svg+xml;base64,PHN2Zz4=')`);
await rejects(T, `insert into assets (project_id, path, name, size_bytes, thumb) values ('${teteziProject}', '${teteziProject}/assets/b.jpg', 'b.jpg', 100, 'data:image/jpeg;base64,' || repeat('A', 100000))`);
await rejects(T, `insert into assets (project_id, path, name, size_bytes) values ('${fpaProject}', '${fpaProject}/assets/x.png', 'x', 100)`);
await rejects(T, `insert into assets (project_id, path, name, size_bytes) values ('${teteziProject}', '${teteziProject}/documents/fake.pdf', 'x', 100)`);
await rejects(T, `insert into assets (project_id, path, name, size_bytes, uploaded_by) values ('${teteziProject}', '${teteziProject}/assets/y.png', 'y', 100, '${kevin}')`);
await rejects(T, `insert into assets (project_id, path, name, size_bytes) values ('${teteziProject}', '${teteziProject}/assets/big.mov', 'big', 26214401)`);

// Storage: same rules on the files themselves.
await as(T, `insert into storage.objects (bucket_id, name) values ('hub', '${teteziProject}/assets/logo.png')`);
await rejects(T, `insert into storage.objects (bucket_id, name) values ('hub', '${teteziProject}/documents/fake.pdf')`);
await rejects(T, `insert into storage.objects (bucket_id, name) values ('hub', '${fpaProject}/assets/x.png')`);
await as(K, `insert into storage.objects (bucket_id, name) values ('hub', '${fpaProject}/documents/agreement.pdf')`);
assert.equal((await as(T, "select name from storage.objects")).length, 1);
assert.equal((await as(P, "select name from storage.objects")).length, 1);
assert.equal((await as(S, "select name from storage.objects")).length, 0);
assert.equal((await as(K, "select name from storage.objects")).length, 2);

// History: the database writes it, each side reads only its own, and nobody can rewrite it.
await as(K, `insert into milestones (project_id, title, due_on) values ('${teteziProject}', 'Homepage', '2026-11-20')`);
await as(K, `update milestones set done_on = '2026-11-18' where title = 'Homepage'`);
await as(K, `insert into documents (project_id, kind, title, path) values ('${teteziProject}', 'invoice', 'INV-0042', '${teteziProject}/documents/i.pdf')`);
await as(K, `insert into documents (project_id, kind, title, path, signed_on) values ('${teteziProject}', 'agreement', 'Website agreement', '${teteziProject}/documents/a.pdf', '2026-11-03')`);
const history = await as(T, `select actor, summary, kind from activity where project_id = '${teteziProject}' order by id`);
assert.deepEqual(history.slice(-5).map((r) => [r.actor, r.summary, r.kind]), [
  ["Tetezi owner", 'Uploaded "logo.png"', "file"],
  ["CodeNova", 'Added the task "Homepage", due 20 Nov 2026', "task"],
  ["CodeNova", 'Finished "Homepage"', "task"],
  ["CodeNova", 'Added the invoice "INV-0042"', "invoice"],
  ["CodeNova", 'Added the agreement "Website agreement", signed 3 Nov 2026', "agreement"],
]);
assert.ok((await as(T, "select project_id from activity")).every((r) => r.project_id === teteziProject));
assert.equal((await as(S, "select id from activity")).length, 0);
await rejects(T, `insert into activity (project_id, actor, summary) values ('${teteziProject}', 'CodeNova', 'Paid in full')`);
await rejects(K, `update activity set summary = 'x'`);
await rejects(K, `delete from activity`);
await rejects(T, `select private.log('${teteziProject}', 'x', 'payment')`);
// Client actions. Tetezi bills in dollars; the history says so.
await as(K, `update projects set currency = 'USD' where id = '${teteziProject}'`);
await as(K, `insert into payments (project_id, label, amount, due_on) values ('${teteziProject}', 'Deposit', 1200, '2026-12-01')`);
const deposit = (await as(K, `select id from payments where label = 'Deposit'`))[0].id;
const last = async () => (await as(T, `select actor, summary from activity where project_id = '${teteziProject}' order by id desc limit 1`))[0];
assert.equal((await last()).summary, 'Added the payment "Deposit", USD 1,200, due 1 Dec 2026');

// Payment details: Kevin writes them, clients read them, strangers and logged-out visitors don't.
await as(K, `insert into pay_methods (currency, name, details) values ('USD', 'PayPal', 'Send to the CodeNova PayPal')`);
assert.equal((await as(T, "select name from pay_methods")).length, 1);
assert.equal((await as(S, "select name from pay_methods")).length, 0);
await rejects(T, `insert into pay_methods (currency, name) values ('KES', 'Fake till')`);
assert.equal((await as(T, `update pay_methods set details = 'pay me instead' returning id`)).length, 0);

// "I've paid": only on your own unpaid payment; the client can't mark it paid themselves.
await rejects(P, `select say_paid('${deposit}', 'X')`);
await rejects(S, `select say_paid('${deposit}', 'X')`);
await as(T, `select say_paid('${deposit}', ' PP-123 ')`);
assert.deepEqual(await last(), { actor: "Tetezi owner", summary: 'Paid USD 1,200 for "Deposit", ref PP-123. Waiting for CodeNova to confirm it' });
assert.equal((await as(T, `update payments set paid_on = '2026-11-27' returning id`)).length, 0);
await as(K, `update payments set claimed_at = null, claim_ref = null where id = '${deposit}'`);
assert.equal((await last()).summary, `Hasn't received the payment for "Deposit" yet`);
await as(K, `update payments set paid_on = '2026-11-27', method = 'PP-123' where id = '${deposit}'`);
await rejects(T, `select say_paid('${deposit}', 'again')`);

// Tasks: approve, or ask for changes with a note; only while it's the client's turn, only in their project.
await as(K, `insert into milestones (project_id, title, waiting_on, ask) values ('${teteziProject}', 'Homepage design', 'client', 'review'), ('${teteziProject}', 'Logo files', 'client', 'upload'), ('${teteziProject}', 'Footer', 'codenova', null)`);
await as(K, `insert into milestones (project_id, title, waiting_on, ask) values ('${fpaProject}', 'FPA logo', 'client', 'upload')`);
const task = async (t) => (await as(K, `select * from milestones where title = '${t}'`))[0];
const [design, logo, footer, fpaLogo] = await Promise.all(["Homepage design", "Logo files", "Footer", "FPA logo"].map(task));
await rejects(T, `select answer_task('${design.id}', false, '  ')`); // changes need a note
await rejects(P, `select answer_task('${design.id}', true)`);
await rejects(T, `select answer_task('${footer.id}', true)`); // not their turn
await as(T, `select answer_task('${design.id}', false, 'Bigger logo please')`);
assert.equal((await task("Homepage design")).waiting_on, "codenova");
assert.equal((await last()).summary, 'Asked for changes to "Homepage design": Bigger logo please');
await rejects(T, `select answer_task('${design.id}', true)`); // back with CodeNova now
await as(K, `update milestones set waiting_on = 'client' where id = '${design.id}'`);
await as(T, `select answer_task('${design.id}', true)`);
assert.ok((await task("Homepage design")).done_on);
assert.equal((await last()).summary, 'Approved "Homepage design"');
// Files for a task: logged against it, and never against another project's task.
await as(T, `insert into assets (project_id, path, name, size_bytes, milestone_id) values ('${teteziProject}', '${teteziProject}/assets/logo.svg', 'logo.svg', 100, '${logo.id}')`);
assert.equal((await last()).summary, 'Uploaded "logo.svg" for "Logo files"');
await rejects(T, `insert into assets (project_id, path, name, size_bytes, milestone_id) values ('${teteziProject}', '${teteziProject}/assets/x.png', 'x.png', 100, '${fpaLogo.id}')`);
await as(T, `select answer_task('${logo.id}', true, 'That is all of them')`);
assert.equal((await last()).summary, 'Sent "Logo files": That is all of them');
assert.equal((await task("Logo files")).done_on, null); // Kevin checks the files, then finishes it
// Clients still can't change tasks directly.
assert.equal((await as(T, `update milestones set done_on = '2026-11-27' returning id`)).length, 0);

// Messages: the database stamps who sent it; each side reads only its own project's; nobody edits or deletes.
await as(T, `insert into messages (project_id, body, author, from_client) values ('${teteziProject}', 'Is the logo okay?', 'CodeNova', false)`);
await as(K, `insert into messages (project_id, body) values ('${teteziProject}', 'Yes, it works.')`);
assert.deepEqual((await as(T, "select author, from_client, body from messages order by id")).map((m) => [m.author, m.from_client, m.body]), [
  ["Tetezi owner", true, "Is the logo okay?"],
  ["CodeNova", false, "Yes, it works."],
]);
assert.equal((await as(P, "select id from messages")).length, 0);
await rejects(P, `insert into messages (project_id, body) values ('${teteziProject}', 'hi')`);
await rejects(T, `insert into messages (project_id, body) values ('${teteziProject}', '   ')`);
assert.equal((await as(K, `update messages set body = 'x' returning id`)).length, 0);
assert.equal((await as(K, `delete from messages returning id`)).length, 0);

// Logged-out visitors can't call the client actions.
for (const fn of [`say_paid('${deposit}')`, `answer_task('${logo.id}', true)`]) {
  await db.exec("set role anon;");
  await assert.rejects(() => db.query(`select ${fn}`), `anon could call ${fn}`);
  await db.exec("reset role;");
}

// Deleting a whole project still works; its history goes with it.
await db.exec(`delete from projects where id = '${fpaProject}'`);
assert.equal((await db.query(`select id from activity where project_id = '${fpaProject}'`)).rows.length, 0);

// Logged-out visitors can't call any helper.
for (const fn of ["private.is_admin()", "private.my_client_ids()", `private.can_see_project('${teteziProject}')`]) {
  await db.exec("set role anon;");
  await assert.rejects(() => db.query(`select ${fn}`), `anon could call ${fn}`);
  await db.exec("reset role;");
}

// Login codes: 5 guesses per code, and per email 10 an hour and 20 a day however many codes it asks for.
const guess = async (e) => (await db.query(`select public.login_code_guess('${e}') as ok`)).rows[0].ok;
const sendCode = (e) => db.query(`select public.login_code_sent('${e}')`);
const guesses = async (n, why) => { for (let i = 1; i <= n; i++) assert.equal(await guess("owner@tetezi.test"), true, `${why}: guess ${i}`); };
const ago = (what) => db.exec(`update private.login_guesses set at = at - interval '${what}'`);
assert.equal(await guess("owner@tetezi.test"), false, "no code sent through the hub, so no guesses");
await sendCode("Owner@Tetezi.test ");
await guesses(5, "first code");
assert.equal(await guess("OWNER@tetezi.test"), false, "a 6th guess on one code is refused");
await sendCode("owner@tetezi.test");
await guesses(5, "second code");
await sendCode("owner@tetezi.test");
assert.equal(await guess("owner@tetezi.test"), false, "an 11th guess within the hour is refused, even with a new code");
await ago("2 hours");
for (let round = 1; round <= 2; round++) { await sendCode("owner@tetezi.test"); await guesses(5, `later code ${round}`); }
await ago("2 hours");
await sendCode("owner@tetezi.test");
assert.equal(await guess("owner@tetezi.test"), false, "a 21st guess within the day is refused, even in a fresh hour");
await ago("1 day");
await sendCode("owner@tetezi.test");
assert.equal(await guess("owner@tetezi.test"), true, "the caps lift after a day");
await db.exec("update private.login_codes set sent_at = now() - interval '61 minutes'");
assert.equal(await guess("owner@tetezi.test"), false, "an hour-old code gets no more guesses");
assert.equal((await db.query("select count(*)::int as n from private.login_guesses where at < now() - interval '1 day'")).rows[0].n, 0, "day-old guesses are cleared");
await rejects(T, "select public.login_code_sent('owner@tetezi.test')");
await rejects(T, "select public.login_code_guess('owner@tetezi.test')");
for (const fn of ["public.login_code_sent('x@y.z')", "public.login_code_guess('x@y.z')"]) {
  await db.exec("set role anon;");
  await assert.rejects(() => db.query(`select ${fn}`), `anon could call ${fn}`);
  await db.exec("reset role;");
}
await db.exec("set role authenticated;");
await assert.rejects(() => db.query("select * from private.login_codes"), "a signed-in user could read login codes");
await assert.rejects(() => db.query("select * from private.login_guesses"), "a signed-in user could read login guesses");
await db.exec("reset role;");

console.log("all RLS checks passed");
