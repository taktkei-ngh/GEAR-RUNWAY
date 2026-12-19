-- ⚠️ CHỈ DÙNG TRÊN POSTGRES THUẦN (máy test/scratch). TUYỆT ĐỐI KHÔNG chạy trên Supabase (cloud hoặc `supabase start`).
-- Giả lập tối thiểu những gì Supabase có sẵn: schema auth, auth.users, auth.uid(), auth.role(), role anon/authenticated/authenticator
-- và default privileges của schema public, để chạy migration + test RLS mà không cần Docker/Supabase.
-- Tệp nằm NGOÀI thư mục supabase/ để Supabase CLI (vd `supabase test db`) không bao giờ tự thực thi nó.

-- Chốt chặn 1: từ chối nếu thấy dấu hiệu Supabase thật (các role này luôn tồn tại trên mọi project/stack của Supabase)
do $$
begin
  if exists (select 1 from pg_roles where rolname in ('supabase_admin', 'supabase_auth_admin', 'supabase_storage_admin', 'dashboard_user', 'pgbouncer')) then
    raise exception 'REFUSED: đây là database Supabase. Tệp stub này chỉ dành cho Postgres thuần.';
  end if;
  -- Chốt chặn 2: tên database phải chứa "scratch"
  if current_database() not like '%scratch%' then
    raise exception 'REFUSED: tên database (%) không chứa "scratch".', current_database();
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon')          then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator nologin noinherit; end if;
end $$;
grant anon, authenticated to authenticator;   -- giống Supabase: PostgREST đăng nhập bằng authenticator rồi SET ROLE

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
