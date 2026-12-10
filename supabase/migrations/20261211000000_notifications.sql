-- Neebo Stage 1, slice 2: notifications.
--
-- Every alert is first written to public.notifications. That table is both the in-app
-- Activity list and the outbox for push. When pg_net and two Vault secrets are configured
-- (see README), each new row is POSTed to the send-push Edge Function, which delivers it
-- through the Expo push service. Without them, notifications still appear in the app.
--
-- Who gets alerted:
--   * The poster, when someone first responds to their Ask or Give.
--   * The other person in a chat, for each new message.
--   * The responder, when the poster chooses them ("You got neebed!" / "It's yours!").
--   * A new Ask sent privately: the recipient.
--   * A new Ask posted to a Block: the Block's other members.
--   * A new service Ask that names a trade: pros with that trade within 10 km.

-- ---------------------------------------------------------------------------
-- Device tokens
-- ---------------------------------------------------------------------------

create table public.push_tokens (
  token text primary key check (char_length(token) <= 200),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);

create index push_tokens_user_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;

-- A token belongs to a device. If someone else signs in on the same phone, the token moves
-- to them, so the upsert must be allowed to take over another user's row for the same token.
create or replace function public.register_push_token(device_token text, device_platform text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (device_token, auth.uid(), device_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end;
$$;

create policy "see your own devices" on public.push_tokens
  for select to authenticated using (user_id = auth.uid());
create policy "remove your own devices" on public.push_tokens
  for delete to authenticated using (user_id = auth.uid());

revoke execute on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Ask for a specific kind of pro
-- ---------------------------------------------------------------------------

alter table public.posts
  add column trade text check (char_length(trade) <= 40);

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

create type public.notification_kind as enum ('response', 'message', 'chosen', 'new_ask');

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind public.notification_kind not null,
  title text not null,
  body text,
  -- App route to open when tapped, e.g. /chat/<id>
  url text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  post_id uuid references public.posts (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  read_at timestamptz,
  -- Set by the send-push function: when it was delivered, or why it wasn't.
  pushed_at timestamptz,
  push_status text,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

create policy "see your own notifications" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "mark your own notifications read" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Shorten text for a notification line.
create or replace function public.clip(t text, n integer)
returns text
language sql immutable
as $$ select case when char_length(t) > n then left(t, n - 1) || '…' else t end $$;

-- ---------------------------------------------------------------------------
-- Triggers that create notifications
-- ---------------------------------------------------------------------------

-- New chat message. The first message in a post's chat is the response itself, so the
-- poster gets "Bola can help" rather than a plain message alert.
create or replace function public.notify_on_message()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  sender_name text;
  convo_post public.posts;
  is_first boolean;
begin
  if new.sender_id is null then
    return new; -- system notices; choose_response sends its own alert
  end if;

  select coalesce(display_name, 'A neebo') into sender_name from public.profiles where id = new.sender_id;
  select p.* into convo_post
    from public.conversations c join public.posts p on p.id = c.post_id
    where c.id = new.conversation_id;
  select count(*) = 1 into is_first from public.messages where conversation_id = new.conversation_id;

  if is_first and convo_post.id is not null and convo_post.author_id <> new.sender_id then
    insert into public.notifications (user_id, kind, title, body, url, actor_id, post_id, conversation_id)
    values (
      convo_post.author_id,
      'response',
      case when convo_post.kind = 'ask'
        then sender_name || ' can help'
        else sender_name || ' would like your ' || public.clip(convo_post.title, 40) end,
      public.clip(new.body, 140),
      '/post/' || convo_post.id,
      new.sender_id, convo_post.id, new.conversation_id
    );
  else
    insert into public.notifications (user_id, kind, title, body, url, actor_id, post_id, conversation_id)
    select m.user_id, 'message', sender_name, public.clip(new.body, 140),
           '/chat/' || new.conversation_id, new.sender_id, convo_post.id, new.conversation_id
    from public.conversation_members m
    where m.conversation_id = new.conversation_id and m.user_id <> new.sender_id;
  end if;

  return new;
end;
$$;

create trigger messages_notify
  after insert on public.messages
  for each row execute function public.notify_on_message();

-- The poster chose someone.
create or replace function public.notify_on_chosen()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  p public.posts;
  poster_name text;
begin
  if new.status <> 'chosen' or old.status = 'chosen' then
    return new;
  end if;
  select * into p from public.posts where id = new.post_id;
  select coalesce(display_name, 'A neebo') into poster_name from public.profiles where id = p.author_id;

  insert into public.notifications (user_id, kind, title, body, url, actor_id, post_id, conversation_id)
  values (
    new.responder_id,
    'chosen',
    case when p.kind = 'give' then 'It''s yours!' else poster_name || ' is going with you' end,
    case when p.kind = 'give'
      then poster_name || ' chose you for: ' || public.clip(p.title, 80) || '. Agree where to meet in the chat.'
      else 'For: ' || public.clip(p.title, 80) || '. Agree the details in the chat.' end,
    coalesce('/chat/' || new.conversation_id, '/post/' || p.id),
    p.author_id, p.id, new.conversation_id
  );
  return new;
end;
$$;

create trigger responses_notify_chosen
  after update of status on public.responses
  for each row execute function public.notify_on_chosen();

-- A new Ask goes to the people most likely to help.
create or replace function public.notify_on_new_ask()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  author_name text;
  block_name text;
begin
  if new.kind <> 'ask' then
    return new;
  end if;
  select coalesce(display_name, 'A neebo') into author_name from public.profiles where id = new.author_id;

  if new.audience = 'private' then
    insert into public.notifications (user_id, kind, title, body, url, actor_id, post_id)
    values (new.recipient_id, 'new_ask', author_name || ' asked you', public.clip(new.title, 140),
            '/post/' || new.id, new.author_id, new.id);

  elsif new.audience = 'block' then
    select name into block_name from public.blocks where id = new.block_id;
    insert into public.notifications (user_id, kind, title, body, url, actor_id, post_id)
    select m.user_id, 'new_ask', author_name || ' asked ' || public.clip(block_name, 40),
           public.clip(new.title, 140), '/post/' || new.id, new.author_id, new.id
    from public.block_members m
    where m.block_id = new.block_id and m.user_id <> new.author_id
    limit 500;

  elsif new.audience = 'nearby' and new.trade is not null and new.approx_lat is not null then
    insert into public.notifications (user_id, kind, title, body, url, actor_id, post_id)
    select pr.id, 'new_ask', 'Someone nearby needs ' || lower(new.trade),
           public.clip(new.title, 140) || coalesce(' · ' || new.area_name, ''),
           '/post/' || new.id, new.author_id, new.id
    from public.profiles pr
    where pr.id <> new.author_id
      and new.trade = any (pr.trades)
      and public.distance_km(pr.approx_lat, pr.approx_lng, new.approx_lat, new.approx_lng) <= 10
    order by public.distance_km(pr.approx_lat, pr.approx_lng, new.approx_lat, new.approx_lng)
    limit 50;
  end if;

  return new;
end;
$$;

create trigger posts_notify_new_ask
  after insert on public.posts
  for each row execute function public.notify_on_new_ask();

-- ---------------------------------------------------------------------------
-- Push delivery hook
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end;
$$;

-- Hands each new notification to the send-push Edge Function. Does nothing until both Vault
-- secrets exist, so the app works (with in-app notifications only) before push is set up.
-- pg_net queues the request and sends it after the transaction commits, so posting is never slowed down.
create or replace function public.dispatch_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  fn_url text;
  secret text;
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null
     or to_regclass('vault.decrypted_secrets') is null then
    return new;
  end if;

  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_function_url'$q$ into fn_url;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_webhook_secret'$q$ into secret;
  if fn_url is null or secret is null then
    return new;
  end if;

  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using fn_url,
          jsonb_build_object('notification_id', new.id),
          jsonb_build_object('content-type', 'application/json', 'x-webhook-secret', secret);
  return new;
end;
$$;

create trigger notifications_dispatch_push
  after insert on public.notifications
  for each row execute function public.dispatch_push();

-- Realtime: the app updates its unread badge live.
alter publication supabase_realtime add table public.notifications;
