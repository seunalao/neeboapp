-- Contact details only you can see. Profiles are visible to every signed-in neebo, so the
-- email address lives in its own table that nobody else can read.

create table public.private_details (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  updated_at timestamptz not null default now()
);

alter table public.private_details enable row level security;

create policy "you can see your own private details" on public.private_details
  for select to authenticated using (user_id = auth.uid());
create policy "you can add your own private details" on public.private_details
  for insert to authenticated with check (user_id = auth.uid());
create policy "you can change your own private details" on public.private_details
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
