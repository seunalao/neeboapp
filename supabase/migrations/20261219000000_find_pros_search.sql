-- Find a pro by typing: "Others" lets people search for a kind of pro that isn't in the list,
-- matching the trade, business name, services and bio.

drop function if exists public.find_pros(text, double precision, double precision, double precision);

create function public.find_pros(
  only_trade text default null,
  my_lat double precision default null,
  my_lng double precision default null,
  radius_km double precision default 20,
  search text default null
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
  with q as (
    -- Typed text is matched literally: % and _ have no special meaning.
    select nullif('%' || replace(replace(replace(btrim(coalesce(search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%', '%%') as pattern
  )
  select pp.user_id, pr.display_name, pp.business_name, pp.trade, pr.area_name,
         public.distance_km(public.coarsen(my_lat), public.coarsen(my_lng), pr.approx_lat, pr.approx_lng) as dist,
         pp.rating_avg, pp.rating_count, pp.jobs_done, pp.association, pp.association_confirmed,
         pp.work_photos[1]
  from public.pro_profiles pp
  join public.profiles pr on pr.id = pp.user_id
  cross join q
  where pp.available
    and pp.user_id <> auth.uid()
    and (only_trade is null or pp.trade = only_trade)
    and (q.pattern is null
         or pp.trade ilike q.pattern
         or pp.business_name ilike q.pattern
         or pp.services ilike q.pattern
         or pp.bio ilike q.pattern)
    and (my_lat is null or public.distance_km(my_lat, my_lng, pr.approx_lat, pr.approx_lng) <= radius_km)
  order by
    -- Rated pros first (by a rating that doesn't over-reward a single 5-star review), then closest.
    (coalesce(pp.rating_avg, 0) * pp.rating_count + 3 * 2) / (pp.rating_count + 2) desc,
    dist nulls last
  limit 50
$$;

grant execute on function public.find_pros(text, double precision, double precision, double precision, text) to authenticated;
