-- Behaviour tests for private details: only you can see or change your email.
\set ON_ERROR_STOP on
set client_min_messages = warning;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.private_details (email) values ('ada@example.com');
update public.private_details set email = 'ada@example.org' where user_id = auth.uid();
do $$ begin
  assert (select email from public.private_details) = 'ada@example.org', 'FAIL: Ada can''t read her email';
  begin
    update public.private_details set email = 'not an email' where user_id = auth.uid();
    raise exception 'FAIL: saved an invalid email';
  exception when check_violation then null; end;
  begin
    insert into public.private_details (user_id, email) values ('00000000-0000-0000-0000-00000000000b', 'x@y.co');
    raise exception 'FAIL: added details for someone else';
  exception when insufficient_privilege then null; end;
end $$;

-- Bola can't see or change Ada's email.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
update public.private_details set email = 'bola@example.com';
do $$ begin
  assert (select count(*) from public.private_details) = 0, 'FAIL: Bola can see Ada''s email';
end $$;
reset role;
do $$ begin
  assert (select email from public.private_details) = 'ada@example.org', 'FAIL: Bola changed Ada''s email';
end $$;
