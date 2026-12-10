-- Neebo Stage 1, slice 3: Streaks, Neebo Points and Neebo Hour.
--
-- Streaks: a "day" is a calendar day in Lagos. Asking, giving or responding to help keeps it going.
-- Points: earned only for help that was completed, meaning the other person chose you, plus streak
--   milestones. Posting alone earns nothing, and the same two people can only earn from each other
--   once a day, so points are hard to farm.
-- Neebo Hour: 7–8pm Lagos time. Gives can be held back and dropped together at 7pm. At 7pm, people
--   with fresh drops near them or in their Blocks get an alert. At 6pm, people about to lose a
--   streak get a reminder. Both run from pg_cron when it's available.

alter type public.notification_kind add value if not exists 'reward';
alter type public.notification_kind add value if not exists 'streak';
alter type public.notification_kind add value if not exists 'neebo_hour';

-- ---------------------------------------------------------------------------
-- Time helpers (Lagos is UTC+1 all year)
-- ---------------------------------------------------------------------------

create or replace function public.lagos_day(at_time timestamptz default now())
returns date
language sql stable
as $$ select (at_time at time zone 'Africa/Lagos')::date $$;

-- When a give posted at at_time should appear: now if it's Neebo Hour, else the next 7pm.
create or replace function public.next_neebo_hour(at_time timestamptz default now())
returns timestamptz
language sql stable
as $$
  select case
    when (at_time at time zone 'Africa/Lagos')::time >= time '19:00'
     and (at_time at time zone 'Africa/Lagos')::time < time '20:00' then at_time
    when (at_time at time zone 'Africa/Lagos')::time < time '19:00'
      then (public.lagos_day(at_time) + time '19:00') at time zone 'Africa/Lagos'
    else (public.lagos_day(at_time) + 1 + time '19:00') at time zone 'Africa/Lagos'
  end
$$;

-- ---------------------------------------------------------------------------
-- Profile columns. People may edit their own profile, but never these.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column current_streak integer not null default 0,
  add column longest_streak integer not null default 0,
  add column last_active_day date,
  add column points integer not null default 0;

revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url, roles, trades, interests, area_name, approx_lat, approx_lng,
              notify_push, notify_email, onboarded)
  on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Neebo Hour drops
-- ---------------------------------------------------------------------------

alter table public.posts
  add column neebo_hour boolean not null default false,
  add column visible_from timestamptz not null default now();

-- The server decides when a post appears; the app only says whether it's a Neebo Hour drop.
create or replace function public.set_visible_from()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    new.neebo_hour := old.neebo_hour;
    new.visible_from := old.visible_from;
    return new;
  end if;
  new.neebo_hour := new.neebo_hour and new.kind = 'give';
  new.visible_from := case when new.neebo_hour then public.next_neebo_hour(now()) else now() end;
  return new;
end;
$$;

create trigger posts_set_visible_from
  before insert or update on public.posts
  for each row execute function public.set_visible_from();

-- Nobody but the author sees a post before it drops.
create or replace function public.can_see_post(p public.posts)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select
    p.author_id = auth.uid()
    or (
      p.visible_from <= now()
      and (
        p.audience = 'nearby'
        or (p.audience = 'private' and p.recipient_id = auth.uid())
        or (p.audience = 'block' and exists (
          select 1 from public.block_members m where m.block_id = p.block_id and m.user_id = auth.uid()
        ))
      )
    )
$$;

drop function public.feed(double precision, double precision, double precision, public.post_kind, uuid, integer);

create function public.feed(
  my_lat double precision default null,
  my_lng double precision default null,
  radius_km double precision default 10,
  only_kind public.post_kind default null,
  only_block uuid default null,
  max_rows integer default 50
)
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  kind public.post_kind,
  category text,
  title text,
  body text,
  photo_url text,
  audience public.post_audience,
  block_id uuid,
  block_name text,
  area_name text,
  distance_km double precision,
  status public.post_status,
  response_count bigint,
  neebo_hour boolean,
  visible_from timestamptz,
  created_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select
    p.id, p.author_id, pr.display_name, p.kind, p.category, p.title, p.body, p.photo_url,
    p.audience, p.block_id, b.name, p.area_name,
    public.distance_km(public.coarsen(my_lat), public.coarsen(my_lng), p.approx_lat, p.approx_lng),
    p.status,
    (select count(*) from public.responses r where r.post_id = p.id),
    p.neebo_hour, p.visible_from, p.created_at
  from public.posts p
  join public.profiles pr on pr.id = p.author_id
  left join public.blocks b on b.id = p.block_id
  where p.status <> 'closed'
    and (p.visible_from <= now() or p.author_id = auth.uid())
    and (only_kind is null or p.kind = only_kind)
    and (only_block is null or p.block_id = only_block)
    and (
      p.audience <> 'nearby'
      or p.author_id = auth.uid()
      or my_lat is null
      or public.distance_km(my_lat, my_lng, p.approx_lat, p.approx_lng) <= radius_km
    )
  order by greatest(p.visible_from, p.created_at) desc
  limit least(max_rows, 100)
$$;

grant execute on function public.feed(double precision, double precision, double precision, public.post_kind, uuid, integer) to authenticated;

-- How many drops are waiting for the next Neebo Hour near me or in my Blocks. A count only:
-- the items themselves stay hidden until 7pm.
create or replace function public.neebo_hour_upcoming(my_lat double precision default null, my_lng double precision default null)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
  from public.posts p
  where p.neebo_hour and p.visible_from > now() and p.status = 'open'
    and p.author_id <> auth.uid()
    and (
      (p.audience = 'block' and exists (
        select 1 from public.block_members m where m.block_id = p.block_id and m.user_id = auth.uid()))
      or (p.audience = 'nearby' and public.distance_km(my_lat, my_lng, p.approx_lat, p.approx_lng) <= 10)
    )
$$;

revoke execute on function public.neebo_hour_upcoming(double precision, double precision) from public, anon;
grant execute on function public.neebo_hour_upcoming(double precision, double precision) to authenticated;

-- ---------------------------------------------------------------------------
-- Neebo Points
-- ---------------------------------------------------------------------------

create table public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null,
  reason text not null,
  -- What earned it (a response id, a date for streaks). One award per user, reason and ref.
  ref text not null,
  -- The other person in the exchange, for the once-a-day-per-pair cap.
  counterpart_id uuid references public.profiles (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, reason, ref)
);

create index points_ledger_user_idx on public.points_ledger (user_id, created_at desc);

alter table public.points_ledger enable row level security;
create policy "see your own points history" on public.points_ledger
  for select to authenticated using (user_id = auth.uid());

create or replace function public.award_points(
  earner uuid, amount integer, reason text, ref text,
  counterpart uuid default null, note text default null
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  inserted uuid;
begin
  if counterpart is not null and exists (
    select 1 from public.points_ledger l
    where l.user_id = earner and l.counterpart_id = counterpart and l.created_at > now() - interval '24 hours'
  ) then
    return false;
  end if;

  insert into public.points_ledger (user_id, amount, reason, ref, counterpart_id, note)
  values (earner, amount, reason, ref, counterpart, note)
  on conflict do nothing
  returning id into inserted;

  if inserted is null then
    return false;
  end if;

  update public.profiles set points = points + amount where id = earner;

  insert into public.notifications (user_id, kind, title, body, url, actor_id)
  values (earner, 'reward', '+' || amount || ' Neebo Points', note, '/me', counterpart);
  return true;
end;
$$;

revoke execute on function public.award_points(uuid, integer, text, text, uuid, text) from public, anon, authenticated;

-- Completed help earns points: the helper on an Ask, the giver on a Give.
create or replace function public.award_on_chosen()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  p public.posts;
  other_name text;
begin
  if new.status <> 'chosen' or old.status = 'chosen' then
    return new;
  end if;
  select * into p from public.posts where id = new.post_id;

  if p.kind = 'ask' then
    select coalesce(display_name, 'a neebo') into other_name from public.profiles where id = p.author_id;
    perform public.award_points(new.responder_id, 20, 'helped', new.id::text, p.author_id,
      'For neebing ' || other_name || ': ' || public.clip(p.title, 60));
  else
    select coalesce(display_name, 'a neebo') into other_name from public.profiles where id = new.responder_id;
    perform public.award_points(p.author_id, 20, 'gave', new.id::text, new.responder_id,
      'For passing on ' || public.clip(p.title, 60) || ' to ' || other_name);
  end if;
  return new;
end;
$$;

create trigger responses_award_on_chosen
  after update of status on public.responses
  for each row execute function public.award_on_chosen();

-- ---------------------------------------------------------------------------
-- Streaks
-- ---------------------------------------------------------------------------

create or replace function public.streak_bonus(days integer)
returns integer
language sql immutable
as $$
  select case days when 3 then 5 when 7 then 15 when 14 then 30 when 30 then 75 when 60 then 150 when 100 then 300 else 0 end
$$;

create or replace function public.record_activity(who uuid, at_time timestamptz default now())
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  today date := public.lagos_day(at_time);
  last_day date;
  streak integer;
  bonus integer;
begin
  select last_active_day, current_streak into last_day, streak from public.profiles where id = who for update;
  if last_day is not null and last_day >= today then
    return;
  end if;
  streak := case when last_day = today - 1 then streak + 1 else 1 end;
  update public.profiles
    set current_streak = streak, longest_streak = greatest(longest_streak, streak), last_active_day = today
    where id = who;

  bonus := public.streak_bonus(streak);
  if bonus > 0 then
    perform public.award_points(who, bonus, 'streak', streak || ':' || today, null,
      'For a ' || streak || '-day streak. Keep it going!');
  end if;
end;
$$;

revoke execute on function public.record_activity(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.activity_from_post()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.record_activity(new.author_id);
  return new;
end;
$$;

create trigger posts_record_activity
  after insert on public.posts
  for each row execute function public.activity_from_post();

create or replace function public.activity_from_response()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.record_activity(new.responder_id);
  return new;
end;
$$;

create trigger responses_record_activity
  after insert on public.responses
  for each row execute function public.activity_from_response();

-- ---------------------------------------------------------------------------
-- Block leaderboard: who earned the most points this month
-- ---------------------------------------------------------------------------

create or replace function public.block_leaderboard(target_block uuid)
returns table (user_id uuid, display_name text, points bigint, current_streak integer)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, pr.display_name, sum(l.amount), pr.current_streak
  from public.block_members m
  join public.profiles pr on pr.id = m.user_id
  join public.points_ledger l on l.user_id = m.user_id
    and l.created_at >= (date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos')
  where m.block_id = target_block
    and public.is_block_member(target_block)
  group by m.user_id, pr.display_name, pr.current_streak
  order by sum(l.amount) desc, pr.display_name
  limit 10
$$;

revoke execute on function public.block_leaderboard(uuid) from public, anon;
grant execute on function public.block_leaderboard(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Evening alerts (run by pg_cron; at_time is a parameter so they can be tested)
-- ---------------------------------------------------------------------------

-- 6pm: "Keep your 5-day streak going". Only people who were active yesterday but not yet today.
create or replace function public.send_streak_reminders(at_time timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  today date := public.lagos_day(at_time);
  sent integer;
begin
  insert into public.notifications (user_id, kind, title, body, url)
  select pr.id, 'streak',
         'Keep your ' || pr.current_streak || '-day streak going',
         'Ask, give or help a neebo today.',
         '/'
  from public.profiles pr
  where pr.current_streak >= 2
    and pr.last_active_day = today - 1
    and not exists (
      select 1 from public.notifications n
      where n.user_id = pr.id and n.kind = 'streak' and public.lagos_day(n.created_at) = today
    );
  get diagnostics sent = row_count;
  return sent;
end;
$$;

-- 7pm: "It's Neebo Hour: 4 free items just dropped near you."
create or replace function public.announce_neebo_hour(at_time timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  drop_time timestamptz := (public.lagos_day(at_time) + time '19:00') at time zone 'Africa/Lagos';
  sent integer;
begin
  insert into public.notifications (user_id, kind, title, body, url)
  select pr.id, 'neebo_hour', 'It''s Neebo Hour',
         drops.n || case when drops.n = 1 then ' free item just dropped' else ' free items just dropped' end
           || ' near you. First come, first neebed!',
         '/'
  from public.profiles pr
  cross join lateral (
    select count(*) as n
    from public.posts p
    where p.neebo_hour and p.visible_from = drop_time and p.status = 'open'
      and p.author_id <> pr.id
      and (
        (p.audience = 'block' and exists (
          select 1 from public.block_members m where m.block_id = p.block_id and m.user_id = pr.id))
        or (p.audience = 'nearby' and public.distance_km(pr.approx_lat, pr.approx_lng, p.approx_lat, p.approx_lng) <= 10)
      )
  ) drops
  where pr.onboarded
    and drops.n > 0
    and not exists (
      select 1 from public.notifications n
      where n.user_id = pr.id and n.kind = 'neebo_hour' and public.lagos_day(n.created_at) = public.lagos_day(at_time)
    );
  get diagnostics sent = row_count;
  return sent;
end;
$$;

revoke execute on function public.send_streak_reminders(timestamptz) from public, anon, authenticated;
revoke execute on function public.announce_neebo_hour(timestamptz) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- Times are UTC: 17:00 UTC = 6pm Lagos, 18:00 UTC = 7pm Lagos.
    perform cron.schedule('neebo-streak-reminders', '0 17 * * *', 'select public.send_streak_reminders()');
    perform cron.schedule('neebo-hour', '0 18 * * *', 'select public.announce_neebo_hour()');
  end if;
end;
$$;
