-- Behaviour tests for Neebo Pay: the payment state machine, points, "Pay for them" and privacy.
-- The Edge Functions run as the service role; here that's the superuser (after reset role).
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Ada pays. Chidi shares a Block with Ada. Dayo is a stranger.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d');
update public.profiles set display_name = 'Ada', points = 300, approx_lat = 6.51, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set display_name = 'Chidi', approx_lat = 6.51, approx_lng = 3.38 where id = '00000000-0000-0000-0000-00000000000c';
update public.profiles set display_name = 'Dayo' where id = '00000000-0000-0000-0000-00000000000d';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.blocks (id, name) values ('10000000-0000-0000-0000-000000000001', 'Harmony Estate');
select public.join_block('10000000-0000-0000-0000-000000000001');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.join_block('10000000-0000-0000-0000-000000000001');

-- People can't create, change or settle payments themselves.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  begin
    insert into public.payments (user_id, service, provider, recipient_number, amount, vtpass_request_id)
    values (auth.uid(), 'airtime', 'mtn', '08031234567', 100, 'x');
    raise exception 'FAIL: inserted a payment';
  exception when insufficient_privilege then null; end;
  begin
    perform public.pay_create(auth.uid(), 'airtime', 'mtn', '08031234567', 1000, 'x');
    raise exception 'FAIL: called pay_create';
  exception when insufficient_privilege then null; end;
  begin
    perform public.pay_mark_paid(gen_random_uuid(), 100000, 'NGN');
    raise exception 'FAIL: called pay_mark_paid';
  exception when insufficient_privilege then null; end;
end $$;

reset role;

-- 1. Wrong amount from Paystack: refund, and points come back exactly once.
do $$
declare
  p public.payments;
begin
  p := public.pay_create('00000000-0000-0000-0000-00000000000a', 'airtime', 'mtn', '08031234567', 1000, 'r1', p_use_points => true);
  assert p.points_used = 300 and p.charge_amount = 700, 'points take ₦300 off';
  assert (select points from public.profiles where id = p.user_id) = 0, 'points spent';
  assert public.pay_mark_paid(p.id, 100, 'NGN') = 'refund', 'underpaid -> refund';
  assert (select points from public.profiles where id = p.user_id) = 300, 'points back';
  assert public.pay_record_refund(p.id, true, null) = 'refunded', 'refunded';
  assert public.pay_record_refund(p.id, true, null) = 'noop', 'refund once';
  assert (select points from public.profiles where id = p.user_id) = 300, 'points not returned twice';
end $$;

-- 2. The happy path: paid once, delivered once, with the electricity token.
do $$
declare
  p public.payments;
begin
  p := public.pay_create('00000000-0000-0000-0000-00000000000a', 'electricity', 'ikeja-electric', '08031234567', 5000, 'r2',
                         p_variation_code => 'prepaid', p_billers_code => '45012345678', p_customer_name => 'ADA OBI', p_use_points => true);
  assert p.points_used = 300 and p.charge_amount = 4700, 'capped by points held';
  assert public.pay_mark_paid(p.id, 470000, 'NGN') = 'vend', 'first confirmation vends';
  assert public.pay_mark_paid(p.id, 470000, 'NGN') = 'noop', 'second confirmation does nothing';
  assert public.pay_record_vend(p.id, 'pending', null, null, 'processing') = 'pending_vend', 'vtpass unsure';
  assert public.pay_record_vend(p.id, 'delivered', '1234-5678-9012-3456-7890', '{"code":"000"}', null) = 'delivered', 'delivered';
  assert public.pay_record_vend(p.id, 'failed', null, null, 'late failure') = 'noop', 'no change after delivery';
  assert (select token from public.payments where id = p.id) = '1234-5678-9012-3456-7890', 'token kept';
  assert (select body from public.notifications where kind = 'pay' order by created_at desc limit 1) like 'Your token: 1234%', 'payer gets the token';
end $$;

-- 3. Points: half the price at most, ₦500 at most.
update public.profiles set points = 2000 where id = '00000000-0000-0000-0000-00000000000a';
do $$
declare
  p public.payments;
begin
  p := public.pay_create('00000000-0000-0000-0000-00000000000a', 'airtime', 'glo', '08051234567', 400, 'r3', p_use_points => true);
  assert p.points_used = 200, 'half of 400';
  p := public.pay_create('00000000-0000-0000-0000-00000000000a', 'tv', 'dstv', '08031234567', 15700, 'r4',
                         p_variation_code => 'dstv-compact', p_billers_code => '7031234567', p_use_points => true);
  assert p.points_used = 500, 'capped at 500';
  -- VTpass definitely failed: refund, points back.
  assert public.pay_mark_paid(p.id, 1520000, 'NGN') = 'vend', 'paid';
  assert public.pay_record_vend(p.id, 'failed', null, null, 'TRANSACTION FAILED') = 'refund', 'failed -> refund';
  assert public.pay_record_refund(p.id, false, 'paystack down') = 'refund_pending', 'refund retried later';
  assert (select count(*) from public.pay_pending_work(now() + interval '1 hour') w where w.id = p.id) = 1, 'sweep will retry';
  assert public.pay_record_refund(p.id, true, null) = 'refunded', 'refund done';
  assert (select points from public.profiles where id = p.user_id) = 1800, '2000 - 200 (still awaiting) - 500 + 500';
end $$;

-- 4. Abandoned checkouts expire and return points; a late payment is refunded, not delivered.
do $$
declare
  n integer;
  late uuid;
begin
  select id into late from public.payments where vtpass_request_id = 'r3';
  n := public.pay_expire_stale(now() + interval '3 hours');
  assert n = 1, 'one expired';
  assert (select points from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 2000, 'points back on expiry';
  assert public.pay_mark_paid(late, 20000, 'NGN') = 'refund', 'late payment refunded';
end $$;

-- Checkout couldn't open: points straight back.
do $$
declare
  p public.payments;
begin
  p := public.pay_create('00000000-0000-0000-0000-00000000000a', 'airtime', 'mtn', '08031234567', 1000, 'r4b', p_use_points => true);
  perform public.pay_cancel(p.id, 'paystack_down');
  assert (select status from public.payments where id = p.id) = 'expired', 'cancelled';
  assert (select points from public.profiles where id = p.user_id) = 2000, 'points back after cancel';
end $$;

-- 5. Paying for a neebo: only people who share a Block.
do $$
declare
  p public.payments;
begin
  begin
    perform public.pay_create('00000000-0000-0000-0000-00000000000a', 'airtime', 'mtn', '08031234567', 500, 'r5',
                              p_for_user => '00000000-0000-0000-0000-00000000000d');
    raise exception 'FAIL: paid for a stranger';
  exception when raise_exception then
    if sqlerrm <> 'not_your_neebo' then raise; end if;
  end;
  p := public.pay_create('00000000-0000-0000-0000-00000000000a', 'airtime', 'mtn', '08061234567', 500, 'r6',
                         p_for_user => '00000000-0000-0000-0000-00000000000c');
  perform public.pay_mark_paid(p.id, 50000, 'NGN');
  perform public.pay_record_vend(p.id, 'delivered', null, null, null);
  assert (select title from public.notifications where user_id = '00000000-0000-0000-0000-00000000000c' and kind = 'pay') = 'Ada paid your airtime', 'neebo told';
end $$;

-- Privacy: you see your own payments and ones made for you, never the raw VTpass response.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.payments) = 1, 'chidi sees the one made for him';
  begin
    perform vend_response from public.payments;
    raise exception 'FAIL: read vend_response';
  exception when insufficient_privilege then null; end;
  begin
    perform recipient_number from public.payments;
    raise exception 'FAIL: read a recipient number';
  exception when insufficient_privilege then null; end;
  assert (select account_hint from public.payments) = '4567', 'last 4 digits only';
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  assert (select count(*) from public.payments) = 0, 'strangers see nothing';
end $$;

-- 6. Pay for them: Chidi asks for his electricity to be paid; Ada helps.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.posts (id, kind, category, title, audience, block_id)
  values ('20000000-0000-0000-0000-000000000001', 'ask', 'bill', 'Light is about to go off, can someone help?', 'block', '10000000-0000-0000-0000-000000000001');
insert into public.bill_requests (post_id, service, provider, recipient_number, billers_code, meter_type, variation_code, amount)
  values ('20000000-0000-0000-0000-000000000001', 'electricity', 'ikeja-electric', '08061234567', '45099999999', 'prepaid', 'prepaid', 2000);
do $$ begin
  begin
    insert into public.bill_requests (post_id, service, provider, recipient_number, amount)
    values ('20000000-0000-0000-0000-000000000001', 'airtime', 'mtn', '08061234567', 100);
    raise exception 'FAIL: second bill on one post';
  exception when unique_violation then null; end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.bill_requests) = 0, 'meter number hidden until chosen';
end $$;
select public.respond_to_post('20000000-0000-0000-0000-000000000001', 'I can pay it') is not null as responded \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.choose_response((select id from public.responses limit 1));
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select account_hint from public.bill_requests) = '9999', 'chosen helper sees what the bill is';
  begin
    perform recipient_number from public.bill_requests;
    raise exception 'FAIL: helper read the asker''s number';
  exception when insufficient_privilege then null; end;
  begin
    perform billers_code from public.bill_requests;
    raise exception 'FAIL: helper read the meter number';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  assert (select count(*) from public.bill_requests) = 0, 'others never see it';
end $$;

reset role;
do $$
declare
  p public.payments;
begin
  begin
    perform public.pay_create('00000000-0000-0000-0000-00000000000d', 'electricity', 'ikeja-electric', '08061234567', 2000, 'r7',
                              p_bill_post => '20000000-0000-0000-0000-000000000001');
    raise exception 'FAIL: stranger paid the bill';
  exception when raise_exception then
    if sqlerrm <> 'not_your_bill' then raise; end if;
  end;
  -- The helper sends nothing about the bill; the database fills in the asker's details.
  p := public.pay_create('00000000-0000-0000-0000-00000000000a', 'airtime', 'mtn', '08000000000', 50, 'r8',
                         p_bill_post => '20000000-0000-0000-0000-000000000001');
  assert p.for_user_id = '00000000-0000-0000-0000-00000000000c', 'paid for the asker';
  assert p.service = 'electricity' and p.recipient_number = '08061234567' and p.billers_code = '45099999999' and p.amount = 2000, 'bill details used';
  perform public.pay_mark_paid(p.id, 200000, 'NGN');
  perform public.pay_record_vend(p.id, 'delivered', '5555-6666', null, null);
  assert (select paid_by_payment from public.bill_requests) = p.id, 'bill marked paid';
  assert (select body from public.notifications where user_id = '00000000-0000-0000-0000-00000000000c' order by created_at desc limit 1) like '%Token: 5555-6666', 'asker gets the token';
  begin
    perform public.pay_create('00000000-0000-0000-0000-00000000000a', 'electricity', 'ikeja-electric', '08061234567', 2000, 'r9',
                              p_bill_post => '20000000-0000-0000-0000-000000000001');
    raise exception 'FAIL: paid the same bill twice';
  exception when raise_exception then
    if sqlerrm <> 'not_your_bill' then raise; end if;
  end;
end $$;

-- Buy again: Ada's own numbers, never the bill she paid for Chidi.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.pay_recent_numbers()) = 2, 'electricity for herself and airtime she typed for Chidi';
  assert not exists (select 1 from public.pay_recent_numbers() where billers_code = '45099999999'), 'bill meter not listed';
end $$;
reset role;

-- 7. Accounts on hold can't pay.
update public.profiles set suspended_until = now() + interval '1 day' where id = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  begin
    perform public.pay_create('00000000-0000-0000-0000-00000000000d', 'airtime', 'mtn', '08031234567', 500, 'r10');
    raise exception 'FAIL: suspended user paid';
  exception when raise_exception then
    if sqlerrm <> 'account_suspended' then raise; end if;
  end;
end $$;

select 'pay tests passed';
