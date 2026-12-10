-- Neebo Stage 1, slice 7: "Share my trip" and trust badges.
--
-- Share my trip: before meeting a neebo, you can tell up to 5 neebos you trust (people who
-- share a Block with you) where you're going, who you're meeting and when you'll be back.
-- If you don't tap "I'm back safe" by then, you and they get an alert. People outside Neebo
-- can be told through the share sheet; that part stays on the phone.
--
-- Trust badges are worked out here, from things people can't edit themselves: completed help,
-- streaks, ratings, a confirmed association and how long they've been on Neebo. An ID check
-- (e.g. NIN) is a hook only: id_verified_at is set by the service role once a provider is
-- connected, and then the badge shows.

alter type public.notification_kind add value if not exists 'trip';

-- ---------------------------------------------------------------------------
-- Trips
-- ---------------------------------------------------------------------------

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  meeting_name text check (char_length(meeting_name) <= 60),
  place text not null check (char_length(trim(place)) between 2 and 160),
  meet_at timestamptz not null default now(),
  back_by timestamptz not null,
  status text not null default 'active' check (status in ('active', 'safe', 'overdue', 'cancelled')),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  check (back_by > meet_at),
  check (back_by <= meet_at + interval '24 hours')
);
create index trips_active_idx on public.trips (back_by) where status = 'active';

create table public.trip_guardians (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (trip_id, user_id)
);

alter table public.trips enable row level security;
alter table public.trip_guardians enable row level security;

create or replace function public.is_trip_guardian(target_trip uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.trip_guardians where trip_id = target_trip and user_id = auth.uid())
$$;

create policy "see your trips and trips you look out for" on public.trips
  for select to authenticated using (user_id = auth.uid() or public.is_trip_guardian(id));
create policy "see who looks out for your trip" on public.trip_guardians
  for select to authenticated using (
    user_id = auth.uid() or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = auth.uid())
  );
-- Changes go through the functions below.
revoke insert, update, delete on public.trips, public.trip_guardians from authenticated;

create or replace function public.start_trip(
  place text,
  back_by timestamptz,
  guardians uuid[] default '{}',
  conversation uuid default null,
  meet_at timestamptz default now()
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_name text;
  other_name text;
  trip_id uuid;
  g uuid;
begin
  if public.is_suspended(me) then
    raise exception 'account_suspended';
  end if;
  if coalesce(array_length(guardians, 1), 0) > 5 then
    raise exception 'too_many_guardians';
  end if;
  if back_by <= now() then
    raise exception 'back_by_in_past';
  end if;
  if conversation is not null then
    if not exists (select 1 from public.conversation_members where conversation_id = conversation and user_id = me) then
      raise exception 'not_your_chat';
    end if;
    select p.display_name into other_name
    from public.conversation_members m join public.profiles p on p.id = m.user_id
    where m.conversation_id = conversation and m.user_id <> me
    limit 1;
  end if;

  insert into public.trips (user_id, conversation_id, meeting_name, place, meet_at, back_by)
  values (me, conversation, other_name, trim(place), least(meet_at, back_by - interval '1 minute'), back_by)
  returning id into trip_id;

  select coalesce(display_name, 'A neebo') into my_name from public.profiles where id = me;
  foreach g in array coalesce(guardians, '{}') loop
    if g = me then
      continue;
    end if;
    -- You can only ask neebos who share a Block with you.
    if not exists (
      select 1 from public.block_members a join public.block_members b on a.block_id = b.block_id
      where a.user_id = me and b.user_id = g
    ) then
      raise exception 'guardian_not_in_your_blocks';
    end if;
    insert into public.trip_guardians (trip_id, user_id) values (trip_id, g) on conflict do nothing;
    insert into public.notifications (user_id, kind, title, body, url, actor_id)
    values (g, 'trip', my_name || ' shared a trip with you',
            'Going to ' || public.clip(trim(place), 60)
              || coalesce(' to meet ' || other_name, '')
              || '. Back by ' || to_char(back_by at time zone 'Africa/Lagos', 'FMHH12:MIam') || '. We’ll tell you if they don’t check in.',
            '/trip/' || trip_id, me);
  end loop;
  return trip_id;
end;
$$;
grant execute on function public.start_trip(text, timestamptz, uuid[], uuid, timestamptz) to authenticated;

-- "I'm back safe" (or cancel). Guardians hear about it either way.
create or replace function public.end_trip(target_trip uuid, cancelled boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.trips;
  my_name text;
begin
  select * into t from public.trips where id = target_trip and user_id = auth.uid();
  if t.id is null then
    raise exception 'trip_not_found';
  end if;
  if t.status not in ('active', 'overdue') then
    return;
  end if;
  update public.trips set status = case when cancelled then 'cancelled' else 'safe' end, ended_at = now() where id = t.id;
  select coalesce(display_name, 'A neebo') into my_name from public.profiles where id = t.user_id;
  insert into public.notifications (user_id, kind, title, body, url, actor_id)
  select g.user_id, 'trip',
         case when cancelled then my_name || ' cancelled their trip' else my_name || ' is back safe' end,
         case when cancelled then 'No need to look out for them.' else 'Thanks for looking out for your neebo.' end,
         '/trip/' || t.id, t.user_id
  from public.trip_guardians g where g.trip_id = t.id;
end;
$$;
grant execute on function public.end_trip(uuid, boolean) to authenticated;

-- Push the return time back (once you know you'll be late), up to 24 hours from the start.
create or replace function public.extend_trip(target_trip uuid, new_back_by timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.trips
  set back_by = new_back_by, status = 'active'
  where id = target_trip and user_id = auth.uid() and status in ('active', 'overdue') and new_back_by > now();
  if not found then
    raise exception 'trip_not_found';
  end if;
end;
$$;
grant execute on function public.extend_trip(uuid, timestamptz) to authenticated;

-- Run every few minutes: alert the traveller and their guardians when a trip runs late.
create or replace function public.flag_overdue_trips(at_time timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  t record;
  n integer := 0;
begin
  for t in
    update public.trips set status = 'overdue'
    where status = 'active' and back_by < at_time
    returning id, user_id, place, meeting_name
  loop
    n := n + 1;
    insert into public.notifications (user_id, kind, title, body, url)
    values (t.user_id, 'trip', 'Are you back safe?',
            'You said you’d be back by now. Tap “I’m back safe”, or add more time.', '/trip/' || t.id);
    insert into public.notifications (user_id, kind, title, body, url, actor_id)
    select g.user_id, 'trip',
           coalesce(p.display_name, 'Your neebo') || ' hasn’t checked in',
           'They went to ' || public.clip(t.place, 60) || coalesce(' to meet ' || t.meeting_name, '')
             || ' and haven’t said they’re back. Try calling them, or someone near them.',
           '/trip/' || t.id, t.user_id
    from public.trip_guardians g join public.profiles p on p.id = t.user_id
    where g.trip_id = t.id;
  end loop;
  return n;
end;
$$;
revoke execute on function public.flag_overdue_trips(timestamptz) from authenticated, anon;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('neebo-overdue-trips', '*/5 * * * *', 'select public.flag_overdue_trips()');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Trust badges
-- ---------------------------------------------------------------------------

alter table public.profiles add column id_verified_at timestamptz;
-- (Profile updates are limited to listed columns, so nobody can set this themselves.)

create or replace function public.trust_badges(target uuid)
returns text[]
language sql stable security definer set search_path = ''
as $$
  with p as (
    select * from public.profiles where id = target
  ), helped as (
    select count(*) as n from public.responses where responder_id = target and status = 'chosen'
  ), pro as (
    select * from public.pro_profiles where user_id = target
  )
  select array_remove(array[
    case when (select id_verified_at from p) is not null then 'id_checked' end,
    case when (select n from helped) >= 20 then 'super_neebo'
         when (select n from helped) >= 5 then 'helpful_neebo' end,
    case when (select longest_streak from p) >= 30 then 'streak_30'
         when (select longest_streak from p) >= 7 then 'streak_7' end,
    case when exists (select 1 from pro where rating_count >= 5 and rating_avg >= 4.5) then 'top_rated' end,
    case when exists (select 1 from pro where association_confirmed) then 'association' end,
    case when (select created_at from p) < now() - interval '180 days' then 'long_time' end
  ], null)
  from p
$$;
grant execute on function public.trust_badges(uuid) to authenticated;

-- Badges for several people at once (a post's responders, a chat).
create or replace function public.trust_badges_for(targets uuid[])
returns table (user_id uuid, badges text[])
language sql stable security definer set search_path = ''
as $$
  select t, public.trust_badges(t) from unnest(targets[1:50]) as t
$$;
grant execute on function public.trust_badges_for(uuid[]) to authenticated;
