-- HEIMVAR 01.01.2027: Kontoauszug-Import (Kategorie, Quelle), Umsätze löschen, Mitglied entfernen
alter table public.fam_bank_tx add column if not exists kategorie text;
alter table public.fam_bank_tx add column if not exists quelle text;
drop policy if exists fam_bt_del on public.fam_bank_tx;
create policy fam_bt_del on public.fam_bank_tx for delete using (private.fam_ist_mitglied(haushalt_id));

create or replace function public.fam_mitglied_entfernen(p_user uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'auth'; end if;
  select m.haushalt_id into h from public.fam_mitglied m where m.user_id = auth.uid() limit 1;
  if h is null then raise exception 'kein_haushalt'; end if;
  if p_user = auth.uid() then raise exception 'selbst'; end if;
  if not exists (select 1 from public.fam_haushalt x where x.id = h and x.created_by = auth.uid()) then raise exception 'nur_ersteller'; end if;
  delete from public.fam_mitglied where haushalt_id = h and user_id = p_user;
end $$;
revoke all on function public.fam_mitglied_entfernen(uuid) from public, anon;
grant execute on function public.fam_mitglied_entfernen(uuid) to authenticated;
