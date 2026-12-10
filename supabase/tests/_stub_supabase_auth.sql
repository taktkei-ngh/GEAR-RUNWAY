-- ⚠️ CHỈ DÙNG TRÊN POSTGRES THUẦN (máy test/scratch). TUYỆT ĐỐI KHÔNG chạy trên Supabase.
-- Giả lập tối thiểu những gì Supabase có sẵn: schema auth, auth.users, auth.uid(), auth.role(), role anon/authenticated
-- và default privileges của schema public, để chạy migration + test RLS mà không cần Docker/Supabase.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon')          then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb,
  email_confirmed_at timestamptz
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') $$;

grant usage on schema auth   to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables    to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
