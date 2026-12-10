-- Clear the earlier prototype.
drop table if exists public.ballots cascade;
drop table if exists public.rounds cascade;
drop function if exists public.resolve_round(uuid);
drop function if exists public.reject_late_ballot();
drop function if exists public.lock_outcome();

-- A match: fighters are public (from fighters_seed); the fight itself is sealed
-- until predictions lock, so nobody can pre-compute the winner.
create table public.matches (
  id uuid primary key default gen_random_uuid(),
  room text not null check (room ~ '^[A-Z0-9]{4,8}$'),
  host uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  fighters_seed text not null default substr(md5(random()::text || clock_timestamp()::text), 1, 16),
  predict_until timestamptz not null default now() + interval '30 seconds',
  fight_seed text,
  winner smallint check (winner in (0, 1)),
  finished_at timestamptz,
  check (predict_until > created_at and predict_until <= created_at + interval '3 minutes')
);
create index on public.matches (room, created_at desc);

create table public.predictions (
  match_id uuid not null references public.matches(id) on delete cascade,
  voter uuid not null default auth.uid(),
  pick smallint not null check (pick in (0, 1)),
  created_at timestamptz not null default now(),
  primary key (match_id, voter) -- one prediction per fan per match
);

-- Predictions close at the bell, enforced in the database (row-locked vs the seal).
create function public.reject_late_prediction() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select predict_until, fight_seed into m from matches where id = new.match_id for share;
  if not found or m.fight_seed is not null or clock_timestamp() >= m.predict_until then
    raise exception 'Predictions are closed for this match';
  end if;
  return new;
end $$;
create trigger predictions_reject_late before insert on public.predictions
  for each row execute function public.reject_late_prediction();

-- Ring the bell: after the deadline, generate the fight seed exactly once.
create function public.ring_bell(p_match uuid) returns text
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select predict_until, fight_seed into m from matches where id = p_match for update;
  if not found then return null; end if;
  if m.fight_seed is not null then return m.fight_seed; end if;
  if clock_timestamp() < m.predict_until then return null; end if;
  update matches set fight_seed = substr(md5(random()::text || clock_timestamp()::text), 1, 16)
   where id = p_match returning fight_seed into m.fight_seed;
  return m.fight_seed;
end $$;

-- Record the result once, host only, only after the bell.
create function public.record_winner(p_match uuid, p_winner smallint) returns smallint
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select host, fight_seed, winner into m from matches where id = p_match for update;
  if not found or m.host <> auth.uid() or m.fight_seed is null then return null; end if;
  if m.winner is not null then return m.winner; end if;
  update matches set winner = p_winner, finished_at = now() where id = p_match;
  return p_winner;
end $$;

revoke execute on function public.ring_bell(uuid), public.record_winner(uuid, smallint) from public;
grant execute on function public.ring_bell(uuid), public.record_winner(uuid, smallint) to authenticated;

alter table public.matches enable row level security;
alter table public.predictions enable row level security;
create policy "matches are public" on public.matches for select using (true);
create policy "hosts open matches" on public.matches for insert to authenticated
  with check (host = auth.uid() and fight_seed is null and winner is null);
create policy "predictions are public" on public.predictions for select using (true);
create policy "predict as yourself" on public.predictions for insert to authenticated with check (voter = auth.uid());

alter publication supabase_realtime add table public.matches, public.predictions;
