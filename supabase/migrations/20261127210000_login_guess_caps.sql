-- Guess caps per email, across every code it asks for. Before this, each new code reset the count, so someone could
-- keep asking for codes and get 5 fresh guesses each time. Now: 5 per code, 10 an hour and 20 a day per email.

create table private.login_guesses (
  email text not null,
  at timestamptz not null default now()
);
create index login_guesses_email_at on private.login_guesses (email, at);
alter table private.login_guesses enable row level security; -- private isn't exposed by the API; belt and braces

-- A new code went out. Guesses are no longer reset here; they're counted in login_guesses.
create or replace function public.login_code_sent(e text) returns void
language sql security definer set search_path = '' as $$
  insert into private.login_codes (email) values (lower(btrim(e)))
  on conflict (email) do update set sent_at = now();
$$;

-- Spends one guess. False when no code went out through the hub in the last hour, or a cap is reached.
create or replace function public.login_code_guess(e text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  em text := lower(btrim(e));
  sent timestamptz;
begin
  -- One guess at a time per email, so two requests at once can't both slip under a cap.
  perform pg_advisory_xact_lock(hashtextextended('login_guess:' || em, 0));
  select sent_at into sent from private.login_codes where email = em;
  if sent is null or sent <= now() - interval '1 hour' then
    return false;
  end if;
  if (select count(*) from private.login_guesses where email = em and at >= sent) >= 5
     or (select count(*) from private.login_guesses where email = em and at > now() - interval '1 hour') >= 10
     or (select count(*) from private.login_guesses where email = em and at > now() - interval '1 day') >= 20 then
    return false;
  end if;
  insert into private.login_guesses (email) values (em);
  delete from private.login_guesses where at < now() - interval '1 day'; -- only the last day matters
  return true;
end;
$$;

alter table private.login_codes drop column guesses;

revoke all on function public.login_code_sent(text), public.login_code_guess(text) from public, anon, authenticated;
grant execute on function public.login_code_sent(text), public.login_code_guess(text) to service_role;
