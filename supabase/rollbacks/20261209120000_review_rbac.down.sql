-- ROLLBACK của 20261209120000_review_rbac.sql  → đưa DB về đúng trạng thái baseline (20261209000000).
-- ⚠️ HUỶ DỮ LIỆU: xoá bảng admin_roles (mất danh sách Admin) và review_moderation_log (mất nhật ký kiểm duyệt).
-- ⚠️ KHÔI PHỤC LẠI quyền tự xoá review của thành viên và các quyền mặc định rộng của anon/authenticated (đúng như baseline).
-- Dữ liệu reviews/profiles KHÔNG bị đụng tới. Chỉ chạy tay trên Supabase DEVELOPMENT project; Supabase CLI không tự chạy thư mục rollbacks/.
--
--   select set_config('app.allow_destructive_rollback', 'yes', false);
--   <dán nội dung file này>

do $$
begin
  if coalesce(current_setting('app.allow_destructive_rollback', true), '') <> 'yes' then
    raise exception 'Rollback bị chặn. Đặt app.allow_destructive_rollback=yes trong phiên này (chỉ trên project DEV).';
  end if;
end $$;

begin;

-- hàm + policy phụ thuộc is_admin()
drop function if exists public.admin_delete_review(uuid);
drop function if exists public.admin_set_review_status(uuid, text);
drop policy   if exists "reviews_select_admin"  on public.reviews;
drop policy   if exists "profiles_select_admin" on public.profiles;
drop function if exists public.is_admin();

drop table if exists public.review_moderation_log;
drop table if exists public.admin_roles;

-- trigger function về bản baseline
create or replace function public.enforce_review_rules() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    new.user_id := coalesce(auth.uid(), new.user_id);
    new.status := 'pending';      -- người dùng không tự duyệt được; sửa review => duyệt lại
    new.is_demo := false;
    new.content := btrim(new.content);
    new.title := nullif(btrim(coalesce(new.title, '')), '');
    if tg_op = 'UPDATE' then
      new.user_id := old.user_id;
      new.created_at := old.created_at;
      if old.updated_at > now() - interval '30 seconds' then
        raise exception 'rate_limited' using hint = 'Vui lòng đợi 30 giây giữa hai lần gửi.';
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- policy tự xoá + quyền mặc định của baseline
drop policy if exists "reviews_delete_own" on public.reviews;
create policy "reviews_delete_own" on public.reviews for delete to authenticated using (user_id = auth.uid());

revoke insert (rating, title, content), update (rating, title, content) on public.reviews from authenticated;   -- bỏ quyền theo cột của migration
grant all on table public.reviews        to anon, authenticated;
grant all on table public.profiles       to anon, authenticated;
grant all on table public.reviews_public to anon, authenticated;
grant execute on function public.handle_new_user()      to public, anon, authenticated;
grant execute on function public.sync_verified()        to public, anon, authenticated;
grant execute on function public.enforce_review_rules() to public, anon, authenticated;

commit;
