-- Hasame! multiplayer schema. All objects use hasame_ prefixes so the
-- existing Organic Room ranked tables and functions remain untouched.
create table public.hasame_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-F0-9]{6}$'),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished')),
  max_players smallint not null default 8 check (max_players between 2 and 8),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table public.hasame_room_players (
  room_id uuid not null references public.hasame_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 20),
  is_host boolean not null default false,
  is_ready boolean not null default false,
  score integer not null default 0 check (score between 0 and 5000),
  joined_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (room_id, user_id)
);

create table public.hasame_ranked_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rating integer not null default 1000 check (rating >= 0),
  games_played integer not null default 0 check (games_played >= 0),
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0),
  draws integer not null default 0 check (draws >= 0),
  updated_at timestamptz not null default now()
);

create table public.hasame_ranked_matches (
  id uuid primary key default gen_random_uuid(),
  player_a_id uuid not null references auth.users(id),
  player_b_id uuid not null references auth.users(id),
  player_a_name text not null,
  player_b_name text not null,
  rating_a_before integer not null,
  rating_b_before integer not null,
  status text not null default 'matched' check (status in ('matched', 'playing', 'completed', 'cancelled')),
  current_round smallint not null default 1 check (current_round between 1 and 6),
  hp_a integer not null default 5000 check (hp_a between 0 and 5000),
  hp_b integer not null default 5000 check (hp_b between 0 and 5000),
  score_a integer not null default 0 check (score_a between 0 and 5000),
  score_b integer not null default 0 check (score_b between 0 and 5000),
  winner_user_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (player_a_id <> player_b_id)
);

create table public.hasame_ranked_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 20),
  rating integer not null default 1000 check (rating >= 0),
  status text not null default 'waiting' check (status in ('waiting', 'matched')),
  match_id uuid references public.hasame_ranked_matches(id) on delete set null,
  queued_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now()
);

create table public.hasame_ranked_round_answers (
  match_id uuid not null references public.hasame_ranked_matches(id) on delete cascade,
  round_number smallint not null check (round_number between 1 and 5),
  user_id uuid not null references auth.users(id) on delete cascade,
  points smallint not null check (points between 0 and 1000),
  left_event_id text not null,
  right_event_id text not null,
  correct boolean not null,
  created_at timestamptz not null default now(),
  primary key (match_id, round_number, user_id)
);

create index hasame_room_players_user_idx on public.hasame_room_players(user_id);
create index hasame_ranked_queue_waiting_idx on public.hasame_ranked_queue(status, queued_at) where status = 'waiting';
create index hasame_ranked_matches_players_idx on public.hasame_ranked_matches(player_a_id, player_b_id, created_at desc);
create index hasame_ranked_answers_match_idx on public.hasame_ranked_round_answers(match_id, round_number);

alter table public.hasame_rooms enable row level security;
alter table public.hasame_room_players enable row level security;
alter table public.hasame_ranked_profiles enable row level security;
alter table public.hasame_ranked_matches enable row level security;
alter table public.hasame_ranked_queue enable row level security;
alter table public.hasame_ranked_round_answers enable row level security;

create or replace function public.hasame_is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and exists (
       select 1 from public.hasame_room_players rp
       where rp.room_id = p_room_id and rp.user_id = auth.uid()
     );
$$;

create or replace function public.hasame_is_ranked_participant(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and exists (
       select 1 from public.hasame_ranked_matches m
       where m.id = p_match_id
         and auth.uid() in (m.player_a_id, m.player_b_id)
     );
$$;

revoke all on function public.hasame_is_room_member(uuid) from public, anon;
revoke all on function public.hasame_is_ranked_participant(uuid) from public, anon;
grant execute on function public.hasame_is_room_member(uuid) to authenticated;
grant execute on function public.hasame_is_ranked_participant(uuid) to authenticated;

create policy hasame_room_member_reads_room
  on public.hasame_rooms for select to authenticated
  using (public.hasame_is_room_member(id));
create policy hasame_room_member_reads_players
  on public.hasame_room_players for select to authenticated
  using (public.hasame_is_room_member(room_id));
create policy hasame_profile_reads_own
  on public.hasame_ranked_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy hasame_queue_reads_own
  on public.hasame_ranked_queue for select to authenticated
  using (user_id = (select auth.uid()));
create policy hasame_participant_reads_match
  on public.hasame_ranked_matches for select to authenticated
  using (public.hasame_is_ranked_participant(id));
create policy hasame_participant_reads_answers
  on public.hasame_ranked_round_answers for select to authenticated
  using (public.hasame_is_ranked_participant(match_id));

grant usage on schema public to authenticated;
grant select on public.hasame_rooms, public.hasame_room_players,
  public.hasame_ranked_profiles, public.hasame_ranked_matches,
  public.hasame_ranked_queue, public.hasame_ranked_round_answers to authenticated;
revoke insert, update, delete on public.hasame_rooms, public.hasame_room_players,
  public.hasame_ranked_profiles, public.hasame_ranked_matches,
  public.hasame_ranked_queue, public.hasame_ranked_round_answers from anon, authenticated;

create or replace function public.hasame_create_room(p_display_name text)
returns table(room_id uuid, room_code text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_room uuid;
  v_code text;
  v_attempt integer;
begin
  if v_user is null then raise exception 'ログイン状態を確認してください'; end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 20 then
    raise exception '名前は1〜20文字で入力してください';
  end if;

  for v_attempt in 1..10 loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    begin
      insert into public.hasame_rooms(code, host_user_id)
      values (v_code, v_user)
      returning id into v_room;
      exit;
    exception when unique_violation then
      v_room := null;
    end;
  end loop;
  if v_room is null then raise exception 'ルームコードを発行できませんでした'; end if;

  insert into public.hasame_room_players(room_id, user_id, display_name, is_host, is_ready)
  values (v_room, v_user, btrim(p_display_name), true, true);

  return query select v_room, v_code;
end;
$$;

create or replace function public.hasame_join_room(p_code text, p_display_name text)
returns table(room_id uuid, room_code text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_room public.hasame_rooms%rowtype;
  v_count integer;
begin
  if v_user is null then raise exception 'ログイン状態を確認してください'; end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 20 then
    raise exception '名前は1〜20文字で入力してください';
  end if;

  select * into v_room
  from public.hasame_rooms r
  where r.code = upper(btrim(p_code))
  for update;
  if not found or v_room.status <> 'waiting' then raise exception 'ルームが見つからないか、開始済みです'; end if;

  if exists (select 1 from public.hasame_room_players rp where rp.room_id = v_room.id and rp.user_id = v_user) then
    update public.hasame_room_players rp set display_name = btrim(p_display_name)
    where rp.room_id = v_room.id and rp.user_id = v_user;
    return query select v_room.id, v_room.code;
    return;
  end if;

  select count(*) into v_count from public.hasame_room_players rp where rp.room_id = v_room.id;
  if v_count >= v_room.max_players then raise exception 'ルームは満員です'; end if;

  insert into public.hasame_room_players(room_id, user_id, display_name)
  values (v_room.id, v_user, btrim(p_display_name));

  return query select v_room.id, v_room.code;
end;
$$;

create or replace function public.hasame_set_room_ready(p_room_id uuid, p_ready boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'ログイン状態を確認してください'; end if;
  update public.hasame_room_players rp
  set is_ready = p_ready
  where rp.room_id = p_room_id
    and rp.user_id = auth.uid()
    and exists (select 1 from public.hasame_rooms r where r.id = p_room_id and r.status = 'waiting');
  return found;
end;
$$;

create or replace function public.hasame_start_room(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ready integer;
  v_players integer;
begin
  if auth.uid() is null then raise exception 'ログイン状態を確認してください'; end if;
  if not exists (
    select 1 from public.hasame_rooms r
    where r.id = p_room_id and r.host_user_id = auth.uid() and r.status = 'waiting'
  ) then raise exception 'ホストだけが開始できます'; end if;

  select count(*), count(*) filter (where rp.is_ready)
  into v_players, v_ready
  from public.hasame_room_players rp where rp.room_id = p_room_id;
  if v_players < 2 then raise exception '2人以上で開始してください'; end if;
  if v_players <> v_ready then raise exception '全員が準備完了していません'; end if;

  update public.hasame_rooms r set status = 'playing', started_at = now()
  where r.id = p_room_id and r.status = 'waiting';
  return found;
end;
$$;

create or replace function public.hasame_submit_room_score(p_room_id uuid, p_score integer)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_finished integer;
begin
  if auth.uid() is null then raise exception 'ログイン状態を確認してください'; end if;
  if p_score is null or p_score < 0 or p_score > 5000 then raise exception 'スコアが範囲外です'; end if;
  update public.hasame_room_players rp
  set score = p_score, finished_at = now()
  where rp.room_id = p_room_id
    and rp.user_id = auth.uid()
    and exists (select 1 from public.hasame_rooms r where r.id = p_room_id and r.status = 'playing');
  if not found then raise exception 'このルームでは結果を送信できません'; end if;

  select count(*), count(*) filter (where rp.finished_at is not null)
  into v_total, v_finished
  from public.hasame_room_players rp where rp.room_id = p_room_id;

  if v_total > 0 and v_total = v_finished then
    update public.hasame_rooms r set status = 'finished', finished_at = now()
    where r.id = p_room_id and r.status = 'playing';
  end if;

  return (select r.status from public.hasame_rooms r where r.id = p_room_id);
end;
$$;

create or replace function public.hasame_leave_room(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.hasame_rooms%rowtype;
  v_next_host uuid;
begin
  if auth.uid() is null then raise exception 'ログイン状態を確認してください'; end if;
  select * into v_room from public.hasame_rooms r where r.id = p_room_id for update;
  if not found or v_room.status <> 'waiting' then raise exception '開始済みのルームからは退出できません'; end if;

  delete from public.hasame_room_players rp
  where rp.room_id = p_room_id and rp.user_id = auth.uid();
  if not found then return false; end if;

  if v_room.host_user_id = auth.uid() then
    select rp.user_id into v_next_host
    from public.hasame_room_players rp
    where rp.room_id = p_room_id order by rp.joined_at limit 1;
    if v_next_host is null then
      delete from public.hasame_rooms r where r.id = p_room_id;
    else
      update public.hasame_rooms r set host_user_id = v_next_host where r.id = p_room_id;
      update public.hasame_room_players rp set is_host = (rp.user_id = v_next_host)
      where rp.room_id = p_room_id;
    end if;
  end if;
  return true;
end;
$$;

create or replace function public.hasame_join_ranked_queue(p_display_name text)
returns table(queue_status text, match_id uuid, opponent_name text, opponent_rating integer, own_rating integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_rating integer;
  v_existing public.hasame_ranked_queue%rowtype;
  v_opponent public.hasame_ranked_queue%rowtype;
  v_match uuid;
  v_name text;
  v_opponent_rating integer;
begin
  if v_user is null then raise exception 'ログイン状態を確認してください'; end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 20 then
    raise exception '名前は1〜20文字で入力してください';
  end if;

  insert into public.hasame_ranked_profiles(user_id) values (v_user)
  on conflict (user_id) do nothing;
  select rp.rating into v_rating from public.hasame_ranked_profiles rp where rp.user_id = v_user;

  delete from public.hasame_ranked_queue q
  where q.status = 'waiting' and q.heartbeat_at < now() - interval '3 minutes';

  select * into v_existing from public.hasame_ranked_queue q where q.user_id = v_user for update;
  if found and v_existing.status = 'matched' and v_existing.match_id is not null then
    select case when m.player_a_id = v_user then m.player_b_name else m.player_a_name end,
           case when m.player_a_id = v_user then m.rating_b_before else m.rating_a_before end
    into v_name, v_opponent_rating
    from public.hasame_ranked_matches m where m.id = v_existing.match_id;
    return query select 'matched'::text, v_existing.match_id, v_name, v_opponent_rating, v_rating;
    return;
  end if;

  if found then
    update public.hasame_ranked_queue q
    set display_name = btrim(p_display_name), rating = v_rating, heartbeat_at = now()
    where q.user_id = v_user;
  else
    insert into public.hasame_ranked_queue(user_id, display_name, rating)
    values (v_user, btrim(p_display_name), v_rating);
  end if;

  select * into v_opponent
  from public.hasame_ranked_queue q
  where q.user_id <> v_user and q.status = 'waiting'
  order by q.queued_at
  for update skip locked
  limit 1;

  if found then
    insert into public.hasame_ranked_matches(
      player_a_id, player_b_id, player_a_name, player_b_name, rating_a_before, rating_b_before
    ) values (
      v_opponent.user_id, v_user, v_opponent.display_name, btrim(p_display_name),
      v_opponent.rating, v_rating
    ) returning id into v_match;

    update public.hasame_ranked_queue q
    set status = 'matched', match_id = v_match, heartbeat_at = now()
    where q.user_id in (v_opponent.user_id, v_user);

    return query select 'matched'::text, v_match, v_opponent.display_name, v_opponent.rating, v_rating;
  else
    return query select 'waiting'::text, null::uuid, null::text, null::integer, v_rating;
  end if;
end;
$$;

create or replace function public.hasame_leave_ranked_queue()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'ログイン状態を確認してください'; end if;
  delete from public.hasame_ranked_queue q where q.user_id = auth.uid() and q.status = 'waiting';
  return found;
end;
$$;

create or replace function public.hasame_submit_ranked_round(
  p_match_id uuid,
  p_round_number smallint,
  p_points smallint,
  p_left_event_id text,
  p_right_event_id text,
  p_correct boolean
)
returns table(match_status text, current_round smallint, hp_a integer, hp_b integer,
              score_a integer, score_b integer, round_resolved boolean, winner_user_id uuid,
              own_rating integer, opponent_rating integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_match public.hasame_ranked_matches%rowtype;
  v_answer_count integer;
  v_points_a integer;
  v_points_b integer;
  v_hp_a integer;
  v_hp_b integer;
  v_score_a integer;
  v_score_b integer;
  v_next_round smallint;
  v_status text;
  v_winner uuid;
  v_actual numeric;
  v_expected numeric;
  v_delta_a integer;
  v_rating_a integer;
  v_rating_b integer;
begin
  if v_user is null then raise exception 'ログイン状態を確認してください'; end if;
  if p_points is null or p_points < 0 or p_points > 1000 then raise exception 'スコアが範囲外です'; end if;
  if p_round_number is null or p_round_number < 1 or p_round_number > 5 then raise exception 'ラウンドが範囲外です'; end if;
  if p_left_event_id is null or p_right_event_id is null or char_length(p_left_event_id) > 120 or char_length(p_right_event_id) > 120 then
    raise exception '札の情報が不正です';
  end if;

  select * into v_match from public.hasame_ranked_matches m where m.id = p_match_id for update;
  if not found or v_user not in (v_match.player_a_id, v_match.player_b_id) then raise exception '対戦が見つかりません'; end if;
  if v_match.status not in ('matched', 'playing') then raise exception '対戦は終了しています'; end if;
  if v_match.current_round <> p_round_number then raise exception '現在のラウンドと一致しません'; end if;

  update public.hasame_ranked_matches m set status = 'playing'
  where m.id = p_match_id and m.status = 'matched';

  insert into public.hasame_ranked_round_answers(
    match_id, round_number, user_id, points, left_event_id, right_event_id, correct
  ) values (
    p_match_id, p_round_number, v_user, p_points, p_left_event_id, p_right_event_id, coalesce(p_correct, false)
  );

  select count(*) into v_answer_count
  from public.hasame_ranked_round_answers a
  where a.match_id = p_match_id and a.round_number = p_round_number;

  if v_answer_count < 2 then
    return query select 'playing'::text, v_match.current_round, v_match.hp_a, v_match.hp_b,
      v_match.score_a, v_match.score_b, false, null::uuid,
      (select rp.rating from public.hasame_ranked_profiles rp where rp.user_id = v_user),
      case when v_user = v_match.player_a_id
        then (select rp.rating from public.hasame_ranked_profiles rp where rp.user_id = v_match.player_b_id)
        else (select rp.rating from public.hasame_ranked_profiles rp where rp.user_id = v_match.player_a_id) end;
    return;
  end if;

  select a.points into v_points_a
  from public.hasame_ranked_round_answers a
  where a.match_id = p_match_id and a.round_number = p_round_number and a.user_id = v_match.player_a_id;
  select a.points into v_points_b
  from public.hasame_ranked_round_answers a
  where a.match_id = p_match_id and a.round_number = p_round_number and a.user_id = v_match.player_b_id;

  v_hp_a := v_match.hp_a;
  v_hp_b := v_match.hp_b;
  if v_points_a > v_points_b then
    v_hp_b := greatest(0, v_hp_b - (v_points_a - v_points_b));
  elsif v_points_b > v_points_a then
    v_hp_a := greatest(0, v_hp_a - (v_points_b - v_points_a));
  end if;
  v_score_a := v_match.score_a + v_points_a;
  v_score_b := v_match.score_b + v_points_b;
  v_next_round := p_round_number + 1;
  v_status := 'playing';

  if v_next_round > 5 or v_hp_a = 0 or v_hp_b = 0 then
    v_status := 'completed';
    if v_hp_a > v_hp_b then v_winner := v_match.player_a_id;
    elsif v_hp_b > v_hp_a then v_winner := v_match.player_b_id;
    elsif v_score_a > v_score_b then v_winner := v_match.player_a_id;
    elsif v_score_b > v_score_a then v_winner := v_match.player_b_id;
    else v_winner := null;
    end if;

    perform 1 from public.hasame_ranked_profiles rp
    where rp.user_id in (v_match.player_a_id, v_match.player_b_id)
    order by rp.user_id for update;

    v_expected := 1.0 / (1.0 + power(10.0, (v_match.rating_b_before - v_match.rating_a_before)::numeric / 400.0));
    if v_winner is null then v_actual := 0.5;
    elsif v_winner = v_match.player_a_id then v_actual := 1.0;
    else v_actual := 0.0;
    end if;
    v_delta_a := round(24 * (v_actual - v_expected))::integer;

    update public.hasame_ranked_profiles rp set
      rating = greatest(0, rp.rating + v_delta_a),
      games_played = rp.games_played + 1,
      wins = rp.wins + case when v_winner = v_match.player_a_id then 1 else 0 end,
      losses = rp.losses + case when v_winner = v_match.player_b_id then 1 else 0 end,
      draws = rp.draws + case when v_winner is null then 1 else 0 end,
      updated_at = now()
    where rp.user_id = v_match.player_a_id;

    update public.hasame_ranked_profiles rp set
      rating = greatest(0, rp.rating - v_delta_a),
      games_played = rp.games_played + 1,
      wins = rp.wins + case when v_winner = v_match.player_b_id then 1 else 0 end,
      losses = rp.losses + case when v_winner = v_match.player_a_id then 1 else 0 end,
      draws = rp.draws + case when v_winner is null then 1 else 0 end,
      updated_at = now()
    where rp.user_id = v_match.player_b_id;
  end if;

  update public.hasame_ranked_matches m set
    status = v_status,
    current_round = case when v_status = 'completed' then p_round_number else v_next_round end,
    hp_a = v_hp_a,
    hp_b = v_hp_b,
    score_a = v_score_a,
    score_b = v_score_b,
    winner_user_id = v_winner,
    completed_at = case when v_status = 'completed' then now() else null end
  where m.id = p_match_id;

  if v_status = 'completed' then
    delete from public.hasame_ranked_queue q where q.user_id in (v_match.player_a_id, v_match.player_b_id);
  end if;

  select rp.rating into v_rating_a from public.hasame_ranked_profiles rp where rp.user_id = v_match.player_a_id;
  select rp.rating into v_rating_b from public.hasame_ranked_profiles rp where rp.user_id = v_match.player_b_id;

  return query select v_status, case when v_status = 'completed' then p_round_number else v_next_round end,
    v_hp_a, v_hp_b, v_score_a, v_score_b, true, v_winner,
    case when v_user = v_match.player_a_id then v_rating_a else v_rating_b end,
    case when v_user = v_match.player_a_id then v_rating_b else v_rating_a end;
end;
$$;

revoke all on function public.hasame_create_room(text) from public, anon;
revoke all on function public.hasame_join_room(text, text) from public, anon;
revoke all on function public.hasame_set_room_ready(uuid, boolean) from public, anon;
revoke all on function public.hasame_start_room(uuid) from public, anon;
revoke all on function public.hasame_submit_room_score(uuid, integer) from public, anon;
revoke all on function public.hasame_leave_room(uuid) from public, anon;
revoke all on function public.hasame_join_ranked_queue(text) from public, anon;
revoke all on function public.hasame_leave_ranked_queue() from public, anon;
revoke all on function public.hasame_submit_ranked_round(uuid, smallint, smallint, text, text, boolean) from public, anon;

grant execute on function public.hasame_create_room(text) to authenticated;
grant execute on function public.hasame_join_room(text, text) to authenticated;
grant execute on function public.hasame_set_room_ready(uuid, boolean) to authenticated;
grant execute on function public.hasame_start_room(uuid) to authenticated;
grant execute on function public.hasame_submit_room_score(uuid, integer) to authenticated;
grant execute on function public.hasame_leave_room(uuid) to authenticated;
grant execute on function public.hasame_join_ranked_queue(text) to authenticated;
grant execute on function public.hasame_leave_ranked_queue() to authenticated;
grant execute on function public.hasame_submit_ranked_round(uuid, smallint, smallint, text, text, boolean) to authenticated;

do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'hasame_rooms',
      'hasame_room_players',
      'hasame_ranked_matches',
      'hasame_ranked_queue',
      'hasame_ranked_round_answers'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end $$;

