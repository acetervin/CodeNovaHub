-- Clients act from the hub instead of WhatsApp: approve work or ask for changes, send files for a task, message
-- CodeNova, and say they've paid. Projects can be billed in KES, USD or EUR, and CodeNova lists how to pay in each.

-- Money is in the project's currency, not always shillings. Renames keep the data and the column grants.
alter table projects add column currency text not null default 'KES' check (currency in ('KES', 'USD', 'EUR'));
alter table projects rename column value_kes to value;
alter table payments rename column amount_kes to amount;

-- How to pay, per currency. Kevin writes them; every client with a project can read them.
create table pay_methods (
  id uuid primary key default gen_random_uuid(),
  currency text not null check (currency in ('KES', 'USD', 'EUR')),
  name text not null check (length(name) between 1 and 80),
  details text not null default '' check (length(details) <= 1000),
  link text check (link ~ '^https://' and length(link) <= 500),
  position int not null default 0,
  created_at timestamptz not null default now()
);
alter table pay_methods enable row level security;
create policy admin_all on pay_methods for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy client_read on pay_methods for select to authenticated
  using (exists (select 1 from private.my_client_ids()));

-- "I've paid": the client's word and reference, until Kevin finds the money and marks it paid.
alter table payments
  add column claimed_at timestamptz,
  add column claim_ref text check (length(claim_ref) <= 120);

-- What a task needs from the client, and their answer.
alter table milestones
  add column ask text check (ask in ('review', 'upload')),
  add column reply text check (length(reply) <= 2000),
  add column replied_at timestamptz;

-- Files sent for a task. The composite key keeps a file and its task in the same project.
alter table milestones add constraint milestones_project_task unique (project_id, id);
alter table assets add column milestone_id uuid,
  add constraint assets_task foreign key (project_id, milestone_id)
    references milestones (project_id, id) on delete set null (milestone_id);
create index assets_milestone_id on assets (milestone_id);

-- Messages between the client and CodeNova. Nobody can edit or delete one, Kevin included.
create table messages (
  id bigint generated always as identity primary key,
  project_id uuid not null references projects on delete cascade,
  at timestamptz not null default now(),
  author text not null default '',
  from_client boolean not null default true,
  body text not null check (length(btrim(body)) between 1 and 2000)
);
create index messages_project_at on messages (project_id, at desc);
alter table messages enable row level security;
create policy read on messages for select to authenticated using (private.can_see_project(project_id));
create policy send on messages for insert to authenticated with check (private.can_see_project(project_id));

-- The database says who wrote a message and when; the sender can't.
create function private.stamp_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.at := now();
  new.author := private.actor();
  new.from_client := auth.jwt() ->> 'sub' is not null and not private.is_admin();
  return new;
end $$;
create trigger stamp before insert on messages for each row execute function private.stamp_message();

-- The client answers a task that's waiting on them. ok = approve (review) or "that's everything" (anything else);
-- not ok = ask for changes, which needs a note. Approving finishes the task; anything else hands it to CodeNova.
create function public.answer_task(task uuid, ok boolean, note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.milestones;
begin
  select * into t from public.milestones where id = task for update;
  if t.id is null or not private.can_see_project(t.project_id) then
    raise exception 'That task isn''t part of your project.';
  end if;
  if t.done_on is not null or t.waiting_on <> 'client' then
    raise exception 'That task is already with CodeNova.';
  end if;
  note := nullif(btrim(note), '');
  if not ok and note is null then raise exception 'Say what you''d like changed.'; end if;
  update public.milestones set
    done_on = case when ok and t.ask = 'review' then (now() at time zone 'Africa/Nairobi')::date end,
    waiting_on = 'codenova', reply = note, replied_at = now()
  where id = task;
end $$;

-- The client says they've paid. Kevin still marks it paid once the money is in.
create function public.say_paid(payment uuid, ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.payments set claimed_at = now(), claim_ref = nullif(btrim(ref), '')
  where id = payment and paid_on is null and private.can_see_project(project_id);
  if not found then raise exception 'That payment is already marked paid, or it isn''t part of your project.'; end if;
end $$;

revoke execute on function public.answer_task(uuid, boolean, text), public.say_paid(uuid, text) from public, anon;
grant execute on function public.answer_task(uuid, boolean, text), public.say_paid(uuid, text) to authenticated;

-- "USD 1,200", "KES 20,000".
create function private.money(n integer, pid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select currency from public.projects where id = pid), 'KES') || ' ' || to_char(n, 'FM999,999,999,999')
$$;

create or replace function private.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  stage text;
  task text;
begin
  case tg_table_name
  when 'projects' then
    if tg_op = 'INSERT' then
      perform private.log(new.id, 'Opened the project', 'project');
    else
      if new.status is distinct from old.status then
        stage := case new.status
          when 'enquiry' then 'Enquiry' when 'quoted' then 'Quoted' when 'signed' then 'Signed'
          when 'building' then 'Building' when 'review' then 'In review' when 'live' then 'Live'
          when 'care' then 'Care plan' else 'Closed' end;
        perform private.log(new.id, 'Moved the project to ' || stage, 'project');
      end if;
      if new.next_step is distinct from old.next_step and new.next_step is not null then
        perform private.log(new.id, 'Next step: ' || new.next_step, 'project');
      end if;
    end if;

  when 'milestones' then
    if tg_op = 'INSERT' then
      perform private.log(new.project_id, 'Added the task "' || new.title || '"'
        || coalesce(', due ' || private.day(new.due_on), ''), 'task');
    elsif tg_op = 'DELETE' then
      perform private.log(old.project_id, 'Removed the task "' || old.title || '"', 'task');
    elsif new.replied_at is distinct from old.replied_at and new.replied_at is not null then
      perform private.log(new.project_id, case
          when new.ask = 'review' and new.done_on is not null then 'Approved "' || new.title || '"'
          when new.ask = 'review' then 'Asked for changes to "' || new.title || '"'
          when new.ask = 'upload' then 'Sent "' || new.title || '"'
          else 'Said "' || new.title || '" is done' end
        || coalesce(': ' || new.reply, ''), 'task');
    elsif new.done_on is not null and old.done_on is null then
      perform private.log(new.project_id, 'Finished "' || new.title || '"', 'task');
    elsif new.done_on is null and old.done_on is not null then
      perform private.log(new.project_id, 'Reopened "' || new.title || '"', 'task');
    elsif new.due_on is distinct from old.due_on then
      perform private.log(new.project_id, 'Moved "' || new.title || '" to '
        || coalesce(private.day(new.due_on), 'no due date'), 'task');
    end if;

  when 'payments' then
    if tg_op = 'INSERT' then
      perform private.log(new.project_id, 'Added the payment "' || new.label || '", ' || private.money(new.amount, new.project_id)
        || coalesce(', due ' || private.day(new.due_on), ''), 'payment');
    elsif tg_op = 'DELETE' then
      perform private.log(old.project_id, 'Removed the payment "' || old.label || '", ' || private.money(old.amount, old.project_id), 'payment');
    elsif new.paid_on is not null and old.paid_on is null then
      perform private.log(new.project_id, 'Received ' || private.money(new.amount, new.project_id) || ' for "' || new.label || '"'
        || coalesce(', ref ' || new.method, ''), 'payment');
    elsif new.paid_on is null and old.paid_on is not null then
      perform private.log(new.project_id, 'Marked "' || new.label || '" as not paid', 'payment');
    elsif new.claimed_at is not null and old.claimed_at is null then
      perform private.log(new.project_id, 'Paid ' || private.money(new.amount, new.project_id) || ' for "' || new.label || '"'
        || coalesce(', ref ' || new.claim_ref, '') || '. Waiting for CodeNova to confirm it', 'payment');
    elsif new.claimed_at is null and old.claimed_at is not null then
      perform private.log(new.project_id, 'Hasn''t received the payment for "' || new.label || '" yet', 'payment');
    elsif new.amount <> old.amount then
      perform private.log(new.project_id, 'Changed "' || new.label || '" from ' || private.money(old.amount, new.project_id)
        || ' to ' || private.money(new.amount, new.project_id), 'payment');
    end if;

  when 'documents' then
    if tg_op = 'INSERT' then
      perform private.log(new.project_id, 'Added ' || private.doc_word(new.kind) || ' "' || new.title || '"'
        || coalesce(', signed ' || private.day(new.signed_on), ''),
        case when new.kind = 'invoice' then 'invoice' else 'agreement' end);
    elsif tg_op = 'DELETE' then
      perform private.log(old.project_id, 'Removed ' || private.doc_word(old.kind) || ' "' || old.title || '"',
        case when old.kind = 'invoice' then 'invoice' else 'agreement' end);
    end if;

  when 'assets' then
    if tg_op = 'INSERT' then
      select title into task from public.milestones where id = new.milestone_id;
      perform private.log(new.project_id, 'Uploaded "' || new.name || '"' || coalesce(' for "' || task || '"', ''), 'file');
    elsif tg_op = 'DELETE' then
      perform private.log(old.project_id, 'Removed the upload "' || old.name || '"', 'file');
    end if;
  end case;
  return null;
end $$;

drop function private.kes(integer);
revoke execute on function private.money(integer, uuid), private.stamp_message() from public, anon, authenticated;
