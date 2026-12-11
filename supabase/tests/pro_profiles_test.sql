-- Behaviour tests for pro profiles and reviews. Any failed check raises.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Ada: plumber in Yaba. Bola: customer in Yaba. Chidi: a stranger in Lekki.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c');
update public.profiles set display_name = 'Ada',   approx_lat = 6.51, approx_lng = 3.38, area_name = 'Yaba', trades = '{Plumbing}' where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Bola',  approx_lat = 6.52, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set display_name = 'Chidi', approx_lat = 6.44, approx_lng = 3.54 where id = '00000000-0000-0000-0000-00000000000c';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.pro_profiles (user_id, business_name, trade, bio, association)
  values (auth.uid(), 'Ada Fixes', 'Plumbing', 'Leaks, pipes, water heaters.', 'Yaba Artisans Association');
-- A pro can't confirm their own association or set their own rating.
do $$ begin
  begin
    update public.pro_profiles set association_confirmed = true where user_id = auth.uid();
    raise exception 'FAIL: self-confirmed association';
  exception when insufficient_privilege then null; end;
  begin
    update public.pro_profiles set rating_avg = 5, rating_count = 100 where user_id = auth.uid();
    raise exception 'FAIL: set own rating';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.pro_profiles (user_id, trade) values ('00000000-0000-0000-0000-00000000000c', 'Law');
    raise exception 'FAIL: created a profile for someone else';
  exception when insufficient_privilege then null; end;
end $$;

-- Find pros: Bola nearby finds Ada; filtering by another trade finds nobody.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.find_pros('Plumbing', 6.52, 3.38)) = 1, 'nearby plumber found';
  assert (select round(distance_km::numeric) from public.find_pros('Plumbing', 6.52, 3.38)) = 1, 'about 1 km';
  assert (select count(*) from public.find_pros('Law', 6.52, 3.38)) = 0, 'trade filter';
  -- Typed searches match the trade, business name, services or bio, ignoring case.
  assert (select count(*) from public.find_pros(null, 6.52, 3.38, 20, 'plumb')) = 1, 'search by trade';
  assert (select count(*) from public.find_pros(null, 6.52, 3.38, 20, 'WATER HEATER')) = 1, 'search by bio';
  assert (select count(*) from public.find_pros(null, 6.52, 3.38, 20, 'ada fixes')) = 1, 'search by business name';
  assert (select count(*) from public.find_pros(null, 6.52, 3.38, 20, 'photographer')) = 0, 'no match';
  assert (select count(*) from public.find_pros(null, 6.52, 3.38, 20, '%')) = 0, '% is literal';
  assert (select count(*) from public.find_pros(null, 6.52, 3.38, 20, '  ')) = 1, 'blank search shows everyone';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.find_pros('Plumbing', 6.44, 3.54, 10)) = 0, 'too far within 10 km';
end $$;

-- Anyone can message a pro directly; strangers who aren't pros can't be messaged out of the blue.
select public.start_chat('00000000-0000-0000-0000-00000000000a') as convo1 \gset
select public.start_chat('00000000-0000-0000-0000-00000000000a') = :'convo1' as same \gset
\if :same
\else
  select 1/0;
\endif
do $$ begin
  begin
    perform public.start_chat('00000000-0000-0000-0000-00000000000b');
    raise exception 'FAIL: messaged a stranger';
  exception when raise_exception then
    if sqlerrm <> 'cannot_start_chat' then raise; end if;
  end;
end $$;

-- Reviews need a completed job.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.posts (id, kind, category, trade, title, audience, approx_lat, approx_lng)
  values ('20000000-0000-0000-0000-000000000001', 'ask', 'service', 'Plumbing', 'Leaking kitchen tap', 'nearby', 6.52, 3.38);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.respond_to_post('20000000-0000-0000-0000-000000000001', 'I can come at 5');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  begin
    perform public.review_pro((select id from public.responses limit 1), 5, 'Great');
    raise exception 'FAIL: reviewed before choosing';
  exception when raise_exception then
    if sqlerrm <> 'job_not_done' then raise; end if;
  end;
  begin
    insert into public.reviews (pro_id, reviewer_id, response_id, rating) select responder_id, auth.uid(), id, 5 from public.responses;
    raise exception 'FAIL: inserted a review directly';
  exception when insufficient_privilege then null; end;
end $$;
select public.choose_response((select id from public.responses limit 1));
select public.review_pro((select id from public.responses limit 1), 4, 'Fixed it fast');
select public.review_pro((select id from public.responses limit 1), 5, 'Fixed it fast, and tidy');  -- update, not a second review

-- The pro can't review themselves through someone else's job; strangers can't review at all.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  begin
    perform public.review_pro((select id from public.responses limit 1), 1, 'bad');
    raise exception 'FAIL: stranger reviewed';
  exception when raise_exception then
    if sqlerrm <> 'not_your_job' then raise; end if;
  end;
end $$;
reset role;

do $$ begin
  assert (select rating_count from public.pro_profiles) = 1, 'one review per job';
  assert (select rating_avg from public.pro_profiles) = 5.0, 'updated rating';
  assert (select jobs_done from public.pro_profiles) = 1, 'job counted';
end $$;

-- Changing the association name clears confirmation (the team confirms by service role).
update public.pro_profiles set association_confirmed = true;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.pro_profiles set association = 'Lagos Plumbers Guild' where user_id = auth.uid();
reset role;
do $$ begin
  assert (select not association_confirmed from public.pro_profiles), 'renamed association needs confirming again';
end $$;

\echo 'ALL PRO PROFILE TESTS PASSED'
