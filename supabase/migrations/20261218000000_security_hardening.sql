-- Audit de sécurité (18/12/2026)

-- 1. Retrait de l'outil externe « Bloxks » : table d'admins, règles d'accès total et fonctions associées
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_policies where policyname = 'bloxks_admin_all' loop
    execute format('drop policy if exists bloxks_admin_all on %I.%I', r.schemaname, r.tablename);
  end loop;
end $$;
drop function if exists public.bloxks_admin_tables();
drop function if exists public.is_bloxks_admin();
drop table if exists public.bloxks_admins;

-- 2. Messages : le destinataire peut seulement marquer « lu » (avant : il pouvait réécrire le texte ou l'expéditeur)
revoke update on public.messages from anon, authenticated;
grant update (read_at) on public.messages to authenticated;

-- 3. Code d'invitation du coach : aléatoire (avant : « SIRAC », facile à deviner)
create or replace function public.promote_owner_coach()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(new.email) = 'sirac.coaching@gmail.com' then
    update public.profiles
       set role = 'coach', name = 'Sirac',
           invite_code = coalesce(invite_code, 'SIRAC-' || upper(substr(md5(gen_random_uuid()::text), 1, 6)))
     where id = new.id;
  end if;
  return new;
end $$;
