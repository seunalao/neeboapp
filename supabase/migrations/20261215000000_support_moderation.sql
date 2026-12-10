-- Neebo Stage 1, slice 6: support chat and moderation.
--
-- Everyone can chat with the Neebo team in the app. The team (staff) can review reports,
-- hide posts, suspend accounts and confirm pro associations. Staff are added only with the
-- service role (Supabase dashboard or SQL), never from the app. Every staff action is logged.
-- A suspended account can still read and talk to support (to appeal), but cannot post,
-- respond, chat with neebos or write in Block chats.

alter type public.notification_kind add value if not exists 'support';

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------

create table public.staff (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.staff enable row level security;
-- Staff can see the team list; nobody can change it through the API.
create policy "staff see the team" on public.staff
  for select to authenticated using (exists (select 1 from public.staff s where s.user_id = auth.uid()));
revoke insert, update, delete on public.staff from authenticated, anon;

create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.staff where user_id = auth.uid())
$$;
grant execute on function public.is_staff() to authenticated;

create table public.moderation_log (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles (id),
  action text not null,
  report_id uuid references public.reports (id) on delete set null,
  post_id uuid references public.posts (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
alter table public.moderation_log enable row level security;
create policy "staff read the log" on public.moderation_log
  for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.moderation_log from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Suspensions and hidden posts
-- ---------------------------------------------------------------------------

alter table public.profiles add column suspended_until timestamptz;
alter table public.profiles add column suspension_reason text;
-- (Profile updates are already limited to listed columns, so people can't lift their own.)

alter table public.posts add column hidden_at timestamptz;
alter table public.posts add column hidden_reason text;

-- Authors may edit their post's content and close it; nothing else (not hidden_at, not author).
revoke update on public.posts from authenticated;
grant update (category, title, body, photo_url, status) on public.posts to authenticated;

create or replace function public.is_suspended(target uuid default auth.uid())
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select suspended_until > now() from public.profiles where id = target), false)
$$;
grant execute on function public.is_suspended(uuid) to authenticated;

create or replace function public.block_suspended()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  rec jsonb := to_jsonb(new);
  who uuid := coalesce(rec->>'author_id', rec->>'responder_id', rec->>'sender_id')::uuid;
begin
  if public.is_suspended(who) then
    raise exception 'account_suspended';
  end if;
  return new;
end;
$$;

create trigger posts_block_suspended before insert on public.posts
  for each row execute function public.block_suspended();
create trigger responses_block_suspended before insert on public.responses
  for each row execute function public.block_suspended();
create trigger messages_block_suspended before insert on public.messages
  for each row execute function public.block_suspended();
create trigger block_messages_block_suspended before insert on public.block_messages
  for each row execute function public.block_suspended();

-- Hidden posts disappear for everyone except their author (who sees why) and staff.
create or replace function public.can_see_post(p public.posts)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select
    p.author_id = auth.uid()
    or public.is_staff()
    or (
      p.hidden_at is null
      and p.visible_from <= now()
      and (
        p.audience = 'nearby'
        or (p.audience = 'private' and p.recipient_id = auth.uid())
        or (p.audience = 'block' and exists (
          select 1 from public.block_members m where m.block_id = p.block_id and m.user_id = auth.uid()
        ))
      )
    )
$$;

-- You can't respond to a hidden post (respond_to_post checks can_see_post for others,
-- but staff can see hidden posts, so block it here too).
create or replace function public.block_hidden_response()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.posts where id = new.post_id and hidden_at is not null) then
    raise exception 'post_not_found';
  end if;
  return new;
end;
$$;
create trigger responses_block_hidden before insert on public.responses
  for each row execute function public.block_hidden_response();

-- ---------------------------------------------------------------------------
-- Reports: staff work through them
-- ---------------------------------------------------------------------------

alter table public.reports add column status text not null default 'open'
  check (status in ('open', 'actioned', 'dismissed'));
alter table public.reports add column reviewed_by uuid references public.profiles (id);
alter table public.reports add column reviewed_at timestamptz;
alter table public.reports add column resolution text;
create index reports_open_idx on public.reports (created_at) where status = 'open';

-- Reporters can only file reports with the basics; the review columns are staff-only.
revoke insert, update on public.reports from authenticated;
grant insert (reporter_id, post_id, reported_user_id, conversation_id, reason, details) on public.reports to authenticated;

create policy "staff see reports" on public.reports
  for select to authenticated using (public.is_staff());
create policy "see reports you filed" on public.reports
  for select to authenticated using (reporter_id = auth.uid());

-- Everything a reviewer needs on one row.
create or replace function public.staff_reports(only_status text default 'open')
returns table (
  id uuid,
  reason text,
  details text,
  status text,
  created_at timestamptz,
  reporter_name text,
  reported_user_id uuid,
  reported_name text,
  reported_suspended_until timestamptz,
  post_id uuid,
  post_title text,
  post_body text,
  post_hidden boolean,
  conversation_id uuid,
  earlier_reports bigint
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  return query
  select r.id, r.reason, r.details, r.status, r.created_at,
         rp.display_name,
         coalesce(r.reported_user_id, p.author_id),
         ru.display_name,
         ru.suspended_until,
         p.id, p.title, p.body, p.hidden_at is not null,
         r.conversation_id,
         (select count(*) from public.reports o
           where o.id <> r.id and o.reported_user_id = coalesce(r.reported_user_id, p.author_id))
  from public.reports r
  left join public.profiles rp on rp.id = r.reporter_id
  left join public.posts p on p.id = r.post_id
  left join public.profiles ru on ru.id = coalesce(r.reported_user_id, p.author_id)
  where only_status is null or r.status = only_status
  order by r.created_at
  limit 100;
end;
$$;
grant execute on function public.staff_reports(text) to authenticated;

-- One call to act on a report: dismiss it, hide the post, and/or suspend the person.
create or replace function public.resolve_report(
  target_report uuid,
  hide_post boolean default false,
  suspend_days integer default 0,
  note text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.reports;
  offender uuid;
  acted boolean := hide_post or suspend_days > 0;
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  select * into r from public.reports where id = target_report;
  if r.id is null then
    raise exception 'report_not_found';
  end if;
  offender := coalesce(r.reported_user_id, (select author_id from public.posts where id = r.post_id));

  if hide_post then
    if r.post_id is null then
      raise exception 'no_post_to_hide';
    end if;
    perform public.set_post_hidden(r.post_id, true, coalesce(note, r.reason));
  end if;
  if suspend_days > 0 then
    if offender is null then
      raise exception 'no_user_to_suspend';
    end if;
    perform public.suspend_user(offender, suspend_days, coalesce(note, r.reason));
  end if;

  update public.reports
  set status = case when acted then 'actioned' else 'dismissed' end,
      reviewed_by = auth.uid(), reviewed_at = now(), resolution = nullif(trim(note), '')
  where id = r.id;
  insert into public.moderation_log (staff_id, action, report_id, post_id, user_id, note)
  values (auth.uid(), case when acted then 'resolve_report' else 'dismiss_report' end, r.id, r.post_id, offender, note);
end;
$$;
grant execute on function public.resolve_report(uuid, boolean, integer, text) to authenticated;

create or replace function public.set_post_hidden(target_post uuid, hide boolean, reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.posts;
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  update public.posts
  set hidden_at = case when hide then now() else null end,
      hidden_reason = case when hide then nullif(trim(reason), '') else null end
  where id = target_post
  returning * into p;
  if p.id is null then
    raise exception 'post_not_found';
  end if;
  insert into public.moderation_log (staff_id, action, post_id, user_id, note)
  values (auth.uid(), case when hide then 'hide_post' else 'unhide_post' end, p.id, p.author_id, reason);
  if hide then
    insert into public.notifications (user_id, kind, title, body, url, post_id)
    values (p.author_id, 'support', 'Your post was removed',
            'The Neebo team removed "' || public.clip(p.title, 60) || '" for breaking the house rules. Message us if you think this was a mistake.',
            '/support', p.id);
  end if;
end;
$$;
grant execute on function public.set_post_hidden(uuid, boolean, text) to authenticated;

-- days = 0 lifts a suspension.
create or replace function public.suspend_user(target_user uuid, days integer, reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  if target_user = auth.uid() then
    raise exception 'cannot_suspend_self';
  end if;
  if days < 0 or days > 3650 then
    raise exception 'invalid_days';
  end if;
  update public.profiles
  set suspended_until = case when days > 0 then now() + make_interval(days => days) else null end,
      suspension_reason = case when days > 0 then nullif(trim(reason), '') else null end
  where id = target_user;
  if not found then
    raise exception 'user_not_found';
  end if;
  insert into public.moderation_log (staff_id, action, user_id, note)
  values (auth.uid(), case when days > 0 then 'suspend' else 'unsuspend' end, target_user,
          case when days > 0 then days || ' days. ' else '' end || coalesce(reason, ''));
  insert into public.notifications (user_id, kind, title, body, url)
  values (target_user, 'support',
          case when days > 0 then 'Your account is on hold' else 'Your account is active again' end,
          case when days > 0
            then 'You can’t post or chat for ' || days || case when days = 1 then ' day' else ' days' end || ' because of a house-rules report. Message the Neebo team if you think this is a mistake.'
            else 'Welcome back. Please keep to the house rules.' end,
          '/support');
end;
$$;
grant execute on function public.suspend_user(uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Pro associations: staff confirm them
-- ---------------------------------------------------------------------------

create or replace function public.confirm_association(target_user uuid, confirmed boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  assoc text;
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  update public.pro_profiles set association_confirmed = confirmed
  where user_id = target_user and association is not null
  returning association into assoc;
  if assoc is null then
    raise exception 'not_a_pro';
  end if;
  insert into public.moderation_log (staff_id, action, user_id, note)
  values (auth.uid(), case when confirmed then 'confirm_association' else 'unconfirm_association' end, target_user, assoc);
  if confirmed then
    insert into public.notifications (user_id, kind, title, body, url)
    values (target_user, 'support', 'Association confirmed',
            'The Neebo team confirmed your membership of ' || assoc || '. Your pro page now shows a tick.',
            '/pro/' || target_user);
  end if;
end;
$$;
grant execute on function public.confirm_association(uuid, boolean) to authenticated;

create or replace function public.pending_associations()
returns table (user_id uuid, display_name text, business_name text, trade text, association text, updated_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  return query
  select pp.user_id, pr.display_name, pp.business_name, pp.trade, pp.association, pp.updated_at
  from public.pro_profiles pp join public.profiles pr on pr.id = pp.user_id
  where pp.association is not null and not pp.association_confirmed
  order by pp.updated_at;
end;
$$;
grant execute on function public.pending_associations() to authenticated;

-- ---------------------------------------------------------------------------
-- Support chat: one thread per person with the Neebo team
-- ---------------------------------------------------------------------------

create table public.support_threads (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'resolved')),
  last_message_at timestamptz not null default now(),
  user_last_read_at timestamptz not null default now(),
  staff_last_read_at timestamptz not null default 'epoch'
);

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_user_id uuid not null references public.support_threads (user_id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  from_staff boolean not null default false,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index support_messages_thread_idx on public.support_messages (thread_user_id, created_at);

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;

create policy "see your support thread" on public.support_threads
  for select to authenticated using (user_id = auth.uid() or public.is_staff());
revoke insert, update, delete on public.support_threads from authenticated;

create policy "see your support messages" on public.support_messages
  for select to authenticated using (thread_user_id = auth.uid() or public.is_staff());
create policy "write in your support thread" on public.support_messages
  for insert to authenticated with check (
    sender_id = auth.uid() and (thread_user_id = auth.uid() or public.is_staff())
  );
revoke update, delete on public.support_messages from authenticated;
revoke insert on public.support_messages from authenticated;
grant insert (thread_user_id, sender_id, body) on public.support_messages to authenticated;

-- Opening support makes sure your thread exists.
create or replace function public.open_support()
returns void
language sql security definer set search_path = ''
as $$
  insert into public.support_threads (user_id) values (auth.uid())
  on conflict (user_id) do update set user_last_read_at = now()
$$;
grant execute on function public.open_support() to authenticated;

create or replace function public.mark_support_read(thread uuid default auth.uid())
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if thread = auth.uid() then
    update public.support_threads set user_last_read_at = now() where user_id = thread;
  elsif public.is_staff() then
    update public.support_threads set staff_last_read_at = now() where user_id = thread;
  else
    raise exception 'staff_only';
  end if;
end;
$$;
grant execute on function public.mark_support_read(uuid) to authenticated;

create or replace function public.on_support_message()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- A message in someone else's thread can only come from staff (RLS checks that too).
  new.from_staff := new.sender_id <> new.thread_user_id;
  insert into public.support_threads (user_id, last_message_at) values (new.thread_user_id, new.created_at)
  on conflict (user_id) do update set last_message_at = excluded.last_message_at,
    status = case when new.from_staff then public.support_threads.status else 'open' end;
  if new.from_staff then
    insert into public.notifications (user_id, kind, title, body, url)
    values (new.thread_user_id, 'support', 'Neebo team', public.clip(new.body, 140), '/support');
  end if;
  return new;
end;
$$;
create trigger support_messages_before before insert on public.support_messages
  for each row execute function public.on_support_message();

-- Staff inbox: every thread, unread first.
create or replace function public.support_inbox()
returns table (user_id uuid, display_name text, status text, last_message_at timestamptz, last_body text, unread boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  return query
  select t.user_id, p.display_name, t.status, t.last_message_at,
         (select m.body from public.support_messages m where m.thread_user_id = t.user_id order by m.created_at desc limit 1),
         exists (select 1 from public.support_messages m
                 where m.thread_user_id = t.user_id and not m.from_staff and m.created_at > t.staff_last_read_at)
  from public.support_threads t join public.profiles p on p.id = t.user_id
  where exists (select 1 from public.support_messages m where m.thread_user_id = t.user_id)
  order by 6 desc, t.last_message_at desc
  limit 200;
end;
$$;
grant execute on function public.support_inbox() to authenticated;

create or replace function public.set_support_status(thread uuid, new_status text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'staff_only';
  end if;
  update public.support_threads set status = new_status where user_id = thread;
end;
$$;
grant execute on function public.set_support_status(uuid, text) to authenticated;

alter publication supabase_realtime add table public.support_messages;
