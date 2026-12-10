-- Neebo Stage 1, slice 5: simple pro profiles (Serve).
--
-- Artisans, technicians, professionals and businesses get a public profile: trade, bio, work
-- photos and ratings. Ratings come only from completed help: you can rate a pro once per job,
-- after choosing them on one of your asks. Customers pay pros directly; Neebo never handles it.
-- Association membership is self-reported until the Neebo team confirms it.

create table public.pro_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  business_name text check (char_length(business_name) <= 80),
  trade text not null check (char_length(trade) between 2 and 40),
  bio text check (char_length(bio) <= 1000),
  services text check (char_length(services) <= 500),
  association text check (char_length(association) <= 120),
  -- Set only by the Neebo team (service role), never by the pro.
  association_confirmed boolean not null default false,
  work_photos text[] not null default '{}' check (coalesce(array_length(work_photos, 1), 0) <= 6),
  available boolean not null default true,
  rating_avg numeric(2, 1),
  rating_count integer not null default 0,
  jobs_done integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index pro_profiles_trade_idx on public.pro_profiles (trade);

alter table public.pro_profiles enable row level security;

create policy "pro profiles are visible to signed-in users" on public.pro_profiles
  for select to authenticated using (true);
create policy "set up your own pro profile" on public.pro_profiles
  for insert to authenticated with check (user_id = auth.uid());
create policy "edit your own pro profile" on public.pro_profiles
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "remove your own pro profile" on public.pro_profiles
  for delete to authenticated using (user_id = auth.uid());

revoke insert, update on public.pro_profiles from authenticated;
grant insert (user_id, business_name, trade, bio, services, association, work_photos, available)
  on public.pro_profiles to authenticated;
grant update (business_name, trade, bio, services, association, work_photos, available)
  on public.pro_profiles to authenticated;

-- Changing the association name un-confirms it.
create or replace function public.pro_profile_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.association is distinct from old.association then
    new.association_confirmed := false;
  end if;
  return new;
end;
$$;

create trigger pro_profiles_touch
  before update on public.pro_profiles
  for each row execute function public.pro_profile_touch();

-- ---------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  pro_id uuid not null references public.pro_profiles (user_id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id) on delete cascade,
  response_id uuid not null unique references public.responses (id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);

create index reviews_pro_idx on public.reviews (pro_id, created_at desc);

alter table public.reviews enable row level security;
create policy "reviews are visible to signed-in users" on public.reviews
  for select to authenticated using (true);

create or replace function public.refresh_pro_rating()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  pro uuid := coalesce(new.pro_id, old.pro_id);
begin
  update public.pro_profiles pp
    set rating_avg = s.avg, rating_count = s.n
    from (select round(avg(rating)::numeric, 1) as avg, count(*)::integer as n from public.reviews where pro_id = pro) s
    where pp.user_id = pro;
  return null;
end;
$$;

create trigger reviews_refresh_rating
  after insert or update or delete on public.reviews
  for each row execute function public.refresh_pro_rating();

-- Rate a pro you chose on one of your asks. One review per job; you can update it.
create or replace function public.review_pro(target_response uuid, stars integer, note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.responses;
  p public.posts;
begin
  select * into r from public.responses where id = target_response;
  select * into p from public.posts where id = r.post_id;
  if r.id is null or p.author_id is distinct from auth.uid() or p.kind <> 'ask' then
    raise exception 'not_your_job';
  end if;
  if r.status <> 'chosen' then
    raise exception 'job_not_done';
  end if;
  if not exists (select 1 from public.pro_profiles where user_id = r.responder_id) then
    raise exception 'not_a_pro';
  end if;
  if stars < 1 or stars > 5 then
    raise exception 'invalid_rating';
  end if;

  insert into public.reviews (pro_id, reviewer_id, response_id, rating, comment)
  values (r.responder_id, auth.uid(), r.id, stars, nullif(trim(note), ''))
  on conflict (response_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now();
end;
$$;

-- Count completed jobs for pros: every time a pro is chosen on an ask.
create or replace function public.count_pro_job()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'chosen' and old.status <> 'chosen'
     and exists (select 1 from public.posts where id = new.post_id and kind = 'ask') then
    update public.pro_profiles set jobs_done = jobs_done + 1 where user_id = new.responder_id;
  end if;
  return new;
end;
$$;

create trigger responses_count_pro_job
  after update of status on public.responses
  for each row execute function public.count_pro_job();

-- ---------------------------------------------------------------------------
-- Finding pros, and messaging one directly
-- ---------------------------------------------------------------------------

create or replace function public.find_pros(
  only_trade text default null,
  my_lat double precision default null,
  my_lng double precision default null,
  radius_km double precision default 20
)
returns table (
  user_id uuid,
  display_name text,
  business_name text,
  trade text,
  area_name text,
  distance_km double precision,
  rating_avg numeric,
  rating_count integer,
  jobs_done integer,
  association text,
  association_confirmed boolean,
  photo_url text
)
language sql stable security invoker set search_path = ''
as $$
  select pp.user_id, pr.display_name, pp.business_name, pp.trade, pr.area_name,
         public.distance_km(public.coarsen(my_lat), public.coarsen(my_lng), pr.approx_lat, pr.approx_lng) as dist,
         pp.rating_avg, pp.rating_count, pp.jobs_done, pp.association, pp.association_confirmed,
         pp.work_photos[1]
  from public.pro_profiles pp
  join public.profiles pr on pr.id = pp.user_id
  where pp.available
    and pp.user_id <> auth.uid()
    and (only_trade is null or pp.trade = only_trade)
    and (my_lat is null or public.distance_km(my_lat, my_lng, pr.approx_lat, pr.approx_lng) <= radius_km)
  order by
    -- Rated pros first (by a rating that doesn't over-reward a single 5-star review), then closest.
    (coalesce(pp.rating_avg, 0) * pp.rating_count + 3 * 2) / (pp.rating_count + 2) desc,
    dist nulls last
  limit 50
$$;

grant execute on function public.find_pros(text, double precision, double precision, double precision) to authenticated;

-- Open (or reuse) a private chat with a pro, or with someone who shares a Block with you.
create or replace function public.start_chat(other_user uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  convo uuid;
begin
  if me is null then
    raise exception 'not_authenticated';
  end if;
  if other_user = me then
    raise exception 'cannot_chat_with_self';
  end if;
  if not exists (select 1 from public.pro_profiles where user_id = other_user)
     and not exists (
       select 1 from public.block_members a join public.block_members b on a.block_id = b.block_id
       where a.user_id = me and b.user_id = other_user) then
    raise exception 'cannot_start_chat';
  end if;

  select c.id into convo
  from public.conversations c
  join public.conversation_members a on a.conversation_id = c.id and a.user_id = me
  join public.conversation_members b on b.conversation_id = c.id and b.user_id = other_user
  where c.post_id is null
  limit 1;

  if convo is null then
    insert into public.conversations (post_id) values (null) returning id into convo;
    insert into public.conversation_members (conversation_id, user_id) values (convo, me), (convo, other_user);
  end if;
  return convo;
end;
$$;

revoke execute on function public.review_pro(uuid, integer, text) from public, anon;
revoke execute on function public.start_chat(uuid) from public, anon;
grant execute on function public.review_pro(uuid, integer, text) to authenticated;
grant execute on function public.start_chat(uuid) to authenticated;
