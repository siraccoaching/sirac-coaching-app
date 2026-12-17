-- Catégories de programmes, exercices alternatifs, photo de profil.

-- 1. Catégorie d'un programme (Football américain, Basket, Flag…), choisie librement par le coach
alter table public.programs add column if not exists category text;

-- 2. Exercices alternatifs prévus par le coach : [{ "name": "…", "exercise_id": "…" | null }]
alter table public.program_exercises add column if not exists alternatives jsonb not null default '[]'::jsonb;

-- Remplacement choisi pour un joueur (par lui ou par son coach) : gardé pour les séances suivantes
create table if not exists public.exercise_swaps (
  client_id uuid not null references public.profiles(id) on delete cascade,
  program_exercise_id uuid not null references public.program_exercises(id) on delete cascade,
  alt_name text not null check (length(alt_name) between 1 and 120),
  alt_exercise_id uuid references public.exercises(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (client_id, program_exercise_id)
);
alter table public.exercise_swaps enable row level security;
drop policy if exists exercise_swaps_rw on public.exercise_swaps;
create policy exercise_swaps_rw on public.exercise_swaps for all to authenticated
  using (client_id = (select auth.uid()) or public.is_my_client(client_id))
  with check (client_id = (select auth.uid()) or public.is_my_client(client_id));

-- 3. Photo de profil : image publique (adresse impossible à deviner), chacun n'écrit que dans son dossier
alter table public.profiles add column if not exists avatar_url text;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_select_own on storage.objects;
create policy avatars_select_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
