-- Behaviour tests for the core-loop migration. Any failed check raises and stops the run.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Ada (Yaba) and Bola (Yaba, ~1 km away) and Chidi (Lekki, ~20 km away)
insert into auth.users (id, phone) values
  ('00000000-0000-0000-0000-00000000000a', '+2348000000001'),
  ('00000000-0000-0000-0000-00000000000b', '+2348000000002'),
  ('00000000-0000-0000-0000-00000000000c', '+2348000000003');
update public.profiles set display_name = 'Ada', area_name = 'Yaba', approx_lat = 6.51234, approx_lng = 3.37891, onboarded = true where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Bola', area_name = 'Yaba', approx_lat = 6.5200, approx_lng = 3.3800, onboarded = true where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set display_name = 'Chidi', area_name = 'Lekki', approx_lat = 6.4400, approx_lng = 3.5400, onboarded = true where id = '00000000-0000-0000-0000-00000000000c';

do $$ begin
  assert (select approx_lat from public.profiles where display_name = 'Ada') = 6.51, 'location coarsened';
  assert not exists (select 1 from information_schema.columns where table_schema = 'public' and column_name ilike '%phone%'), 'no phone column in public schema';
  -- Numbers typed into Pay are never readable through the API (only the last 4 digits).
  assert not exists (
    select 1 from information_schema.column_privileges
    where table_schema = 'public' and grantee = 'authenticated' and privilege_type = 'SELECT'
      and column_name in ('recipient_number', 'billers_code')
  ), 'pay numbers not readable';
end $$;

-- ---- As Ada
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

insert into public.blocks (id, name, kind, is_public) values ('10000000-0000-0000-0000-000000000001', 'Harmony Estate', 'estate', false);
do $$ begin
  assert (select role from public.block_members where block_id = '10000000-0000-0000-0000-000000000001' and user_id = auth.uid()) = 'admin', 'creator is admin';
end $$;

insert into public.posts (id, kind, category, title, audience, approx_lat, approx_lng, area_name)
  values ('20000000-0000-0000-0000-000000000001', 'ask', 'service', 'Need a reliable electrician this weekend', 'nearby', 6.5123, 3.3789, 'Yaba');
insert into public.posts (id, kind, category, title, body, audience, block_id)
  values ('20000000-0000-0000-0000-000000000002', 'give', 'electronics', 'Standing fan, works fine', 'Pick up at the estate gate', 'block', '10000000-0000-0000-0000-000000000001');

-- Ada cannot post into a Block she is not in, or as someone else.
do $$ begin
  begin
    insert into public.posts (kind, category, title, author_id, audience) values ('ask', 'item', 'Impersonation', '00000000-0000-0000-0000-00000000000b', 'nearby');
    raise exception 'FAIL: posted as someone else';
  exception when insufficient_privilege then null; end;
end $$;

-- ---- As Bola (nearby, not in the Block)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select count(*) from public.feed(6.52, 3.38)) = 1, 'Bola sees only the nearby ask, not the private-block give';
  assert not exists (select 1 from public.blocks where id = '10000000-0000-0000-0000-000000000001'), 'private block hidden';
  assert (select round(distance_km::numeric) from public.feed(6.52, 3.38) limit 1) = 1, 'distance about 1 km';
end $$;

-- Bola can't join a private Block without its code, but can with it.
do $$ begin
  begin
    perform public.join_block('10000000-0000-0000-0000-000000000001');
    raise exception 'FAIL: joined private block without code';
  exception when raise_exception then
    if sqlerrm <> 'block_not_found' then raise; end if;
  end;
end $$;
reset role;
select invite_code as code from public.blocks where id = '10000000-0000-0000-0000-000000000001' \gset
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.join_block(code => :'code');
do $$ begin
  assert (select count(*) from public.feed(6.52, 3.38)) = 2, 'after joining, Bola sees the block give too';
end $$;

-- Bola responds to the Give: a chat opens with a first message.
select public.respond_to_post('20000000-0000-0000-0000-000000000002', null) as convo \gset
do $$ begin
  assert (select count(*) from public.messages) = 1, 'opening message sent';
  assert (select count(*) from public.conversation_members) = 2, 'two members';
end $$;
-- Responding twice reuses the same chat.
select public.respond_to_post('20000000-0000-0000-0000-000000000002', null) = :'convo' as same_convo \gset
\if :same_convo
\else
  \echo 'FAIL: second response opened a new chat'
  select 1/0;
\endif

-- ---- As Chidi (20 km away, not in the Block)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.feed(6.44, 3.54)) = 0, 'Chidi is too far away and not in the block';
  assert (select count(*) from public.messages) = 0, 'Chidi cannot read the chat';
  assert (select count(*) from public.responses) = 0, 'Chidi cannot see responses';
  begin
    perform public.respond_to_post('20000000-0000-0000-0000-000000000002', 'me too');
    raise exception 'FAIL: responded to a post he cannot see';
  exception when raise_exception then
    if sqlerrm <> 'post_not_found' then raise; end if;
  end;
  begin
    insert into public.messages (conversation_id, body) select id, 'hi' from public.conversations;
  end;
  assert (select count(*) from public.messages) = 0, 'Chidi could not inject a message';
end $$;
-- Chidi can't add himself to the chat by rewriting a membership row.
do $$ begin
  begin
    update public.conversation_members set user_id = auth.uid();
    raise exception 'FAIL: membership update allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.conversation_members where user_id = '00000000-0000-0000-0000-00000000000c') = 0, 'membership not hijacked';
end $$;

-- ---- As Bola: Bola can't pick himself.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  begin
    perform public.choose_response((select id from public.responses limit 1));
    raise exception 'FAIL: non-owner chose a response';
  exception when raise_exception then
    if sqlerrm <> 'not_post_owner' then raise; end if;
  end;
end $$;

-- ---- As Ada: she chooses Bola. Post is matched and a system notice lands in the chat.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.choose_response((select id from public.responses limit 1));
do $$ begin
  assert (select status from public.posts where id = '20000000-0000-0000-0000-000000000002') = 'matched', 'give matched';
  assert (select count(*) from public.messages where sender_id is null) = 1, 'system notice posted';
  assert (select status from public.responses limit 1) = 'chosen', 'response chosen';
end $$;

-- Reporters see only their own reports (staff see all: see support_moderation_test.sql).
insert into public.reports (post_id, reason) values ('20000000-0000-0000-0000-000000000001', 'spam');
do $$ begin
  assert (select count(*) from public.reports where reporter_id = auth.uid()) = 1, 'own report visible';
  assert (select count(*) from public.reports where reporter_id <> auth.uid()) = 0, 'others'' reports hidden';
end $$;

-- Free plan Block limit (5).
do $$ begin
  for i in 1..4 loop
    insert into public.blocks (name) values ('Block ' || i);
  end loop;
  begin
    insert into public.blocks (name) values ('Block 6');
    raise exception 'FAIL: joined a 6th block';
  exception when raise_exception then
    if sqlerrm <> 'block_limit_reached' then raise; end if;
  end;
end $$;

reset role;
\echo 'ALL RLS TESTS PASSED'
