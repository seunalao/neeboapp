-- Behaviour tests for notifications. Any failed check raises and stops the run.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Ada (Yaba, plumber), Bola (Yaba), Chidi (Lekki, plumber, 20 km away), Dayo (Yaba, electrician)
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d');
update public.profiles set display_name = 'Ada',   approx_lat = 6.51, approx_lng = 3.38, trades = '{Plumbing}'    where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Bola',  approx_lat = 6.52, approx_lng = 3.38                          where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set display_name = 'Chidi', approx_lat = 6.44, approx_lng = 3.54, trades = '{Plumbing}'    where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set display_name = 'Dayo',  approx_lat = 6.51, approx_lng = 3.39, trades = '{Electrical}'  where id = '00000000-0000-0000-0000-00000000000d';

create function pg_temp.count_for(name text, k public.notification_kind) returns bigint language sql as $$
  select count(*) from public.notifications n join public.profiles p on p.id = n.user_id
  where p.display_name = name and n.kind = k
$$;

set role authenticated;

-- Bola asks nearby for a plumber: Ada (1 km) is alerted; Chidi (20 km) and Dayo (electrician) are not.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.posts (id, kind, category, trade, title, audience, approx_lat, approx_lng, area_name)
  values ('20000000-0000-0000-0000-000000000001', 'ask', 'service', 'Plumbing', 'Kitchen sink is leaking', 'nearby', 6.52, 3.38, 'Yaba');

reset role;
do $$ begin
  assert pg_temp.count_for('Ada', 'new_ask') = 1, 'nearby plumber alerted';
  assert pg_temp.count_for('Chidi', 'new_ask') = 0, 'far plumber not alerted';
  assert pg_temp.count_for('Dayo', 'new_ask') = 0, 'other trade not alerted';
  assert pg_temp.count_for('Bola', 'new_ask') = 0, 'author not alerted';
  assert (select title from public.notifications where kind = 'new_ask') = 'Someone nearby needs plumbing', 'title';
end $$;

-- Ada responds: Bola gets one "Ada can help" alert, not an extra message alert.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.respond_to_post('20000000-0000-0000-0000-000000000001', 'I can come this evening') as convo \gset
reset role;
do $$ begin
  assert pg_temp.count_for('Bola', 'response') = 1, 'poster told about response';
  assert pg_temp.count_for('Bola', 'message') = 0, 'no duplicate message alert';
  assert (select title from public.notifications where kind = 'response') = 'Ada can help', 'response title';
end $$;

-- Bola replies: Ada gets a message alert that opens the chat.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.messages (conversation_id, body) values (:'convo', 'Great, 6pm works');
reset role;
do $$ begin
  assert pg_temp.count_for('Ada', 'message') = 1, 'message alert';
  assert (select url from public.notifications where kind = 'message') like '/chat/%', 'message opens chat';
end $$;

-- Bola chooses Ada: Ada is told, once.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.choose_response((select id from public.responses limit 1));
reset role;
do $$ begin
  assert pg_temp.count_for('Ada', 'chosen') = 1, 'chosen alert';
  assert (select title from public.notifications where kind = 'chosen') = 'Bola is going with you', 'chosen title';
  assert pg_temp.count_for('Ada', 'message') = 1, 'system notice does not add a message alert';
end $$;

-- Block ask reaches the other members only; a private ask reaches only its recipient.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.blocks (id, name, is_public) values ('10000000-0000-0000-0000-000000000001', 'Harmony Estate', true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select public.join_block('10000000-0000-0000-0000-000000000001');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.posts (kind, category, title, audience, block_id) values ('ask', 'item', 'Anyone have a ladder?', 'block', '10000000-0000-0000-0000-000000000001');
insert into public.posts (kind, category, title, audience, recipient_id) values ('ask', 'recommendation', 'Know a good tailor?', 'private', '00000000-0000-0000-0000-00000000000c');
-- Gives don't alert anyone yet.
insert into public.posts (kind, category, title, body, audience, block_id) values ('give', 'books', 'Old novels', 'Free', 'block', '10000000-0000-0000-0000-000000000001');
reset role;
do $$ begin
  assert pg_temp.count_for('Dayo', 'new_ask') = 1, 'block member alerted';
  assert pg_temp.count_for('Ada', 'new_ask') = 1, 'non-member not alerted (still just the plumbing ask)';
  assert pg_temp.count_for('Chidi', 'new_ask') = 1, 'private recipient alerted';
  assert pg_temp.count_for('Bola', 'new_ask') = 0, 'author never alerted';
end $$;

-- Privacy: people see only their own notifications and can only change read_at.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  assert (select count(*) from public.notifications) = 1, 'Dayo sees only his own';
  update public.notifications set read_at = now();
  begin
    update public.notifications set title = 'hacked';
    raise exception 'FAIL: changed a notification title';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.notifications (user_id, kind, title, url) values (auth.uid(), 'message', 'x', '/');
    raise exception 'FAIL: inserted a notification';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.notifications where read_at is not null) = 1, 'only own marked read';
end $$;

-- Push tokens: a device moves to whoever signs in on it; others can't read your tokens.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.register_push_token('ExponentPushToken[device-1]', 'android');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.register_push_token('ExponentPushToken[device-1]', 'android');
do $$ begin
  assert (select count(*) from public.push_tokens) = 1, 'Bola sees the token now on his account';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.push_tokens) = 0, 'Ada no longer receives pushes on that device';
end $$;
reset role;

-- Without pg_net/Vault configured, nothing was dispatched and nothing failed.
do $$ begin
  assert (select count(*) from public.notifications where pushed_at is not null) = 0, 'no push attempted';
end $$;

\echo 'ALL NOTIFICATION TESTS PASSED'
