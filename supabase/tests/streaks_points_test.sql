-- Behaviour tests for streaks, Neebo Points and Neebo Hour. Any failed check raises.
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c');
update public.profiles set display_name = 'Ada',   approx_lat = 6.51, approx_lng = 3.38, onboarded = true where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Bola',  approx_lat = 6.52, approx_lng = 3.38, onboarded = true where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set display_name = 'Chidi', approx_lat = 6.44, approx_lng = 3.54, onboarded = true where id = '00000000-0000-0000-0000-00000000000c';

-- ---- Neebo Hour timing (Lagos = UTC+1)
do $$ begin
  assert public.next_neebo_hour('2026-12-10 09:00+01') = '2026-12-10 19:00+01', 'morning post waits for 7pm';
  assert public.next_neebo_hour('2026-12-10 19:30+01') = '2026-12-10 19:30+01', 'during Neebo Hour it drops now';
  assert public.next_neebo_hour('2026-12-10 21:00+01') = '2026-12-11 19:00+01', 'late post waits for tomorrow';
  assert public.next_neebo_hour('2026-12-10 23:30+00') = '2026-12-11 19:00+01', '00:30 Lagos is the next day';
  assert public.lagos_day('2026-12-10 23:30+00') = '2026-12-11', 'Lagos day';
end $$;

-- ---- Streaks
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.posts (id, kind, category, title, audience, approx_lat, approx_lng)
  values ('20000000-0000-0000-0000-000000000001', 'ask', 'item', 'Need a ladder for an hour', 'nearby', 6.52, 3.38);
-- People can't award themselves.
do $$ begin
  begin
    update public.profiles set points = 9999, current_streak = 99 where id = auth.uid();
    raise exception 'FAIL: edited own points';
  exception when insufficient_privilege then null; end;
  begin
    perform public.award_points(auth.uid(), 1000, 'cheat', 'x');
    raise exception 'FAIL: called award_points';
  exception when insufficient_privilege then null; end;
  begin
    perform public.record_activity(auth.uid(), now() + interval '1 day');
    raise exception 'FAIL: called record_activity';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select current_streak from public.profiles where display_name = 'Bola') = 1, 'first day of streak';
end $$;

-- Same day again: no change. Next day: 2. Third day: 3 and a +5 bonus. Missing a day resets to 1.
select public.record_activity('00000000-0000-0000-0000-00000000000b', now());
select public.record_activity('00000000-0000-0000-0000-00000000000b', now() + interval '1 day');
select public.record_activity('00000000-0000-0000-0000-00000000000b', now() + interval '2 days');
do $$ begin
  assert (select current_streak from public.profiles where display_name = 'Bola') = 3, 'three days';
  assert (select points from public.profiles where display_name = 'Bola') = 5, '3-day bonus';
  assert (select count(*) from public.notifications n join public.profiles p on p.id = n.user_id
          where p.display_name = 'Bola' and n.kind = 'reward') = 1, 'bonus notified';
end $$;
select public.record_activity('00000000-0000-0000-0000-00000000000b', now() + interval '4 days');
do $$ begin
  assert (select current_streak from public.profiles where display_name = 'Bola') = 1, 'streak reset after a missed day';
  assert (select longest_streak from public.profiles where display_name = 'Bola') = 3, 'longest kept';
end $$;

-- ---- Points for completed help, with the once-a-day-per-pair cap
update public.profiles set current_streak = 0, last_active_day = null, points = 0;
delete from public.points_ledger;
delete from public.notifications;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.respond_to_post('20000000-0000-0000-0000-000000000001', null);
reset role;
do $$ begin
  assert (select current_streak from public.profiles where display_name = 'Ada') = 1, 'responding counts for streak';
  assert (select points from public.profiles where display_name = 'Ada') = 0, 'responding alone earns nothing';
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.choose_response((select id from public.responses where post_id = '20000000-0000-0000-0000-000000000001'));
-- Bola asks again and picks Ada again the same day: no second award.
insert into public.posts (id, kind, category, title, audience, approx_lat, approx_lng)
  values ('20000000-0000-0000-0000-000000000002', 'ask', 'item', 'And a drill?', 'nearby', 6.52, 3.38);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.respond_to_post('20000000-0000-0000-0000-000000000002', null);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.choose_response((select id from public.responses where post_id = '20000000-0000-0000-0000-000000000002'));
reset role;
do $$ begin
  assert (select points from public.profiles where display_name = 'Ada') = 20, 'helper earns 20 once per pair per day';
  assert (select body from public.notifications where kind = 'reward') = 'For neebing Bola: Need a ladder for an hour', 'reward note';
end $$;

-- Giving: the giver earns.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.posts (id, kind, category, title, body, audience, approx_lat, approx_lng)
  values ('20000000-0000-0000-0000-000000000003', 'give', 'books', 'Old novels', 'Free', 'nearby', 6.51, 3.38);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.respond_to_post('20000000-0000-0000-0000-000000000003', null);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.choose_response((select id from public.responses where post_id = '20000000-0000-0000-0000-000000000003'));
-- Ada can see her own ledger only.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.points_ledger) = 1, 'Ada sees only her ledger';
end $$;
reset role;
do $$ begin
  assert (select points from public.profiles where display_name = 'Chidi') = 20, 'giver earns 20';
end $$;

-- ---- Neebo Hour: held gives are hidden until they drop.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.posts (id, kind, category, title, body, audience, approx_lat, approx_lng, neebo_hour)
  values ('20000000-0000-0000-0000-000000000004', 'give', 'electronics', 'Standing fan', 'Works fine', 'nearby', 6.51, 3.38, true);
-- An ask can't be a Neebo Hour drop, and nobody can change when a post appears.
insert into public.posts (id, kind, category, title, audience, neebo_hour) values ('20000000-0000-0000-0000-000000000005', 'ask', 'item', 'Asks drop now', 'nearby', true);
do $$ begin
  begin
    update public.posts set visible_from = now() - interval '1 day' where id = '20000000-0000-0000-0000-000000000004';
    raise exception 'FAIL: changed visible_from';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select not neebo_hour from public.posts where id = '20000000-0000-0000-0000-000000000005'), 'asks are never held';
  assert (select visible_from from public.posts where id = '20000000-0000-0000-0000-000000000004') = public.next_neebo_hour(
    (select created_at from public.posts where id = '20000000-0000-0000-0000-000000000004')), 'drop time is set by the server';
end $$;

-- Make the fan a pending drop for later today, as superuser, to test both sides of 7pm.
alter table public.posts disable trigger posts_set_visible_from;
update public.posts set visible_from = now() + interval '1 hour' where id = '20000000-0000-0000-0000-000000000004';
alter table public.posts enable trigger posts_set_visible_from;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert not exists (select 1 from public.posts where id = '20000000-0000-0000-0000-000000000004'), 'pending drop hidden';
  assert not exists (select 1 from public.feed(6.51, 3.38) where id = '20000000-0000-0000-0000-000000000004'), 'not in feed';
  assert public.neebo_hour_upcoming(6.51, 3.38) = 1, 'but counted as upcoming';
  begin
    perform public.respond_to_post('20000000-0000-0000-0000-000000000004', null);
    raise exception 'FAIL: claimed before the drop';
  exception when raise_exception then
    if sqlerrm <> 'post_not_found' then raise; end if;
  end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert exists (select 1 from public.feed(6.51, 3.38) where id = '20000000-0000-0000-0000-000000000004'), 'author sees own pending drop';
end $$;
reset role;

-- At 7pm the drop appears and neighbours nearby (not far-away Chidi's own, not people 20 km off) are told.
alter table public.posts disable trigger posts_set_visible_from;
update public.posts set visible_from = (public.lagos_day() + time '19:00') at time zone 'Africa/Lagos'
  where id = '20000000-0000-0000-0000-000000000004';
alter table public.posts enable trigger posts_set_visible_from;
do $$
declare
  seven_pm timestamptz := (public.lagos_day() + time '19:00') at time zone 'Africa/Lagos';
begin
  delete from public.notifications;
  assert public.announce_neebo_hour(seven_pm) = 2, 'Ada and Bola told about the drop';
  assert public.announce_neebo_hour(seven_pm) = 0, 'only once a day';
  assert (select body from public.notifications where kind = 'neebo_hour' limit 1)
    = '1 free item just dropped near you. First come, first neebed!', 'neebo hour text';
  assert not exists (select 1 from public.notifications n join public.profiles p on p.id = n.user_id
                     where p.display_name = 'Chidi' and n.kind = 'neebo_hour'), 'giver not told about own drop';
end $$;

-- ---- 6pm streak reminder: only people active yesterday and not yet today, once.
update public.profiles set current_streak = 4, last_active_day = public.lagos_day() - 1 where display_name = 'Ada';
update public.profiles set current_streak = 4, last_active_day = public.lagos_day()     where display_name = 'Bola';
update public.profiles set current_streak = 1, last_active_day = public.lagos_day() - 1 where display_name = 'Chidi';
do $$ begin
  assert public.send_streak_reminders() = 1, 'only Ada needs a reminder';
  assert public.send_streak_reminders() = 0, 'once a day';
  assert (select title from public.notifications where kind = 'streak') = 'Keep your 4-day streak going', 'streak text';
end $$;

-- ---- Block leaderboard
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.blocks (id, name) values ('10000000-0000-0000-0000-000000000001', 'Harmony Estate');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.join_block('10000000-0000-0000-0000-000000000001');
do $$ begin
  assert (select count(*) from public.block_leaderboard('10000000-0000-0000-0000-000000000001')) = 2, 'two members with points';
  assert (select display_name from public.block_leaderboard('10000000-0000-0000-0000-000000000001') limit 1) in ('Ada', 'Chidi'), 'ranked';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.block_leaderboard('10000000-0000-0000-0000-000000000001')) = 0, 'non-members see nothing';
end $$;
reset role;

\echo 'ALL STREAK AND POINTS TESTS PASSED'
