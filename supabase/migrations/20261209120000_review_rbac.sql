-- ============================================================
--  Phase 0.1 – Phân quyền đánh giá + Admin RBAC
--  Khách : chỉ đọc reviews_public (approved, không demo)
--  Thành viên : gửi + xem + sửa review CỦA MÌNH; KHÔNG xoá; không đụng các cột quản trị
--  Admin : xem mọi review, duyệt / từ chối / xoá qua hàm RPC (bảng admin_roles)
--  Không đổi cấu trúc hay dữ liệu của reviews/profiles hiện có. Không chứa dữ liệu admin (cấp admin = bước tay, xem docs/backend/PHASE-0.1.md).
-- ============================================================

-- 1) Bảng phân quyền Admin: chỉ chủ project (SQL Editor / service_role) ghi được. API (anon/authenticated) KHÔNG có quyền nào.
create table if not exists public.admin_roles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role       text not null default 'admin' check (role in ('admin')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.admin_roles enable row level security;   -- không tạo policy nào => mặc định chặn hết
revoke all on table public.admin_roles from anon, authenticated;

-- 2) Nhật ký kiểm duyệt (chỉ ghi bởi các hàm admin bên dưới; không ai đọc/ghi được qua API)
create table if not exists public.review_moderation_log (
  id              bigint generated always as identity primary key,
  review_id       uuid not null,                                   -- không FK: vẫn giữ vết sau khi review bị xoá
  author_id       uuid,
  action          text not null check (action in ('approved','rejected','pending','deleted')),
  previous_status text,
  admin_id        uuid references auth.users(id) on delete set null,
  snapshot        jsonb,                                           -- nội dung review khi bị xoá (để khôi phục nếu xoá nhầm)
  created_at      timestamptz not null default now()
);
create index if not exists review_moderation_log_review on public.review_moderation_log (review_id, created_at desc);
alter table public.review_moderation_log enable row level security;
revoke all on table public.review_moderation_log from anon, authenticated;
revoke all on sequence public.review_moderation_log_id_seq from anon, authenticated;

-- 3) is_admin(): nguồn sự thật DUY NHẤT là bảng admin_roles + auth.uid() (từ JWT đã ký).
--    Không đọc user_metadata / claim tuỳ ý / tham số do client gửi.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.admin_roles where user_id = auth.uid() and role = 'admin')
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 4) Trigger chống giả mạo: áp dụng khi request đi qua API (role thật của phiên là anon/authenticated).
--    Dựa vào current_user (không dựa vào claim do client điều khiển). Owner / Table Editor / service_role / hàm admin (SECURITY DEFINER) thì bỏ qua.
create or replace function public.enforce_review_rules() returns trigger
language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated') then
    new.user_id := coalesce(auth.uid(), new.user_id);
    new.status := 'pending';      -- thành viên không tự duyệt được; sửa review => duyệt lại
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
    new.updated_at := now();
  elsif tg_op = 'UPDATE' and (new.rating, new.title, new.content) is not distinct from (old.rating, old.title, old.content) then
    new.updated_at := old.updated_at;   -- kiểm duyệt không làm đổi "ngày sửa" của khách
  else
    new.updated_at := now();
  end if;
  return new;
end $$;

-- 5) RLS: bỏ quyền tự xoá; thêm quyền đọc cho Admin
drop policy if exists "reviews_delete_own"    on public.reviews;
drop policy if exists "reviews_select_admin"  on public.reviews;
drop policy if exists "profiles_select_admin" on public.profiles;
create policy "reviews_select_admin"  on public.reviews  for select to authenticated using (public.is_admin());
create policy "profiles_select_admin" on public.profiles for select to authenticated using (public.is_admin());

-- 6) GRANT (lớp bảo vệ thứ hai, độc lập với RLS). Supabase mặc định cấp ALL cho anon/authenticated => thu lại và cấp đúng nhu cầu.
revoke all on table public.reviews  from anon, authenticated;
revoke all on table public.profiles from anon, authenticated;
grant select on public.reviews  to authenticated;                         -- bị RLS giới hạn: chỉ review của mình (hoặc tất cả nếu admin)
grant insert (rating, title, content) on public.reviews to authenticated; -- user_id/status/is_demo… do server gán
grant update (rating, title, content) on public.reviews to authenticated; -- không có DELETE
grant select on public.profiles to authenticated;                         -- chỉ hồ sơ của mình (hoặc tất cả nếu admin); không ghi được

revoke all on table public.reviews_public from anon, authenticated;
grant select on public.reviews_public to anon, authenticated;

revoke execute on function public.handle_new_user()      from public, anon, authenticated;
revoke execute on function public.sync_verified()        from public, anon, authenticated;
revoke execute on function public.enforce_review_rules() from public, anon, authenticated;

-- 7) Hàm RPC cho Admin (admin và thành viên dùng chung role DB "authenticated" nên quyền theo cột không phân biệt được => dùng hàm kiểm tra is_admin())
create or replace function public.admin_set_review_status(p_review_id uuid, p_status text)
returns public.reviews
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.reviews; prev text;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('approved','rejected','pending') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  select status into prev from public.reviews where id = p_review_id for update;
  if not found then raise exception 'review_not_found' using errcode = 'P0002'; end if;
  update public.reviews set status = p_status where id = p_review_id returning * into r;
  insert into public.review_moderation_log (review_id, author_id, action, previous_status, admin_id)
    values (r.id, r.user_id, p_status, prev, auth.uid());
  return r;
end $$;

create or replace function public.admin_delete_review(p_review_id uuid)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.reviews;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.reviews where id = p_review_id returning * into r;
  if not found then return false; end if;
  insert into public.review_moderation_log (review_id, author_id, action, previous_status, admin_id, snapshot)
    values (r.id, r.user_id, 'deleted', r.status, auth.uid(),
            jsonb_build_object('rating', r.rating, 'title', r.title, 'content', r.content, 'created_at', r.created_at));
  return true;
end $$;

revoke all on function public.admin_set_review_status(uuid, text) from public, anon;
revoke all on function public.admin_delete_review(uuid)           from public, anon;
grant execute on function public.admin_set_review_status(uuid, text) to authenticated;
grant execute on function public.admin_delete_review(uuid)           to authenticated;
