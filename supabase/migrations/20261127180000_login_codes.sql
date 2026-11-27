-- Login by 6-digit email code. Supabase limits code guesses per IP address, but every guess reaches Supabase from
-- the hub's Cloudflare Worker, so those limits barely apply. The hub keeps its own count instead: 5 guesses per
-- code it sent, within the hour, then the person has to ask for a new code. Only the server (secret key) calls these.

create table private.login_codes (
  email text primary key,
  sent_at timestamptz not null default now(),
  guesses smallint not null default 0
);
alter table private.login_codes enable row level security; -- private isn't exposed by the API; this is belt and braces

-- A new code went out: fresh count.
create function public.login_code_sent(e text) returns void
language sql security definer set search_path = '' as $$
  insert into private.login_codes (email) values (lower(btrim(e)))
  on conflict (email) do update set sent_at = now(), guesses = 0;
$$;

-- Spends one guess. False when no code went out through the hub, 5 guesses are used, or the code is over an hour
-- old; the hub then answers "wrong or expired" without asking Supabase at all.
create function public.login_code_guess(e text) returns boolean
language sql security definer set search_path = '' as $$
  with spent as (
    update private.login_codes set guesses = guesses + 1
    where email = lower(btrim(e)) and guesses < 5 and sent_at > now() - interval '1 hour'
    returning 1
  )
  select exists (select 1 from spent);
$$;

revoke all on function public.login_code_sent(text), public.login_code_guess(text) from public, anon, authenticated;
grant execute on function public.login_code_sent(text), public.login_code_guess(text) to service_role;
