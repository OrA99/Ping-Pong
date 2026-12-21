-- What's the Score? accounts and hubs (Dec 2026). Applied to the live project as migration "hubs".
-- Sign-in: Supabase Auth (email code, Apple, Google). Each hub (playing group) has members
-- (signed-in users) and its own players and games; players need not be users.
-- Security model:
--   * anon (not signed in) can read or write nothing, except widget_board() with a secret widget key.
--   * players/games: a signed-in member of the row's hub can read and write it (RLS).
--   * hubs, members, profiles: read-only through RLS; every change goes through the
--     security definer functions below, which check the caller (auth.uid()) and their role.
--   * Invite codes and widget keys are 128-bit random, shown once, stored only as SHA-256 hashes
--     in the private schema (not reachable through the API). Invites expire after 7 days.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.hubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 30),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text check (name is null or char_length(name) between 1 and 30),
  created_at timestamptz not null default now()
);
create table public.hub_members (
  hub_id uuid not null references public.hubs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  player_id text,
  joined_at timestamptz not null default now(),
  primary key (hub_id, user_id)
);
create index hub_members_user on public.hub_members(user_id);
create unique index hub_members_player on public.hub_members(hub_id, player_id) where player_id is not null;

create table private.hub_invites (
  token_hash text primary key,
  hub_id uuid not null references public.hubs(id) on delete cascade,
  player_id text,
  role text not null default 'member' check (role in ('owner','member')),
  created_by uuid references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  max_uses int not null default 1 check (max_uses between 1 and 100),
  uses int not null default 0,
  created_at timestamptz not null default now()
);
create index hub_invites_hub on private.hub_invites(hub_id);
create table private.widget_keys (
  token_hash text primary key,
  hub_id uuid not null unique references public.hubs(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.hub_invites enable row level security;
alter table private.widget_keys enable row level security;
revoke all on private.hub_invites, private.widget_keys from public, anon, authenticated;

-- Existing data ("main" club) becomes the hub "Main". Its first owner joins with a one-time code.
alter table public.players add column hub_id uuid references public.hubs(id) on delete cascade;
alter table public.games add column hub_id uuid references public.hubs(id) on delete cascade;
do $$
declare h uuid;
begin
  insert into public.hubs(name) values ('Main') returning id into h;
  update public.players set hub_id = h;
  update public.games set hub_id = h;
end $$;
alter table public.players alter column hub_id set not null;
alter table public.games alter column hub_id set not null;
alter table public.players drop column club;
alter table public.games drop column club;
create index players_hub on public.players(hub_id);
create index games_hub_t on public.games(hub_id, t desc);
-- Size limits, so a member can't store junk.
alter table public.players add constraint players_id_len check (char_length(id) <= 64),
  add constraint players_color_len check (color is null or char_length(color) <= 12),
  add constraint players_wins_ok check (wins between 0 and 1000000);
alter table public.games add constraint games_id_len check (char_length(id) <= 64),
  add constraint games_p_len check (char_length(p1) <= 64 and char_length(p2) <= 64),
  add constraint games_n_len check (char_length(n1) <= 30 and char_length(n2) <= 30),
  add constraint games_score_ok check (a between 0 and 999 and b between 0 and 999);

-- Helpers (private schema: usable in policies, not callable through the API).
create or replace function private.my_hub_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.hub_id from public.hub_members m where m.user_id = (select auth.uid());
$$;
create or replace function private.role_in(h uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.hub_members m where m.hub_id = h and m.user_id = (select auth.uid());
$$;
create or replace function private.ms() returns bigint language sql stable set search_path = '' as $$
  select (extract(epoch from now()) * 1000)::bigint;
$$;
create or replace function private.token() returns text language sql volatile set search_path = '' as $$
  select rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');
$$;
create or replace function private.hash(t text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(coalesce(t, ''), 'UTF8'), 'sha256'), 'hex');
$$;

-- Row level security.
drop policy if exists "app access" on public.players;
drop policy if exists "app access" on public.games;
revoke all on public.players, public.games, public.hubs, public.hub_members, public.profiles from anon;
revoke insert, update, delete, truncate, references, trigger on public.hubs, public.hub_members, public.profiles from authenticated;
grant select, insert, update, delete on public.players, public.games to authenticated;
grant select on public.hubs, public.hub_members, public.profiles to authenticated;
alter table public.hubs enable row level security;
alter table public.hub_members enable row level security;
alter table public.profiles enable row level security;

create policy "members read" on public.players for select to authenticated using (hub_id in (select private.my_hub_ids()));
create policy "members add" on public.players for insert to authenticated with check (hub_id in (select private.my_hub_ids()));
create policy "members change" on public.players for update to authenticated using (hub_id in (select private.my_hub_ids())) with check (hub_id in (select private.my_hub_ids()));
create policy "members delete" on public.players for delete to authenticated using (hub_id in (select private.my_hub_ids()));
create policy "members read" on public.games for select to authenticated using (hub_id in (select private.my_hub_ids()));
create policy "members add" on public.games for insert to authenticated with check (hub_id in (select private.my_hub_ids()));
create policy "members change" on public.games for update to authenticated using (hub_id in (select private.my_hub_ids())) with check (hub_id in (select private.my_hub_ids()));
create policy "members delete" on public.games for delete to authenticated using (hub_id in (select private.my_hub_ids()));
create policy "members read" on public.hubs for select to authenticated using (id in (select private.my_hub_ids()));
create policy "members read" on public.hub_members for select to authenticated using (hub_id in (select private.my_hub_ids()));
create policy "self and hubmates" on public.profiles for select to authenticated using (
  id = (select auth.uid()) or id in (select m.user_id from public.hub_members m where m.hub_id in (select private.my_hub_ids())));

revoke execute on function public.add_win(text, integer) from public, anon;
grant execute on function public.add_win(text, integer) to authenticated;

-- A profile for every new user (name from Apple/Google when they give one).
create or replace function private.new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, name)
  values (new.id, left(nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), ''), 30))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.new_user();

-- ---------- API (each checks the caller) ----------
create or replace function private.uid() returns uuid language plpgsql stable set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  return u;
end $$;
create or replace function private.need(h uuid, owner boolean) returns void language plpgsql stable security definer set search_path = '' as $$
declare r text := private.role_in(h);
begin
  if r is null then raise exception 'Not a member of this hub' using errcode = '42501'; end if;
  if owner and r <> 'owner' then raise exception 'Only the hub owner can do this' using errcode = '42501'; end if;
end $$;
create or replace function private.clean(t text, n int, what text) returns text language plpgsql immutable set search_path = '' as $$
declare s text := btrim(regexp_replace(coalesce(t, ''), '[[:cntrl:]]', '', 'g'));
begin
  if char_length(s) < 1 or char_length(s) > n then raise exception '% must be 1 to % characters', what, n using errcode = '22023'; end if;
  return s;
end $$;
-- Leaves a hub; the oldest member becomes owner if the last owner leaves; an empty hub is deleted.
create or replace function private.leave(h uuid, u uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.hub_members where hub_id = h and user_id = u;
  if not exists (select 1 from public.hub_members where hub_id = h) then
    delete from public.hubs where id = h;
  elsif not exists (select 1 from public.hub_members where hub_id = h and role = 'owner') then
    update public.hub_members set role = 'owner'
    where hub_id = h and user_id = (select user_id from public.hub_members where hub_id = h order by joined_at limit 1);
  end if;
end $$;

create or replace function public.set_my_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  insert into public.profiles(id, name) values (u, private.clean(p_name, 30, 'Name'))
  on conflict (id) do update set name = excluded.name;
end $$;

create or replace function public.my_hubs() returns table(id uuid, name text, role text, members int, player_id text)
language sql stable security definer set search_path = '' as $$
  select h.id, h.name, m.role, (select count(*)::int from public.hub_members x where x.hub_id = h.id), m.player_id
  from public.hub_members m join public.hubs h on h.id = m.hub_id
  where m.user_id = (select auth.uid()) order by m.joined_at;
$$;

create or replace function public.hub_people(h uuid) returns table(user_id uuid, name text, role text, player_id text, me boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need(h, false);
  return query select m.user_id, coalesce(p.name, 'Player'), m.role, m.player_id, m.user_id = auth.uid()
    from public.hub_members m left join public.profiles p on p.id = m.user_id
    where m.hub_id = h order by m.role = 'owner' desc, m.joined_at;
end $$;

create or replace function public.create_hub(p_name text, p_player text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); h uuid; pid text := null; n text; pn text;
begin
  n := private.clean(p_name, 30, 'Hub name');
  if (select count(*) from public.hub_members where user_id = u) >= 20 then
    raise exception 'You can be in up to 20 hubs' using errcode = '54000';
  end if;
  insert into public.hubs(name, created_by) values (n, u) returning id into h;
  if coalesce(btrim(p_player), '') <> '' then
    pn := private.clean(p_player, 14, 'Player name');
    pid := encode(extensions.gen_random_bytes(8), 'hex');
    insert into public.players(id, hub_id, name, wins, t) values (pid, h, pn, 0, private.ms());
  end if;
  insert into public.players(id, hub_id, name, wins, t)
    values (encode(extensions.gen_random_bytes(8), 'hex'), h, case when lower(pn) = 'guest' then 'Guest 2' else 'Guest' end, 0, private.ms() + 1);
  insert into public.hub_members(hub_id, user_id, role, player_id) values (h, u, 'owner', pid);
  return h;
end $$;

create or replace function public.rename_hub(h uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.uid(); perform private.need(h, true);
  update public.hubs set name = private.clean(p_name, 30, 'Hub name') where id = h;
end $$;

create or replace function public.delete_hub(h uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.uid(); perform private.need(h, true);
  delete from public.hubs where id = h;
end $$;

create or replace function public.leave_hub(h uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  perform private.need(h, false);
  perform private.leave(h, u);
end $$;

create or replace function public.remove_member(h uuid, u uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if u = private.uid() then raise exception 'Use Leave hub to leave' using errcode = '22023'; end if;
  perform private.need(h, true);
  delete from public.hub_members where hub_id = h and user_id = u;
end $$;

create or replace function public.set_role(h uuid, u uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_role not in ('owner','member') then raise exception 'Unknown role' using errcode = '22023'; end if;
  if u = private.uid() then raise exception 'You can''t change your own role' using errcode = '22023'; end if;
  perform private.need(h, true);
  update public.hub_members set role = p_role where hub_id = h and user_id = u;
end $$;

-- "This is me": links the caller to a player of the hub (null unlinks).
create or replace function public.link_player(h uuid, p_player text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid();
begin
  perform private.need(h, false);
  if p_player is not null then
    if not exists (select 1 from public.players where id = p_player and hub_id = h) then
      raise exception 'No such player in this hub' using errcode = '22023'; end if;
    if exists (select 1 from public.hub_members where hub_id = h and player_id = p_player and user_id <> u) then
      raise exception 'Someone else is already this player' using errcode = '23505'; end if;
  end if;
  update public.hub_members set player_id = p_player where hub_id = h and user_id = u;
end $$;

-- Returns a new invite code (shown once). With a player: one use, and the person who joins becomes that player.
create or replace function public.create_invite(h uuid, p_player text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); c text := private.token();
begin
  perform private.need(h, false);
  delete from private.hub_invites where hub_id = h and (expires_at < now() or uses >= max_uses);
  if (select count(*) from private.hub_invites where hub_id = h) >= 50 then
    raise exception 'Too many open invites' using errcode = '54000'; end if;
  if p_player is not null then
    if not exists (select 1 from public.players where id = p_player and hub_id = h) then
      raise exception 'No such player in this hub' using errcode = '22023'; end if;
    if exists (select 1 from public.hub_members where hub_id = h and player_id = p_player) then
      raise exception 'That player already has an account' using errcode = '23505'; end if;
  end if;
  insert into private.hub_invites(token_hash, hub_id, player_id, role, created_by, expires_at, max_uses)
  values (private.hash(c), h, p_player, 'member', u, now() + interval '7 days', case when p_player is null then 25 else 1 end);
  return c;
end $$;

-- What an invite is for, before joining. Null if the code is wrong, used up or expired.
create or replace function public.invite_info(code text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare i private.hub_invites; r json;
begin
  perform private.uid();
  select * into i from private.hub_invites where token_hash = private.hash(code);
  if not found or i.expires_at < now() or i.uses >= i.max_uses then return null; end if;
  select json_build_object('hub', h.name, 'hub_id', h.id, 'role', i.role,
      'player', (select p.name from public.players p where p.id = i.player_id and p.hub_id = i.hub_id),
      'member', exists (select 1 from public.hub_members m where m.hub_id = h.id and m.user_id = auth.uid()))
    into r from public.hubs h where h.id = i.hub_id;
  return r;
end $$;

create or replace function public.join_hub(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); i private.hub_invites;
begin
  select * into i from private.hub_invites where token_hash = private.hash(code) for update;
  if not found or i.expires_at < now() or i.uses >= i.max_uses then
    raise exception 'This invite is not valid any more' using errcode = '22023'; end if;
  if not exists (select 1 from public.hub_members where hub_id = i.hub_id and user_id = u) then
    if (select count(*) from public.hub_members where user_id = u) >= 20 then
      raise exception 'You can be in up to 20 hubs' using errcode = '54000'; end if;
    if (select count(*) from public.hub_members where hub_id = i.hub_id) >= 100 then
      raise exception 'This hub is full' using errcode = '54000'; end if;
    insert into public.hub_members(hub_id, user_id, role) values (i.hub_id, u, i.role);
  elsif i.role = 'owner' then
    update public.hub_members set role = 'owner' where hub_id = i.hub_id and user_id = u;
  end if;
  if i.player_id is not null
     and exists (select 1 from public.players where id = i.player_id and hub_id = i.hub_id)
     and not exists (select 1 from public.hub_members where hub_id = i.hub_id and player_id = i.player_id)
     and (select player_id from public.hub_members where hub_id = i.hub_id and user_id = u) is null then
    update public.hub_members set player_id = i.player_id where hub_id = i.hub_id and user_id = u;
  end if;
  update private.hub_invites set uses = uses + 1 where token_hash = i.token_hash;
  return i.hub_id;
end $$;

-- Widget: a member makes a key (replaces the old one; shown once). The widget reads with it, no sign-in.
create or replace function public.widget_key(h uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare c text := private.token();
begin
  perform private.uid(); perform private.need(h, false);
  insert into private.widget_keys(token_hash, hub_id) values (private.hash(c), h)
  on conflict (hub_id) do update set token_hash = excluded.token_hash, created_at = now();
  return c;
end $$;
create or replace function public.widget_board(k text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare h uuid;
begin
  select w.hub_id into h from private.widget_keys w where w.token_hash = private.hash(k);
  if h is null then return null; end if;
  return json_build_object(
    'hub', (select name from public.hubs where id = h),
    'players', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'wins', p.wins, 'color', p.color)) from public.players p where p.hub_id = h), '[]'),
    'games', coalesce((select json_agg(g) from (select x.id, x.p1, x.p2, x.n1, x.n2, x.a, x.b, x.t from public.games x
        where x.hub_id = h and x.id not like 'col-%' order by x.t desc limit 300) g), '[]'));
end $$;

-- Deletes the caller's account: leaves every hub (handing over or deleting it), then the user.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := private.uid(); h uuid;
begin
  for h in select hub_id from public.hub_members where user_id = u loop
    perform private.leave(h, u);
  end loop;
  delete from auth.users where id = u;
end $$;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_hub_ids() to authenticated;

do $$
declare f text;
begin
  foreach f in array array['set_my_name(text)','my_hubs()','hub_people(uuid)','create_hub(text,text)','rename_hub(uuid,text)',
    'delete_hub(uuid)','leave_hub(uuid)','remove_member(uuid,uuid)','set_role(uuid,uuid,text)','link_player(uuid,text)',
    'create_invite(uuid,text)','invite_info(text)','join_hub(text)','widget_key(uuid)','delete_account()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.widget_board(text) from public;
grant execute on function public.widget_board(text) to anon, authenticated;
