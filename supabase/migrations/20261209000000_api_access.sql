-- Let the app's API roles reach the tables and functions the later migrations create.
--
-- Older Supabase projects granted this automatically. Newer projects expose nothing to the Data API
-- until it's granted, so without this every request fails with 403. Access is still limited:
-- every table has row-level security, and later migrations revoke or narrow what each role can do
-- (column-level grants, functions only the service role may call).
grant usage on schema public to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
