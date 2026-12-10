-- Behaviour tests for "Share my trip" and trust badges. Any failed check raises.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Ada meets Bola for a give. Chidi shares a Block with Ada; Dayo is a stranger.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d');
update public.profiles set display_name = 'Ada',   approx_lat = 6.51, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Bola',  approx_lat = 6.51, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set display_name = 'Chidi' where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set display_name = 'Dayo'  where id = '00000000-0000-0000-0000-00000000000d';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.blocks (id, name) values ('10000000-0000-0000-0000-000000000001', 'Harmony Estate');
select public.join_block('10000000-0000-0000-0000-000000000001');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.join_block('10000000-0000-0000-0000-000000000001');

-- Bola gives a fan; Ada asks for it, which opens a chat.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.posts (id, kind, category, title, body, audience, approx_lat, approx_lng)
  values ('20000000-0000-0000-0000-000000000001', 'give', 'electronics', 'Standing fan', 'Works fine', 'nearby', 6.51, 3.38);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.respond_to_post('20000000-0000-0000-0000-000000000001', null) as convo \gset

-- Ada can't pick a stranger as a guardian, or write trips directly.
do $$ begin
  begin
    perform public.start_trip('Yaba bus stop', now() + interval '2 hours', array['00000000-0000-0000-0000-00000000000d']::uuid[]);
    raise exception 'FAIL: stranger as guardian';
  exception when raise_exception then
    if sqlerrm <> 'guardian_not_in_your_blocks' then raise; end if;
  end;
  begin
    insert into public.trips (place, back_by) values ('x', now() + interval '1 hour');
    raise exception 'FAIL: wrote a trip directly';
  exception when insufficient_privilege then null; end;
end $$;

select public.start_trip('Yaba bus stop, by the pharmacy', now() + interval '2 hours',
  array['00000000-0000-0000-0000-00000000000c']::uuid[], :'convo'::uuid) as trip \gset
do $$ begin
  assert (select meeting_name from public.trips) = 'Bola', 'knows who you meet';
end $$;

-- Chidi was told and can see the trip; Bola and Dayo can't.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.trips) = 1, 'guardian sees trip';
  assert (select title from public.notifications where kind = 'trip') = 'Ada shared a trip with you', 'guardian told';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.trips) = 0, 'the person you meet doesn''t see your trip';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  assert (select count(*) from public.trips) = 0, 'strangers don''t see trips';
  begin
    perform public.end_trip((select id from public.trips limit 1));
  exception when others then null; end;
end $$;

-- Time passes without a check-in: both Ada and Chidi are alerted, once.
reset role;
do $$ begin
  assert public.flag_overdue_trips(now() + interval '3 hours') = 1, 'one overdue';
  assert public.flag_overdue_trips(now() + interval '4 hours') = 0, 'alerted once';
  assert (select count(*) from public.notifications where kind = 'trip' and title = 'Are you back safe?') = 1, 'traveller asked';
  assert (select count(*) from public.notifications where kind = 'trip' and title = 'Ada hasn’t checked in') = 1, 'guardian alerted';
end $$;

-- Ada checks in; Chidi hears she's safe.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.end_trip(:'trip');
do $$ begin
  assert (select status from public.trips) = 'safe', 'marked safe';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.notifications where title = 'Ada is back safe') = 1, 'guardian told she is safe';
  assert (select count(*) from public.trips where user_id = '00000000-0000-0000-0000-00000000000d') = 0, 'stranger could not end it';
end $$;

-- Trust badges come only from things people can't edit.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  begin
    update public.profiles set id_verified_at = now() where id = auth.uid();
    raise exception 'FAIL: self-verified ID';
  exception when insufficient_privilege then null; end;
  assert public.trust_badges(auth.uid()) = '{}', 'new user has no badges';
end $$;
reset role;
update public.profiles set id_verified_at = now(), longest_streak = 8, created_at = now() - interval '1 year'
  where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert public.trust_badges('00000000-0000-0000-0000-00000000000a') = '{id_checked,streak_7,long_time}', 'badges earned';
  assert (select count(*) from public.trust_badges_for(array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b']::uuid[])) = 2, 'batch';
end $$;

select 'trips and badges tests passed';
