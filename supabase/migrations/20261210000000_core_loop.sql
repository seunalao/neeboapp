-- Neebo Stage 1, slice 1: the core loop.
-- Profiles + onboarding, Blocks, Ask and Give posts, responses, in-app chat, reports.
--
-- Trust and safety rules enforced here, not just in the app:
--   * Phone numbers live only in auth.users and are never exposed through public tables.
--   * Locations are stored rounded to 2 decimal places (about 1 km), so nobody's
--     exact address can be read back. The app only ever shows "about 2 km, Yaba".
--   * People can only read posts they are allowed to see (their Blocks, nearby, or
--     sent privately to them) and only chats they are part of.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.block_kind as enum ('estate', 'campus', 'association', 'squad', 'workplace', 'other');
create type public.block_role as enum ('admin', 'member');
create type public.post_kind as enum ('ask', 'give');
create type public.post_audience as enum ('block', 'nearby', 'private');
create type public.post_status as enum ('open', 'matched', 'closed');
create type public.response_status as enum ('pending', 'chosen', 'declined');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Round a coordinate to roughly 1 km so exact homes are never stored.
create or replace function public.coarsen(coord double precision)
returns double precision
language sql immutable
as $$ select round(coord::numeric, 2)::double precision $$;

-- Great-circle distance in km.
create or replace function public.distance_km(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
)
returns double precision
language sql immutable
as $$
  select case
    when lat1 is null or lng1 is null or lat2 is null or lng2 is null then null
    else 6371 * 2 * asin(sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
    ))
  end
$$;

create or replace function public.coarsen_location()
returns trigger
language plpgsql
as $$
begin
  new.approx_lat := public.coarsen(new.approx_lat);
  new.approx_lng := public.coarsen(new.approx_lng);
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 60),
  avatar_url text,
  roles text[] not null default '{}',
  trades text[] not null default '{}',
  interests text[] not null default '{}',
  area_name text check (char_length(area_name) <= 80),
  approx_lat double precision check (approx_lat between -90 and 90),
  approx_lng double precision check (approx_lng between -180 and 180),
  notify_push boolean not null default true,
  notify_email boolean not null default false,
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

create trigger profiles_coarsen
  before insert or update of approx_lat, approx_lng on public.profiles
  for each row execute function public.coarsen_location();

-- Every new sign-up gets an empty profile. The phone number is NOT copied.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Blocks
-- ---------------------------------------------------------------------------

create table public.blocks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  kind public.block_kind not null default 'other',
  description text check (char_length(description) <= 500),
  area_name text check (char_length(area_name) <= 80),
  is_public boolean not null default true,
  invite_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.block_members (
  block_id uuid not null references public.blocks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.block_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (block_id, user_id)
);

create index block_members_user_idx on public.block_members (user_id);

-- security definer so RLS policies can call it without recursing into block_members' own policy.
create or replace function public.is_block_member(target_block uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.block_members
    where block_id = target_block and user_id = auth.uid()
  )
$$;

-- The creator becomes the Block's first admin.
create or replace function public.handle_new_block()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.block_members (block_id, user_id, role)
  values (new.id, new.created_by, 'admin');
  return new;
end;
$$;

create trigger on_block_created
  after insert on public.blocks
  for each row execute function public.handle_new_block();

-- Free plan: up to 5 Blocks (product description, section 11).
create or replace function public.enforce_block_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.block_members where user_id = new.user_id) >= 5 then
    raise exception 'block_limit_reached' using hint = 'The free plan includes up to 5 Blocks.';
  end if;
  return new;
end;
$$;

create trigger block_members_limit
  before insert on public.block_members
  for each row execute function public.enforce_block_limit();

-- Join a public Block directly, or any Block with its invite code.
create or replace function public.join_block(target_block uuid default null, code text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  found_block uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if code is not null then
    select id into found_block from public.blocks where invite_code = upper(trim(code));
  else
    select id into found_block from public.blocks where id = target_block and is_public;
  end if;

  if found_block is null then
    raise exception 'block_not_found';
  end if;

  insert into public.block_members (block_id, user_id)
  values (found_block, auth.uid())
  on conflict do nothing;

  return found_block;
end;
$$;

-- ---------------------------------------------------------------------------
-- Posts: Ask and Give
-- ---------------------------------------------------------------------------

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind public.post_kind not null,
  -- Ask: item, service, recommendation, bill, ride. Give: electronics, furniture, books, ...
  category text not null check (char_length(category) <= 40),
  title text not null check (char_length(title) between 3 and 120),
  body text check (char_length(body) <= 1000),
  photo_url text,
  audience public.post_audience not null default 'nearby',
  block_id uuid references public.blocks (id) on delete cascade,
  recipient_id uuid references public.profiles (id) on delete cascade,
  area_name text check (char_length(area_name) <= 80),
  approx_lat double precision check (approx_lat between -90 and 90),
  approx_lng double precision check (approx_lng between -180 and 180),
  status public.post_status not null default 'open',
  created_at timestamptz not null default now(),
  constraint audience_target check (
    (audience = 'block' and block_id is not null and recipient_id is null) or
    (audience = 'private' and recipient_id is not null and block_id is null) or
    (audience = 'nearby' and block_id is null and recipient_id is null)
  ),
  constraint give_has_photo_or_body check (kind = 'ask' or photo_url is not null or body is not null)
);

create index posts_created_idx on public.posts (created_at desc);
create index posts_block_idx on public.posts (block_id) where block_id is not null;
create index posts_recipient_idx on public.posts (recipient_id) where recipient_id is not null;

create trigger posts_coarsen
  before insert or update of approx_lat, approx_lng on public.posts
  for each row execute function public.coarsen_location();

-- Posters must be a member of the Block they post to.
create or replace function public.check_post_block()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.block_id is not null and not exists (
    select 1 from public.block_members where block_id = new.block_id and user_id = new.author_id
  ) then
    raise exception 'not_a_block_member';
  end if;
  return new;
end;
$$;

create trigger posts_check_block
  before insert or update of block_id on public.posts
  for each row execute function public.check_post_block();

create or replace function public.can_see_post(p public.posts)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select
    p.author_id = auth.uid()
    or p.audience = 'nearby'
    or (p.audience = 'private' and p.recipient_id = auth.uid())
    or (p.audience = 'block' and exists (
      select 1 from public.block_members m where m.block_id = p.block_id and m.user_id = auth.uid()
    ))
$$;

-- ---------------------------------------------------------------------------
-- Responses: "I can help" on an Ask, "I'd like this" on a Give
-- ---------------------------------------------------------------------------

create table public.responses (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  responder_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  message text check (char_length(message) <= 500),
  status public.response_status not null default 'pending',
  conversation_id uuid,
  created_at timestamptz not null default now(),
  unique (post_id, responder_id)
);

create index responses_post_idx on public.responses (post_id);

-- ---------------------------------------------------------------------------
-- Chat. Everyone talks in the app; numbers stay hidden.
-- ---------------------------------------------------------------------------

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts (id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

alter table public.responses
  add constraint responses_conversation_fk
  foreign key (conversation_id) references public.conversations (id) on delete set null;

create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index conversation_members_user_idx on public.conversation_members (user_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  -- null sender = a system notice, e.g. "You got neebed!"
  sender_id uuid default auth.uid() references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index messages_conversation_idx on public.messages (conversation_id, created_at);

create or replace function public.is_conversation_member(target uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = target and user_id = auth.uid()
  )
$$;

create or replace function public.touch_conversation()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;

create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- Respond to a post. Opens (or reuses) a private chat between the poster and responder.
create or replace function public.respond_to_post(target_post uuid, note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  p public.posts;
  existing public.responses;
  convo uuid;
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not_authenticated';
  end if;

  select * into p from public.posts where id = target_post;
  if p.id is null or not public.can_see_post(p) then
    raise exception 'post_not_found';
  end if;
  if p.author_id = me then
    raise exception 'cannot_respond_to_own_post';
  end if;
  if p.status <> 'open' then
    raise exception 'post_not_open';
  end if;

  select * into existing from public.responses where post_id = p.id and responder_id = me;
  if existing.id is not null then
    return existing.conversation_id;
  end if;

  insert into public.conversations (post_id) values (p.id) returning id into convo;
  insert into public.conversation_members (conversation_id, user_id) values (convo, p.author_id), (convo, me);

  insert into public.responses (post_id, responder_id, message, conversation_id)
  values (p.id, me, nullif(trim(note), ''), convo);

  insert into public.messages (conversation_id, sender_id, body)
  values (convo, me, coalesce(
    nullif(trim(note), ''),
    case when p.kind = 'ask' then 'Hi! I can help with this.' else 'Hi! I''d like this, if it''s still available.' end
  ));

  return convo;
end;
$$;

-- The poster picks who to go with. Gives are passed on to one person; Asks get "You got neebed!"
create or replace function public.choose_response(target_response uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.responses;
  p public.posts;
begin
  select * into r from public.responses where id = target_response;
  if r.id is null then
    raise exception 'response_not_found';
  end if;

  select * into p from public.posts where id = r.post_id;
  if p.author_id is distinct from auth.uid() then
    raise exception 'not_post_owner';
  end if;

  update public.responses set status = 'chosen' where id = r.id;
  update public.responses set status = 'declined' where post_id = p.id and id <> r.id and status = 'pending';
  update public.posts set status = 'matched' where id = p.id;

  if r.conversation_id is not null then
    insert into public.messages (conversation_id, sender_id, body)
    values (r.conversation_id, null, case
      when p.kind = 'give' then 'It''s yours! Agree on a public place to meet. Never pay for a free item.'
      else 'You got neebed! Agree the details here, and never pay before you see it.'
    end);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Feed: everything I'm allowed to see, newest first, with an approximate distance.
-- security invoker, so the posts RLS policy still applies.
-- ---------------------------------------------------------------------------

create or replace function public.feed(
  my_lat double precision default null,
  my_lng double precision default null,
  radius_km double precision default 10,
  only_kind public.post_kind default null,
  only_block uuid default null,
  max_rows integer default 50
)
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  kind public.post_kind,
  category text,
  title text,
  body text,
  photo_url text,
  audience public.post_audience,
  block_id uuid,
  block_name text,
  area_name text,
  distance_km double precision,
  status public.post_status,
  response_count bigint,
  created_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select
    p.id, p.author_id, pr.display_name, p.kind, p.category, p.title, p.body, p.photo_url,
    p.audience, p.block_id, b.name, p.area_name,
    public.distance_km(public.coarsen(my_lat), public.coarsen(my_lng), p.approx_lat, p.approx_lng),
    p.status,
    (select count(*) from public.responses r where r.post_id = p.id),
    p.created_at
  from public.posts p
  join public.profiles pr on pr.id = p.author_id
  left join public.blocks b on b.id = p.block_id
  where p.status <> 'closed'
    and (only_kind is null or p.kind = only_kind)
    and (only_block is null or p.block_id = only_block)
    and (
      p.audience <> 'nearby'
      or p.author_id = auth.uid()
      or my_lat is null
      or public.distance_km(my_lat, my_lng, p.approx_lat, p.approx_lng) <= radius_km
    )
  order by p.created_at desc
  limit least(max_rows, 100)
$$;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  post_id uuid references public.posts (id) on delete set null,
  reported_user_id uuid references public.profiles (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  reason text not null check (reason in ('asked_for_cash', 'scam', 'harassment', 'unsafe', 'spam', 'other')),
  details text check (char_length(details) <= 1000),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.blocks enable row level security;
alter table public.block_members enable row level security;
alter table public.posts enable row level security;
alter table public.responses enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;

-- Profiles: signed-in people can see names and areas; only you can edit yours.
create policy "profiles are visible to signed-in users" on public.profiles
  for select to authenticated using (true);
create policy "you can update your own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Blocks: public ones are discoverable; private ones only to members.
create policy "see public blocks and your own" on public.blocks
  for select to authenticated using (is_public or public.is_block_member(id));
create policy "anyone signed in can start a block" on public.blocks
  for insert to authenticated with check (created_by = auth.uid());
create policy "admins can edit their block" on public.blocks
  for update to authenticated using (exists (
    select 1 from public.block_members m
    where m.block_id = blocks.id and m.user_id = auth.uid() and m.role = 'admin'
  ));

-- Block members: you see the members of Blocks you're in. Joining goes through join_block().
create policy "see members of your blocks" on public.block_members
  for select to authenticated using (public.is_block_member(block_id));
create policy "you can leave a block" on public.block_members
  for delete to authenticated using (user_id = auth.uid());

-- Posts
create policy "see posts meant for you" on public.posts
  for select to authenticated using (public.can_see_post(posts));
create policy "post as yourself" on public.posts
  for insert to authenticated with check (author_id = auth.uid());
create policy "edit your own posts" on public.posts
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "delete your own posts" on public.posts
  for delete to authenticated using (author_id = auth.uid());

-- Responses: the responder and the poster can see them. Creating goes through respond_to_post().
create policy "see responses you made or received" on public.responses
  for select to authenticated using (
    responder_id = auth.uid()
    or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
  );
create policy "withdraw your own response" on public.responses
  for delete to authenticated using (responder_id = auth.uid() and status = 'pending');

-- Conversations and messages: members only.
create policy "see your conversations" on public.conversations
  for select to authenticated using (public.is_conversation_member(id));
create policy "see who is in your conversations" on public.conversation_members
  for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "mark your conversations read" on public.conversation_members
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Only last_read_at may change, so nobody can move themselves into another chat.
revoke update on public.conversation_members from authenticated;
grant update (last_read_at) on public.conversation_members to authenticated;
create policy "read messages in your conversations" on public.messages
  for select to authenticated using (public.is_conversation_member(conversation_id));
create policy "send messages in your conversations" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid() and public.is_conversation_member(conversation_id)
  );

-- Reports: write-only for users; the Neebo team reviews them with the service role.
create policy "file a report" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

-- Functions callable from the app.
revoke execute on function public.respond_to_post(uuid, text) from public, anon;
revoke execute on function public.choose_response(uuid) from public, anon;
revoke execute on function public.join_block(uuid, text) from public, anon;
grant execute on function public.respond_to_post(uuid, text) to authenticated;
grant execute on function public.choose_response(uuid) to authenticated;
grant execute on function public.join_block(uuid, text) to authenticated;
grant execute on function public.feed(double precision, double precision, double precision, public.post_kind, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: new chat messages are pushed to the app.
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.messages;

-- ---------------------------------------------------------------------------
-- Storage: photos for Give posts and avatars. Readable by anyone with the URL,
-- uploadable only into your own folder (<user id>/...).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('post-photos', 'post-photos', true)
on conflict (id) do nothing;

create policy "upload photos to your own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'post-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete your own photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'post-photos' and (storage.foldername(name))[1] = auth.uid()::text);
