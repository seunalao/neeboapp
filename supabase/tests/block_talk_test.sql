-- Behaviour tests for Block chat, polls and plans. Any failed check raises.
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c');
update public.profiles set display_name = 'Ada'   where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Bola'  where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set display_name = 'Chidi' where id = '00000000-0000-0000-0000-00000000000c';

set role authenticated;
-- Ada starts the Block (admin); Bola joins. Chidi is an outsider.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.blocks (id, name, is_public) values ('10000000-0000-0000-0000-000000000001', 'Harmony Estate', true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.join_block('10000000-0000-0000-0000-000000000001');

-- Chat
insert into public.block_messages (id, block_id, body) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Good morning, my neebos!');
-- A member can't fake a poll card or post as someone else.
do $$ begin
  begin
    insert into public.block_messages (block_id, body, kind) values ('10000000-0000-0000-0000-000000000001', 'fake', 'poll');
    raise exception 'FAIL: inserted a poll card directly';
  exception when insufficient_privilege or check_violation then null; end;
  begin
    insert into public.block_messages (block_id, body, sender_id) values ('10000000-0000-0000-0000-000000000001', 'hi', '00000000-0000-0000-0000-00000000000a');
    raise exception 'FAIL: posted as Ada';
  exception when insufficient_privilege then null; end;
end $$;

-- Poll
insert into public.polls (id, block_id, question, options)
  values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Should we hire a night guard?', '{Yes,No,"Not sure"}');
do $$ begin
  assert (select count(*) from public.block_messages where kind = 'poll') = 1, 'poll card in chat';
end $$;
select public.vote('40000000-0000-0000-0000-000000000001', 0);
select public.vote('40000000-0000-0000-0000-000000000001', 1);  -- changed mind
do $$ begin
  begin
    perform public.vote('40000000-0000-0000-0000-000000000001', 3);
    raise exception 'FAIL: voted for a missing option';
  exception when raise_exception then
    if sqlerrm <> 'invalid_option' then raise; end if;
  end;
  begin
    insert into public.polls (block_id, question, options) values ('10000000-0000-0000-0000-000000000001', 'One option?', '{Only}');
    raise exception 'FAIL: one-option poll';
  exception when check_violation then null; end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.vote('40000000-0000-0000-0000-000000000001', 1);
do $$ begin
  assert (select votes from public.poll_results('10000000-0000-0000-0000-000000000001') where option_index = 1) = 2, 'two votes for No';
  assert (select count(*) from public.poll_results('10000000-0000-0000-0000-000000000001')) = 1, 'changed vote not double counted';
  assert (select count(*) from public.poll_votes) = 1, 'Ada sees only her own vote';
end $$;

-- Plan
insert into public.plans (id, block_id, title, place, starts_at)
  values ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Estate clean-up', 'Main gate', now() + interval '2 days');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.rsvp('50000000-0000-0000-0000-000000000001', 'going');
select public.rsvp('50000000-0000-0000-0000-000000000001', 'maybe');
do $$ begin
  assert (select status from public.plan_rsvps where user_id = auth.uid()) = 'maybe', 'RSVP changed';
  assert (select count(*) from public.block_messages) = 3, 'chat has message, poll and plan';
end $$;

-- Outsider sees nothing and can't take part.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.block_messages) = 0, 'outsider cannot read chat';
  assert (select count(*) from public.polls) = 0, 'outsider cannot see polls';
  assert (select count(*) from public.plan_rsvps) = 0, 'outsider cannot see RSVPs';
  assert (select count(*) from public.poll_results('10000000-0000-0000-0000-000000000001')) = 0, 'no results for outsider';
  begin
    perform public.vote('40000000-0000-0000-0000-000000000001', 0);
    raise exception 'FAIL: outsider voted';
  exception when raise_exception then
    if sqlerrm <> 'poll_not_found' then raise; end if;
  end;
  begin
    insert into public.block_messages (block_id, body) values ('10000000-0000-0000-0000-000000000001', 'spam');
    raise exception 'FAIL: outsider posted';
  exception when insufficient_privilege then null; end;
end $$;

-- Unread dot, then reading clears it.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select unread from public.block_unread_counts()) = 2, 'Ada has two unread (Bola''s message and poll); her own plan is not unread';
end $$;
update public.block_members set last_read_at = now() + interval '1 second' where user_id = auth.uid();
do $$ begin
  assert not exists (select 1 from public.block_unread_counts()), 'read clears unread';
  -- Only last_read_at can change: no promoting yourself to admin.
  begin
    update public.block_members set role = 'admin' where user_id = auth.uid();
    raise exception 'FAIL: changed role';
  exception when insufficient_privilege then null; end;
end $$;

-- Admin (Ada) can remove Bola's message; Bola can't remove Ada's plan card.
delete from public.block_messages where id = '30000000-0000-0000-0000-000000000001';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
delete from public.block_messages where kind = 'plan';
reset role;
do $$ begin
  assert not exists (select 1 from public.block_messages where id = '30000000-0000-0000-0000-000000000001'), 'admin removed message';
  assert exists (select 1 from public.block_messages where kind = 'plan'), 'member could not remove someone else''s card';
  -- Alerts: Ada about Bola's poll, Bola about Ada's plan. Chat messages don't alert.
  assert (select count(*) from public.notifications where kind = 'block') = 2, 'one alert each for poll and plan';
  assert (select title from public.notifications n join public.profiles p on p.id = n.user_id
          where p.display_name = 'Ada' and n.kind = 'block') = 'New poll in Harmony Estate', 'poll alert';
end $$;

\echo 'ALL BLOCK TALK TESTS PASSED'
