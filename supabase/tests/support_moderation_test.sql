-- Behaviour tests for support chat and moderation. Any failed check raises.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Ada: a neebo. Bola: a scammer. Sam: Neebo team. Chidi: another neebo.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000f');
update public.profiles set display_name = 'Ada',  approx_lat = 6.51, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Bola', approx_lat = 6.51, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set display_name = 'Chidi', approx_lat = 6.51, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set display_name = 'Sam' where id = '00000000-0000-0000-0000-00000000000f';
insert into public.staff (user_id) values ('00000000-0000-0000-0000-00000000000f');

set role authenticated;

-- Bola posts a "free" give that asks for cash; Ada reports it.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.posts (id, kind, category, title, body, audience, approx_lat, approx_lng)
  values ('20000000-0000-0000-0000-000000000001', 'give', 'item', 'Free fridge', 'Send ₦5,000 for delivery first', 'nearby', 6.51, 3.38);
-- Nobody can make themselves staff, hide or unhide posts directly, or lift their own suspension.
do $$ begin
  begin
    insert into public.staff (user_id) values (auth.uid());
    raise exception 'FAIL: self-made staff';
  exception when insufficient_privilege then null; end;
  begin
    update public.posts set hidden_at = null where id = '20000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: edited hidden_at';
  exception when insufficient_privilege then null; end;
  begin
    update public.profiles set suspended_until = null where id = auth.uid();
    raise exception 'FAIL: edited own suspension';
  exception when insufficient_privilege then null; end;
  begin
    perform public.suspend_user('00000000-0000-0000-0000-00000000000a', 7, 'revenge');
    raise exception 'FAIL: non-staff suspended someone';
  exception when raise_exception then
    if sqlerrm <> 'staff_only' then raise; end if;
  end;
  assert not public.is_staff(), 'bola is not staff';
end $$;
-- Authors can still edit and close their own posts.
update public.posts set body = 'Free fridge, collect only' where id = '20000000-0000-0000-0000-000000000001';

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.reports (post_id, reason, details)
  values ('20000000-0000-0000-0000-000000000001', 'asked_for_cash', 'Asked me to send money first');
do $$ begin
  begin
    insert into public.reports (post_id, reason, status) values ('20000000-0000-0000-0000-000000000001', 'spam', 'dismissed');
    raise exception 'FAIL: reporter set the status';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.reports) = 1, 'reporter sees their own report';
  begin
    perform * from public.staff_reports();
    raise exception 'FAIL: non-staff read the report queue';
  exception when raise_exception then
    if sqlerrm <> 'staff_only' then raise; end if;
  end;
end $$;

-- Chidi doesn't see other people's reports.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.reports) = 0, 'reports are private';
  assert (select count(*) from public.posts where id = '20000000-0000-0000-0000-000000000001') = 1, 'post visible before review';
end $$;

-- Sam reviews: hides the post and suspends Bola for 7 days.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000f';
do $$
declare
  rep record;
begin
  assert public.is_staff(), 'sam is staff';
  select * into rep from public.staff_reports();
  assert rep.reported_name = 'Bola' and rep.post_title = 'Free fridge', 'queue shows who and what';
  perform public.resolve_report(rep.id, true, 7, 'Asked for cash on a free item');
  assert (select status from public.reports where id = rep.id) = 'actioned', 'report actioned';
  assert (select count(*) from public.staff_reports()) = 0, 'queue empty';
  assert (select count(*) from public.moderation_log) = 3, 'hide, suspend and resolve logged';
  -- Staff can still see the hidden post.
  assert (select count(*) from public.posts where id = '20000000-0000-0000-0000-000000000001') = 1, 'staff see hidden post';
  begin
    perform public.suspend_user(auth.uid(), 1);
    raise exception 'FAIL: staff suspended themselves';
  exception when raise_exception then
    if sqlerrm <> 'cannot_suspend_self' then raise; end if;
  end;
end $$;

-- The post is gone for Chidi, and nobody can respond to it.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.posts where id = '20000000-0000-0000-0000-000000000001') = 0, 'hidden post gone';
  assert (select count(*) from public.feed(6.51, 3.38)) = 0, 'hidden post not in feed';
  begin
    perform public.respond_to_post('20000000-0000-0000-0000-000000000001', null);
    raise exception 'FAIL: responded to hidden post';
  exception when raise_exception then
    if sqlerrm not like 'post_not%' then raise; end if;
  end;
end $$;

-- Bola still sees the post (to know why), is told, and can't post or chat while suspended.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select hidden_reason from public.posts where id = '20000000-0000-0000-0000-000000000001') = 'Asked for cash on a free item', 'author sees reason';
  assert (select count(*) from public.notifications where user_id = auth.uid() and kind = 'support') = 2, 'told about removal and hold';
  assert public.is_suspended(), 'bola suspended';
  begin
    insert into public.posts (kind, category, title, body, audience, approx_lat, approx_lng) values ('give', 'item', 'Another', 'x', 'nearby', 6.51, 3.38);
    raise exception 'FAIL: suspended user posted';
  exception when raise_exception then
    if sqlerrm <> 'account_suspended' then raise; end if;
  end;
end $$;

-- ...but can still talk to support to appeal.
select public.open_support();
insert into public.support_messages (thread_user_id, body) values (auth.uid(), 'I didn’t ask for cash, please check again');
do $$ begin
  begin
    insert into public.support_messages (thread_user_id, body) values ('00000000-0000-0000-0000-00000000000a', 'pretending');
    raise exception 'FAIL: wrote in someone else''s support thread';
  exception when insufficient_privilege then null; end;
  assert (select from_staff from public.support_messages limit 1) = false, 'user message not from staff';
end $$;

-- Ada can't read Bola's support thread.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.support_messages) = 0, 'support threads are private';
  assert (select count(*) from public.support_threads) = 0, 'support threads are private (threads)';
end $$;

-- Sam answers from the inbox; Bola is notified and the suspension is lifted.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000f';
do $$ begin
  assert (select unread from public.support_inbox() where display_name = 'Bola'), 'unread for staff';
  perform public.mark_support_read('00000000-0000-0000-0000-00000000000b');
  assert not (select unread from public.support_inbox() where display_name = 'Bola'), 'read after opening';
end $$;
insert into public.support_messages (thread_user_id, body) values ('00000000-0000-0000-0000-00000000000b', 'We’ve looked again. Your hold is lifted.');
select public.suspend_user('00000000-0000-0000-0000-00000000000b', 0, 'Appeal accepted');
select public.set_post_hidden('20000000-0000-0000-0000-000000000001', false);

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert not public.is_suspended(), 'hold lifted';
  assert (select count(*) from public.support_messages where from_staff) = 1, 'staff reply marked from staff';
  assert (select count(*) from public.notifications where kind = 'support') = 4, 'told about reply and lift';
end $$;
insert into public.posts (kind, category, title, body, audience, approx_lat, approx_lng) values ('give', 'item', 'Free chairs', 'Four plastic chairs', 'nearby', 6.51, 3.38);

-- Pro associations: only staff confirm them.
insert into public.pro_profiles (user_id, trade, association) values (auth.uid(), 'Plumbing', 'Yaba Plumbers');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000f';
do $$ begin
  assert (select count(*) from public.pending_associations()) = 1, 'one to check';
  perform public.confirm_association('00000000-0000-0000-0000-00000000000b', true);
  assert (select association_confirmed from public.pro_profiles where user_id = '00000000-0000-0000-0000-00000000000b'), 'confirmed';
  assert (select count(*) from public.pending_associations()) = 0, 'none left';
end $$;

reset role;
select 'support and moderation tests passed';
