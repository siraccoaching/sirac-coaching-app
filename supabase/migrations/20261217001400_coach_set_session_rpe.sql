-- Le coach peut noter le RPE d'une séance que son joueur a terminée sans le renseigner (rien d'autre n'est modifiable).
create or replace function public.coach_set_session_rpe(p_completion uuid, p_rpe int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_rpe is null or p_rpe < 1 or p_rpe > 10 then raise exception 'RPE entre 1 et 10'; end if;
  update public.session_completions set rpe_session = p_rpe
  where id = p_completion and public.is_my_client(client_id);
  if not found then raise exception 'Séance introuvable'; end if;
end $$;
revoke all on function public.coach_set_session_rpe(uuid, int) from public, anon;
grant execute on function public.coach_set_session_rpe(uuid, int) to authenticated;
