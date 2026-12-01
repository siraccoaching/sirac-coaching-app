-- Chrono de récupération : quand le joueur valide une série, l'app enregistre l'heure de fin de la récup.
-- Toutes les 3 secondes, la base envoie la notification « récup terminée » des chronos arrivés à échéance
-- (même si l'app est fermée ou en arrière-plan). Si l'app est ouverte à la fin, elle supprime le chrono et sonne elle-même.

create table if not exists public.rest_timers (
  client_id uuid primary key references public.profiles(id) on delete cascade,
  fire_at timestamptz not null,
  exercise text,
  url text,
  sent boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.rest_timers enable row level security;

drop policy if exists "rest_timers_own" on public.rest_timers;
create policy "rest_timers_own" on public.rest_timers for all to authenticated
  using (client_id = (select auth.uid())) with check (client_id = (select auth.uid()));

-- Envoi des notifications dues
create or replace function private.fire_rest_timers() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  push_url text;
  push_secret text;
  t record;
begin
  select value into push_url from private.settings where key = 'push_url';
  select value into push_secret from private.settings where key = 'push_secret';
  delete from public.rest_timers where sent and fire_at < now() - interval '1 hour';
  if push_url is null or push_secret is null then return; end if;
  for t in update public.rest_timers set sent = true where not sent and fire_at <= now() returning * loop
    perform net.http_post(
      url := push_url,
      body := jsonb_build_object('table', 'rest_timers', 'op', 'FIRE', 'record', to_jsonb(t)),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', push_secret),
      timeout_milliseconds := 5000
    );
  end loop;
exception when others then
  return;
end $$;
revoke all on function private.fire_rest_timers() from public, anon, authenticated;

create extension if not exists pg_cron;
do $$ begin
  perform cron.unschedule('rest-timers');
exception when others then null; end $$;
select cron.schedule('rest-timers', '3 seconds', 'select private.fire_rest_timers()');
-- L'historique des exécutions du cron grossit vite : on ne garde qu'un jour
do $$ begin
  perform cron.unschedule('cron-history-cleanup');
exception when others then null; end $$;
select cron.schedule('cron-history-cleanup', '17 3 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '1 day'$c$);
