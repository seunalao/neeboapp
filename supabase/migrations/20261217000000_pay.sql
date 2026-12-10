-- Neebo Stage 1, slice 8: the Pay tab.
--
-- Airtime, data, TV, electricity and internet. Money is collected by Paystack and the item is
-- delivered by VTpass, both from Edge Functions (supabase/functions/pay and paystack-webhook).
-- This file holds the record of every payment and the state machine that keeps it honest:
--
--   awaiting_payment -> vending -> delivered
--                              \-> pending_vend (VTpass unsure: requeried) -> delivered | refund_pending
--                              \-> refund_pending -> refunded
--   awaiting_payment -> expired (checkout abandoned; points returned)
--
-- Each move is a single conditional UPDATE, so a payment is delivered at most once even when the
-- webhook, the app and the sweep all arrive together. Only the service role (the Edge Functions)
-- can move a payment; people can only read their own.
--
-- Pay for them: a neebo asks for "a bill paid" with the bill's details; the neebo they choose to
-- help pays it from the post. Neebo Points take up to ₦500 (and at most half) off a payment.

-- The 'pay' notification kind is added in 20261216500000_pay_notification_kind.sql: a new enum
-- value can only be used once the migration that adds it has committed.

alter table public.profiles add constraint profiles_points_not_negative check (points >= 0);

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------

create table public.payments (
  id uuid primary key default gen_random_uuid(),            -- also the Paystack reference
  user_id uuid not null references public.profiles (id) on delete cascade,
  service text not null check (service in ('airtime', 'data', 'tv', 'electricity', 'internet')),
  provider text not null check (char_length(provider) between 2 and 40),
  variation_code text check (char_length(variation_code) <= 80),
  plan_name text check (char_length(plan_name) <= 160),
  -- The number topped up (or the contact number for a bill). Never readable through the API:
  -- in "Pay for them" it's the asker's number, and the helper must not learn it.
  recipient_number text not null check (recipient_number ~ '^0[789][01][0-9]{8}$'),
  billers_code text check (char_length(billers_code) between 4 and 40),
  account_hint text generated always as (right(coalesce(billers_code, recipient_number), 4)) stored,
  customer_name text check (char_length(customer_name) <= 160),
  amount integer not null check (amount between 50 and 500000),          -- naira, face value
  points_used integer not null default 0 check (points_used >= 0 and points_used <= 500 and points_used * 2 <= amount),
  charge_amount integer generated always as (amount - points_used) stored,  -- naira charged on Paystack
  for_user_id uuid references public.profiles (id) on delete set null,   -- paying for a neebo
  bill_post_id uuid references public.posts (id) on delete set null,     -- from their bill ask
  status text not null default 'awaiting_payment' check (status in (
    'awaiting_payment', 'vending', 'pending_vend', 'delivered', 'refund_pending', 'refunded', 'expired'
  )),
  vtpass_request_id text not null unique,
  token text,                                                -- electricity token, when there is one
  error text,
  vend_response jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index payments_user_idx on public.payments (user_id, created_at desc);
create index payments_for_idx on public.payments (for_user_id, created_at desc) where for_user_id is not null;
create index payments_open_idx on public.payments (status, updated_at)
  where status in ('awaiting_payment', 'vending', 'pending_vend', 'refund_pending');

alter table public.payments enable row level security;
-- The payer sees everything; someone paid for sees it too (they need the token).
create policy "see payments you made or that were made for you" on public.payments
  for select to authenticated using (user_id = auth.uid() or for_user_id = auth.uid());
revoke insert, update, delete on public.payments from authenticated, anon;
-- Numbers and the raw VTpass response stay with the service role; people see the last 4 digits.
revoke select on public.payments from authenticated;
grant select (id, user_id, service, provider, variation_code, plan_name, account_hint, customer_name,
  amount, points_used, charge_amount, for_user_id, bill_post_id, status, token, error, created_at, paid_at,
  completed_at, updated_at) on public.payments to authenticated;

alter publication supabase_realtime add table public.payments;

-- ---------------------------------------------------------------------------
-- Bill requests ("Pay for them")
-- ---------------------------------------------------------------------------

create table public.bill_requests (
  post_id uuid primary key references public.posts (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  service text not null check (service in ('airtime', 'data', 'tv', 'electricity', 'internet')),
  provider text not null check (char_length(provider) between 2 and 40),
  recipient_number text not null check (recipient_number ~ '^0[789][01][0-9]{8}$'),
  billers_code text check (char_length(billers_code) between 4 and 40),
  account_hint text generated always as (right(coalesce(billers_code, recipient_number), 4)) stored,
  meter_type text check (meter_type in ('prepaid', 'postpaid')),
  variation_code text check (char_length(variation_code) <= 80),
  plan_name text check (char_length(plan_name) <= 160),
  amount integer not null check (amount between 50 and 500000),
  paid_by_payment uuid references public.payments (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.bill_requests enable row level security;

create or replace function public.is_chosen_helper(target_post uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.responses r
    where r.post_id = target_post and r.responder_id = auth.uid() and r.status = 'chosen'
  )
$$;

-- What the bill is for is visible to the person asking and the neebo they chose. The number and
-- meter/smartcard stay hidden from everyone (the pay function reads them as the service role).
create policy "author and chosen helper see bill details" on public.bill_requests
  for select to authenticated using (author_id = auth.uid() or public.is_chosen_helper(post_id));
create policy "add bill details to your own ask" on public.bill_requests
  for insert to authenticated with check (
    author_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid() and p.kind = 'ask' and p.category = 'bill')
  );
create policy "remove bill details from your ask" on public.bill_requests
  for delete to authenticated using (author_id = auth.uid() and paid_by_payment is null);
revoke update, insert, select on public.bill_requests from authenticated;
grant insert (post_id, author_id, service, provider, recipient_number, billers_code, meter_type, variation_code, plan_name, amount)
  on public.bill_requests to authenticated;
grant select (post_id, author_id, service, provider, account_hint, meter_type, variation_code, plan_name, amount,
  paid_by_payment, created_at) on public.bill_requests to authenticated;

-- ---------------------------------------------------------------------------
-- Prices in your own currency (diaspora)
-- ---------------------------------------------------------------------------

alter table public.profiles add column display_currency text check (display_currency in ('GBP', 'USD', 'EUR', 'CAD'));
grant update (display_currency) on public.profiles to authenticated;

create table public.fx_rates (
  currency text primary key check (currency in ('GBP', 'USD', 'EUR', 'CAD')),
  ngn_per_unit numeric(12, 4) not null check (ngn_per_unit > 0),
  updated_at timestamptz not null default now()
);
alter table public.fx_rates enable row level security;
create policy "anyone signed in reads rates" on public.fx_rates for select to authenticated using (true);
revoke insert, update, delete on public.fx_rates from authenticated, anon;

-- Your own recent numbers, for "Buy again". Never includes bills paid for someone's ask.
create or replace function public.pay_recent_numbers()
returns table (service text, provider text, recipient_number text, billers_code text, variation_code text,
               plan_name text, customer_name text, amount integer, last_used timestamptz)
language sql stable security definer set search_path = ''
as $$
  select distinct on (p.service, p.provider, p.recipient_number, coalesce(p.billers_code, ''))
         p.service, p.provider, p.recipient_number, p.billers_code, p.variation_code, p.plan_name, p.customer_name,
         p.amount, p.created_at
  from public.payments p
  where p.user_id = auth.uid() and p.bill_post_id is null and p.status = 'delivered'
  order by p.service, p.provider, p.recipient_number, coalesce(p.billers_code, ''), p.created_at desc
$$;
grant execute on function public.pay_recent_numbers() to authenticated;

-- ---------------------------------------------------------------------------
-- The state machine (service role only)
-- ---------------------------------------------------------------------------

create or replace function public.pay_notify(p public.payments, title text, body text)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.notifications (user_id, kind, title, body, url)
  values (p.user_id, 'pay', title, body, '/pay/' || p.id)
$$;

create or replace function public.pay_return_points(p public.payments)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  inserted uuid;
begin
  if p.points_used = 0 then
    return;
  end if;
  insert into public.points_ledger (user_id, amount, reason, ref, note)
  values (p.user_id, p.points_used, 'pay_refund', p.id::text, 'Points back from a payment that didn’t go through')
  on conflict do nothing
  returning id into inserted;
  if inserted is not null then
    update public.profiles set points = points + p.points_used where id = p.user_id;
  end if;
end;
$$;

-- Called by the pay function after checking who the user is and what VTpass says the price is.
create or replace function public.pay_create(
  p_user uuid,
  p_service text,
  p_provider text,
  p_number text,
  p_amount integer,
  p_request_id text,
  p_variation_code text default null,
  p_plan_name text default null,
  p_billers_code text default null,
  p_customer_name text default null,
  p_use_points boolean default false,
  p_for_user uuid default null,
  p_bill_post uuid default null
)
returns public.payments
language plpgsql security definer set search_path = ''
as $$
declare
  p public.payments;
  available integer;
  discount integer := 0;
  bill public.bill_requests;
begin
  if public.is_suspended(p_user) then
    raise exception 'account_suspended';
  end if;
  if (select count(*) from public.payments
      where user_id = p_user and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too_many_payments';
  end if;

  if p_bill_post is not null then
    select * into bill from public.bill_requests where post_id = p_bill_post;
    if bill.post_id is null or bill.paid_by_payment is not null or not exists (
      select 1 from public.responses r
      where r.post_id = p_bill_post and r.responder_id = p_user and r.status = 'chosen'
    ) then
      raise exception 'not_your_bill';
    end if;
    -- The bill's own details win: the helper never sees (or chooses) the number.
    p_for_user := bill.author_id;
    p_service := bill.service;
    p_provider := bill.provider;
    p_number := bill.recipient_number;
    p_billers_code := bill.billers_code;
    p_variation_code := coalesce(bill.variation_code, bill.meter_type);
    p_plan_name := bill.plan_name;
    p_amount := bill.amount;
  elsif p_for_user is not null and p_for_user <> p_user and not exists (
    select 1 from public.block_members a join public.block_members b on a.block_id = b.block_id
    where a.user_id = p_user and b.user_id = p_for_user
  ) then
    raise exception 'not_your_neebo';
  end if;
  if p_for_user = p_user then
    p_for_user := null;
  end if;

  if p_use_points then
    select points into available from public.profiles where id = p_user for update;
    discount := greatest(0, least(available, p_amount / 2, 500));
  end if;

  insert into public.payments (user_id, service, provider, variation_code, plan_name, recipient_number, billers_code,
                               customer_name, amount, points_used, for_user_id, bill_post_id, vtpass_request_id)
  values (p_user, p_service, p_provider, p_variation_code, p_plan_name, p_number, p_billers_code,
          p_customer_name, p_amount, discount, p_for_user, p_bill_post, p_request_id)
  returning * into p;

  if discount > 0 then
    update public.profiles set points = points - discount where id = p_user;
    insert into public.points_ledger (user_id, amount, reason, ref, note)
    values (p_user, -discount, 'pay', p.id::text, 'Spent on ' || p_service);
  end if;
  return p;
end;
$$;

create or replace function public.pay_get(p_id uuid)
returns public.payments
language sql stable security definer set search_path = ''
as $$
  select * from public.payments where id = p_id
$$;

-- Paystack says the money arrived. 'vend' means: you, and only you, deliver it now.
create or replace function public.pay_mark_paid(p_id uuid, p_amount_kobo bigint, p_currency text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  p public.payments;
begin
  update public.payments
  set status = 'vending', paid_at = now(), updated_at = now()
  where id = p_id and status = 'awaiting_payment'
    and p_currency = 'NGN' and p_amount_kobo >= charge_amount::bigint * 100
  returning * into p;
  if p.id is not null then
    return 'vend';
  end if;

  select * into p from public.payments where id = p_id for update;
  if p.id is null then
    raise exception 'payment_not_found';
  end if;
  -- Money arrived for a checkout we'd given up on, or the amount is wrong: give it back.
  if p.status = 'expired' or (p.status = 'awaiting_payment') then
    update public.payments
    set status = 'refund_pending', paid_at = coalesce(paid_at, now()), updated_at = now(),
        error = case when p.status = 'expired' then 'paid_after_expiry' else 'amount_mismatch' end
    where id = p_id;
    if p.status = 'awaiting_payment' then
      perform public.pay_return_points(p);
    end if;
    return 'refund';
  end if;
  return 'noop';
end;
$$;

create or replace function public.pay_record_vend(p_id uuid, p_outcome text, p_token text, p_response jsonb, p_error text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  p public.payments;
  what text;
  payer text;
begin
  if p_outcome not in ('delivered', 'pending', 'failed') then
    raise exception 'invalid_outcome';
  end if;
  update public.payments
  set status = case p_outcome when 'delivered' then 'delivered' when 'pending' then 'pending_vend' else 'refund_pending' end,
      token = coalesce(p_token, token),
      vend_response = coalesce(p_response, vend_response),
      error = p_error,
      completed_at = case when p_outcome = 'delivered' then now() else completed_at end,
      updated_at = now()
  where id = p_id and status in ('vending', 'pending_vend')
  returning * into p;
  if p.id is null then
    return 'noop';
  end if;

  what := case p.service
    when 'airtime' then 'airtime' when 'data' then 'data' when 'tv' then 'TV subscription'
    when 'electricity' then 'electricity' else 'internet' end;

  if p_outcome = 'delivered' then
    perform public.pay_notify(p, 'Done: ₦' || to_char(p.amount, 'FM999,999') || ' ' || what,
      case when p.token is not null then 'Your token: ' || p.token else coalesce(p.plan_name, 'Delivered to the number ending ' || p.account_hint) || '.' end);
    if p.for_user_id is not null then
      select coalesce(display_name, 'A neebo') into payer from public.profiles where id = p.user_id;
      insert into public.notifications (user_id, kind, title, body, url, actor_id, post_id)
      values (p.for_user_id, 'pay', payer || ' paid your ' || what,
              '₦' || to_char(p.amount, 'FM999,999') || coalesce(' · ' || p.plan_name, '')
                || case when p.token is not null then '. Token: ' || p.token else '' end,
              '/pay/' || p.id, p.user_id, p.bill_post_id);
      if p.bill_post_id is not null then
        update public.bill_requests set paid_by_payment = p.id where post_id = p.bill_post_id;
        update public.posts set status = 'matched' where id = p.bill_post_id and status = 'open';
      end if;
    end if;
    return 'delivered';
  elsif p_outcome = 'pending' then
    return 'pending_vend';
  end if;
  return 'refund';
end;
$$;

create or replace function public.pay_record_refund(p_id uuid, p_ok boolean, p_error text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  p public.payments;
begin
  if not p_ok then
    update public.payments set error = p_error, updated_at = now() where id = p_id and status = 'refund_pending';
    return 'refund_pending';
  end if;
  update public.payments set status = 'refunded', completed_at = now(), updated_at = now()
  where id = p_id and status = 'refund_pending'
  returning * into p;
  if p.id is null then
    return 'noop';
  end if;
  perform public.pay_return_points(p);
  perform public.pay_notify(p, 'Refund on its way',
    'We couldn’t complete your ' || p.service || ' payment, so we’ve refunded ₦' || to_char(p.charge_amount, 'FM999,999')
      || '. Banks usually take 3 to 10 working days.'
      || case when p.points_used > 0 then ' Your ' || p.points_used || ' points are back.' else '' end);
  return 'refunded';
end;
$$;

-- Checkouts nobody finished within 2 hours.
create or replace function public.pay_expire_stale(at_time timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  p public.payments;
  n integer := 0;
begin
  for p in
    update public.payments set status = 'expired', updated_at = at_time
    where status = 'awaiting_payment' and created_at < at_time - interval '2 hours'
    returning *
  loop
    perform public.pay_return_points(p);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Checkout couldn't even be opened (Paystack down): give the points straight back.
create or replace function public.pay_cancel(p_id uuid, p_error text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.payments;
begin
  update public.payments set status = 'expired', error = p_error, updated_at = now()
  where id = p_id and status = 'awaiting_payment'
  returning * into p;
  if p.id is not null then
    perform public.pay_return_points(p);
  end if;
end;
$$;

-- What the sweep should look at: checkouts that may have been paid without a webhook,
-- deliveries VTpass hasn't confirmed, deliveries interrupted half-way, and refunds to retry.
create or replace function public.pay_pending_work(at_time timestamptz default now())
returns setof public.payments
language sql stable security definer set search_path = ''
as $$
  select * from public.payments
  where (status = 'awaiting_payment' and created_at < at_time - interval '10 minutes')
     or (status = 'pending_vend' and updated_at < at_time - interval '2 minutes')
     or (status = 'vending' and updated_at < at_time - interval '10 minutes')
     or (status = 'refund_pending' and updated_at < at_time - interval '10 minutes')
  order by updated_at
  limit 50
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'pay_notify(public.payments, text, text)',
    'pay_return_points(public.payments)',
    'pay_create(uuid, text, text, text, integer, text, text, text, text, text, boolean, uuid, uuid)',
    'pay_get(uuid)',
    'pay_mark_paid(uuid, bigint, text)',
    'pay_record_vend(uuid, text, text, jsonb, text)',
    'pay_record_refund(uuid, boolean, text)',
    'pay_expire_stale(timestamptz)',
    'pay_cancel(uuid, text)',
    'pay_pending_work(timestamptz)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sweep every 2 minutes through the pay function (needs pg_cron, pg_net and two Vault secrets:
-- pay_function_url = https://<ref>.supabase.co/functions/v1/pay, pay_sweep_secret = PAY_SWEEP_SECRET)
-- ---------------------------------------------------------------------------

create or replace function public.pay_kick_sweep()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  fn_url text;
  secret text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  select decrypted_secret into fn_url from vault.decrypted_secrets where name = 'pay_function_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'pay_sweep_secret';
  if fn_url is null or secret is null then
    return;
  end if;
  if not exists (select 1 from public.payments
                 where status in ('awaiting_payment', 'vending', 'pending_vend', 'refund_pending')) then
    return;
  end if;
  perform net.http_post(
    url := fn_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-sweep-secret', secret),
    body := jsonb_build_object('action', 'sweep')
  );
end;
$$;
revoke execute on function public.pay_kick_sweep() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('neebo-pay-sweep', '*/2 * * * *', 'select public.pay_kick_sweep()');
  end if;
end;
$$;
