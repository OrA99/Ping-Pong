-- Ping Pong Score: the first schema (Dec 2026, before accounts). Kept for history.
-- Superseded by supabase/hubs.sql (accounts, hubs, locked-down access), which drops the club column
-- and the open "app access" policies below. Do not run this file again.
create table if not exists public.players (
  id   text primary key,
  club text not null default 'main',
  name text not null check (char_length(name) between 1 and 14),
  wins integer not null default 0,
  t    bigint not null default 0
);

create table if not exists public.games (
  id   text primary key,
  club text not null default 'main',
  p1 text not null,
  p2 text not null,
  n1 text not null default '',
  n2 text not null default '',
  a  integer not null,
  b  integer not null,
  t  bigint not null
);

-- Player colors (red, black, blue, green, purple, orange, teal). Safe to run again.
alter table public.players add column if not exists color text;

create index if not exists players_club on public.players (club);
create index if not exists games_club_t on public.games (club, t desc);

-- The app has no logins: anyone with the app can read and write.
alter table public.players enable row level security;
alter table public.games   enable row level security;
create policy "app access" on public.players for all to anon, authenticated using (true) with check (true);
create policy "app access" on public.games   for all to anon, authenticated using (true) with check (true);

-- Adds or removes a win in one step, so two phones can't overwrite each other.
create or replace function public.add_win(pid text, d integer)
returns void language sql security invoker set search_path = public as $$
  update public.players set wins = greatest(0, wins + d) where id = pid;
$$;
grant execute on function public.add_win(text, integer) to anon, authenticated;

-- Live updates to every open phone.
alter publication supabase_realtime add table public.players, public.games;
