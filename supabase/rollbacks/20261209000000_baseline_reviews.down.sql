-- ROLLBACK của 20261209000000_baseline_reviews.sql
-- ⚠️ HUỶ DỮ LIỆU: xoá toàn bộ bảng public.profiles và public.reviews (mất mọi review + hồ sơ).
-- Supabase CLI KHÔNG tự chạy thư mục rollbacks/. File này chỉ chạy tay, và CHỈ trên Supabase DEVELOPMENT project.
--
-- Cách chạy (cùng một phiên, ví dụ dán cả hai dòng vào SQL Editor của project DEV):
--   select set_config('app.allow_destructive_rollback', 'yes', false);
--   <dán nội dung file này>

do $$
begin
  if coalesce(current_setting('app.allow_destructive_rollback', true), '') <> 'yes' then
    raise exception 'Rollback bị chặn. Đặt app.allow_destructive_rollback=yes trong phiên này (chỉ trên project DEV).';
  end if;
end $$;

begin;

drop view     if exists public.reviews_public;

drop trigger  if exists reviews_rules            on public.reviews;
drop trigger  if exists on_auth_user_created     on auth.users;
drop trigger  if exists on_auth_user_confirmed   on auth.users;

drop table    if exists public.reviews;
drop table    if exists public.profiles;

drop function if exists public.enforce_review_rules();
drop function if exists public.sync_verified();
drop function if exists public.handle_new_user();

commit;
