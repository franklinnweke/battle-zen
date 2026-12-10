-- The host may ring the bell early (fights can start with zero predictions).
create or replace function public.ring_bell(p_match uuid, p_early boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select host, predict_until, fight_seed into m from matches where id = p_match for update;
  if not found then return null; end if;
  if m.fight_seed is not null then return m.fight_seed; end if;
  if clock_timestamp() < m.predict_until and not (p_early and m.host = auth.uid()) then return null; end if;
  update matches set fight_seed = substr(md5(random()::text || clock_timestamp()::text), 1, 16),
                     predict_until = least(predict_until, now())
   where id = p_match returning fight_seed into m.fight_seed;
  return m.fight_seed;
end $$;
drop function if exists public.ring_bell(uuid);
revoke execute on function public.ring_bell(uuid, boolean) from public;
grant execute on function public.ring_bell(uuid, boolean) to authenticated;
