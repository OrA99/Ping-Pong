-- More games than ping pong (Dec 2026): each game row says which game it was.
--   kind: 'pp' ping pong (every older row), 'fc' FC (football on the console), 'nba' NBA 2K, 'horse' HORSE (a/b = letters taken; x.w = 'PIG' for PIG games).
--   x:    small details of an FC game: {"pa":4,"pb":3} penalties, "et":true extra time,
--         "c1"/"c2" the clubs (or NBA teams) the players used, "ot" NBA overtimes. Null for ping pong.
-- The iPhone widget (widget_board) keeps showing ping pong only.
alter table public.games add column if not exists kind text not null default 'pp';
alter table public.games add column if not exists x jsonb;
alter table public.games add constraint games_kind_ok check (kind in ('pp','fc','nba','horse'));
alter table public.games add constraint games_x_ok check (x is null or (jsonb_typeof(x) = 'object' and pg_column_size(x) <= 600));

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
        where x.hub_id = h and x.kind = 'pp' and x.id not like 'col-%' order by x.t desc limit 300) g), '[]'));
end $$;
revoke all on function public.widget_board(text) from public;
grant execute on function public.widget_board(text) to anon, authenticated;
