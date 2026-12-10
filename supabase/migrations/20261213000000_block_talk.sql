-- Neebo Stage 1, slice 4: Block chat, polls and plans.
--
-- Every Block gets one group chat. Polls and plans are posted into the chat as cards.
-- Members only. Poll votes are private: members see totals, never who voted for what.
-- New polls and plans alert the Block; ordinary chat messages don't (that would be too noisy
-- for a large estate). Unread chat shows as a dot instead.

alter type public.notification_kind add value if not exists 'block';

alter table public.block_members add column last_read_at timestamptz not null default now();

create policy "mark your block chat read" on public.block_members
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.block_members from authenticated;
grant update (last_read_at) on public.block_members to authenticated;

create or replace function public.is_block_admin(target_block uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.block_members
    where block_id = target_block and user_id = auth.uid() and role = 'admin'
  )
$$;

-- ---------------------------------------------------------------------------
-- Polls and plans
-- ---------------------------------------------------------------------------

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  block_id uuid not null references public.blocks (id) on delete cascade,
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  question text not null check (char_length(question) between 3 and 200),
  options text[] not null check (
    array_length(options, 1) between 2 and 6
    and array_position(options, null) is null
  ),
  closes_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  option_index integer not null check (option_index >= 0),
  voted_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

create type public.rsvp_status as enum ('going', 'maybe', 'not_going');

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  block_id uuid not null references public.blocks (id) on delete cascade,
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  details text check (char_length(details) <= 1000),
  place text check (char_length(place) <= 120),
  starts_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.plan_rsvps (
  plan_id uuid not null references public.plans (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status public.rsvp_status not null,
  updated_at timestamptz not null default now(),
  primary key (plan_id, user_id)
);

-- ---------------------------------------------------------------------------
-- The chat
-- ---------------------------------------------------------------------------

create table public.block_messages (
  id uuid primary key default gen_random_uuid(),
  block_id uuid not null references public.blocks (id) on delete cascade,
  sender_id uuid default auth.uid() references public.profiles (id) on delete set null,
  kind text not null default 'text' check (kind in ('text', 'poll', 'plan')),
  body text not null check (char_length(body) between 1 and 2000),
  poll_id uuid references public.polls (id) on delete cascade,
  plan_id uuid references public.plans (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((kind = 'poll') = (poll_id is not null) and (kind = 'plan') = (plan_id is not null))
);

create index block_messages_block_idx on public.block_messages (block_id, created_at);

-- Posting a poll or plan drops a card into the chat and alerts the Block.
create or replace function public.share_poll_or_plan()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  is_poll boolean := tg_table_name = 'polls';
  -- One trigger serves both tables, so read the headline generically (polls.question / plans.title).
  headline text := coalesce(to_jsonb(new) ->> 'question', to_jsonb(new) ->> 'title');
  block_name text;
  author_name text;
begin
  if not exists (select 1 from public.block_members where block_id = new.block_id and user_id = new.created_by) then
    raise exception 'not_a_block_member';
  end if;

  insert into public.block_messages (block_id, sender_id, kind, body, poll_id, plan_id)
  values (new.block_id, new.created_by, case when is_poll then 'poll' else 'plan' end, headline,
          case when is_poll then new.id end, case when is_poll then null else new.id end);

  select name into block_name from public.blocks where id = new.block_id;
  select coalesce(display_name, 'A neebo') into author_name from public.profiles where id = new.created_by;

  insert into public.notifications (user_id, kind, title, body, url, actor_id)
  select m.user_id, 'block',
         case when is_poll then 'New poll in ' else 'New plan in ' end || public.clip(block_name, 40),
         author_name || ': ' || public.clip(headline, 120),
         '/talk/' || new.block_id, new.created_by
  from public.block_members m
  where m.block_id = new.block_id and m.user_id <> new.created_by
  limit 500;

  return new;
end;
$$;

create trigger polls_share after insert on public.polls
  for each row execute function public.share_poll_or_plan();
create trigger plans_share after insert on public.plans
  for each row execute function public.share_poll_or_plan();

-- ---------------------------------------------------------------------------
-- Voting and RSVPs go through functions so they're validated in one place.
-- ---------------------------------------------------------------------------

create or replace function public.vote(target_poll uuid, choice integer)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.polls;
begin
  select * into p from public.polls where id = target_poll;
  if p.id is null or not public.is_block_member(p.block_id) then
    raise exception 'poll_not_found';
  end if;
  if p.closes_at is not null and p.closes_at <= now() then
    raise exception 'poll_closed';
  end if;
  if choice < 0 or choice >= array_length(p.options, 1) then
    raise exception 'invalid_option';
  end if;
  insert into public.poll_votes (poll_id, user_id, option_index)
  values (target_poll, auth.uid(), choice)
  on conflict (poll_id, user_id) do update set option_index = excluded.option_index, voted_at = now();
end;
$$;

create or replace function public.rsvp(target_plan uuid, answer public.rsvp_status)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.plans;
begin
  select * into p from public.plans where id = target_plan;
  if p.id is null or not public.is_block_member(p.block_id) then
    raise exception 'plan_not_found';
  end if;
  insert into public.plan_rsvps (plan_id, user_id, status)
  values (target_plan, auth.uid(), answer)
  on conflict (plan_id, user_id) do update set status = excluded.status, updated_at = now();
end;
$$;

-- Vote totals for every poll in a Block, without revealing who voted for what.
create or replace function public.poll_results(target_block uuid)
returns table (poll_id uuid, option_index integer, votes bigint)
language sql stable security definer set search_path = ''
as $$
  select v.poll_id, v.option_index, count(*)
  from public.poll_votes v
  join public.polls p on p.id = v.poll_id
  where p.block_id = target_block and public.is_block_member(target_block)
  group by v.poll_id, v.option_index
$$;

-- Unread Block chat, for the dot on the Blocks list.
create or replace function public.block_unread_counts()
returns table (block_id uuid, unread bigint)
language sql stable security definer set search_path = ''
as $$
  select m.block_id, count(bm.id)
  from public.block_members m
  join public.block_messages bm on bm.block_id = m.block_id
    and bm.created_at > m.last_read_at
    and bm.sender_id is distinct from m.user_id
  where m.user_id = auth.uid()
  group by m.block_id
$$;

revoke execute on function public.vote(uuid, integer) from public, anon;
revoke execute on function public.rsvp(uuid, public.rsvp_status) from public, anon;
revoke execute on function public.poll_results(uuid) from public, anon;
revoke execute on function public.block_unread_counts() from public, anon;
grant execute on function public.vote(uuid, integer) to authenticated;
grant execute on function public.rsvp(uuid, public.rsvp_status) to authenticated;
grant execute on function public.poll_results(uuid) to authenticated;
grant execute on function public.block_unread_counts() to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
alter table public.plans enable row level security;
alter table public.plan_rsvps enable row level security;
alter table public.block_messages enable row level security;

create policy "members see polls" on public.polls
  for select to authenticated using (public.is_block_member(block_id));
create policy "members create polls" on public.polls
  for insert to authenticated with check (created_by = auth.uid() and public.is_block_member(block_id));
create policy "creator or admin removes a poll" on public.polls
  for delete to authenticated using (created_by = auth.uid() or public.is_block_admin(block_id));

create policy "see your own votes" on public.poll_votes
  for select to authenticated using (user_id = auth.uid());

create policy "members see plans" on public.plans
  for select to authenticated using (public.is_block_member(block_id));
create policy "members create plans" on public.plans
  for insert to authenticated with check (created_by = auth.uid() and public.is_block_member(block_id));
create policy "creator or admin removes a plan" on public.plans
  for delete to authenticated using (created_by = auth.uid() or public.is_block_admin(block_id));

create policy "members see who's going" on public.plan_rsvps
  for select to authenticated using (
    exists (select 1 from public.plans p where p.id = plan_id and public.is_block_member(p.block_id))
  );

create policy "members read the block chat" on public.block_messages
  for select to authenticated using (public.is_block_member(block_id));
create policy "members write in the block chat" on public.block_messages
  for insert to authenticated with check (
    sender_id = auth.uid() and kind = 'text' and public.is_block_member(block_id)
  );
create policy "sender or admin removes a message" on public.block_messages
  for delete to authenticated using (sender_id = auth.uid() or public.is_block_admin(block_id));

alter publication supabase_realtime add table public.block_messages;
