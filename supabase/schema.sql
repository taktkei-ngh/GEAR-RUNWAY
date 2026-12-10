-- ============================================================
--  GEAR RUNWAY – Database schema (Supabase) – TRẠNG THÁI HIỆN TẠI sau migration 20261209120000_review_rbac
--  Tệp tổng hợp để đọc/khởi tạo project mới. NGUỒN SỰ THẬT khi thay đổi DB là thư mục migrations/.
--  Mỗi khi thêm migration, cập nhật tệp này cho khớp; tests/run-local-tests.sh kiểm tra schema.sql ≡ baseline + migrations.
--  (Bản schema.sql gốc, chỉ có reviews, nay nằm ở migrations/20261209000000_baseline_reviews.sql.)
--  Chạy được trên project mới hoặc project đã có baseline (idempotent). Chỉ chạy trên project DEVELOPMENT khi chưa có quyết định khác.
--  Đăng nhập: Supabase Auth (Authentication → Providers: Google và/hoặc Email).
--  Phân quyền: Khách chỉ đọc reviews_public; thành viên gửi/xem/sửa review CỦA MÌNH, không xoá;
--  Admin (bảng admin_roles, cấp bằng SQL bởi chủ project) xem/duyệt/từ chối/xoá qua hàm admin_* .
-- ============================================================

-- 1) Hồ sơ công khai tối thiểu (KHÔNG chứa email)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  verified boolean not null default false
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url, verified)
  values (
    new.id,
    nullif(left(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''), 60), ''),
    new.raw_user_meta_data->>'avatar_url',
    new.email_confirmed_at is not null
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.sync_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set verified = (new.email_confirmed_at is not null) where id = new.id;
  return new;
end $$;
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users for each row execute function public.sync_verified();

-- 2) Bảng reviews: mỗi tài khoản đúng 1 review (unique user_id)
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  title text check (title is null or char_length(title) <= 100),
  content text not null check (char_length(content) between 10 and 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reviews_status_created on public.reviews (status, created_at desc);

-- 3) Bảng phân quyền Admin: chỉ chủ project ghi được (SQL Editor / service_role). API không có quyền nào.
create table if not exists public.admin_roles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role       text not null default 'admin' check (role in ('admin')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.admin_roles enable row level security;   -- không có policy => chặn hết
revoke all on table public.admin_roles from anon, authenticated;

-- 4) Nhật ký kiểm duyệt (chỉ ghi bởi hàm admin_*)
create table if not exists public.review_moderation_log (
  id              bigint generated always as identity primary key,
  review_id       uuid not null,
  author_id       uuid,
  action          text not null check (action in ('approved','rejected','pending','deleted')),
  previous_status text,
  admin_id        uuid references auth.users(id) on delete set null,
  snapshot        jsonb,
  created_at      timestamptz not null default now()
);
create index if not exists review_moderation_log_review on public.review_moderation_log (review_id, created_at desc);
alter table public.review_moderation_log enable row level security;
revoke all on table public.review_moderation_log from anon, authenticated;
revoke all on sequence public.review_moderation_log_id_seq from anon, authenticated;

-- 5) is_admin(): chỉ dựa vào admin_roles + auth.uid() (JWT đã ký); không tin dữ liệu client
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.admin_roles where user_id = auth.uid() and role = 'admin')
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 6) Chặn giả mạo + chống spam (chạy ở server; áp dụng cho request API: role thật là anon/authenticated)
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
drop trigger if exists reviews_rules on public.reviews;
create trigger reviews_rules before insert or update on public.reviews for each row execute function public.enforce_review_rules();

-- 7) RLS
alter table public.profiles enable row level security;
alter table public.reviews  enable row level security;

drop policy if exists "profiles_select_own"   on public.profiles;
drop policy if exists "profiles_select_admin" on public.profiles;
drop policy if exists "reviews_select_own"    on public.reviews;
drop policy if exists "reviews_select_admin"  on public.reviews;
drop policy if exists "reviews_insert_own"    on public.reviews;
drop policy if exists "reviews_update_own"    on public.reviews;
drop policy if exists "reviews_delete_own"    on public.reviews;   -- thành viên KHÔNG được tự xoá: không tạo lại policy này
create policy "profiles_select_own"   on public.profiles for select to authenticated using (id = auth.uid());
create policy "profiles_select_admin" on public.profiles for select to authenticated using (public.is_admin());
create policy "reviews_select_own"    on public.reviews  for select to authenticated using (user_id = auth.uid());
create policy "reviews_select_admin"  on public.reviews  for select to authenticated using (public.is_admin());
create policy "reviews_insert_own"    on public.reviews  for insert to authenticated with check (user_id = auth.uid());
create policy "reviews_update_own"    on public.reviews  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 8) View công khai: chỉ review đã duyệt, không dữ liệu thử nghiệm, KHÔNG có email
create or replace view public.reviews_public as
  select r.id, r.user_id, r.rating, r.title, r.content, r.created_at, r.updated_at,
         p.display_name, p.avatar_url, coalesce(p.verified, false) as verified
  from public.reviews r left join public.profiles p on p.id = r.user_id
  where r.status = 'approved' and r.is_demo = false;

-- 9) GRANT (lớp bảo vệ độc lập với RLS)
revoke all on table public.reviews  from anon, authenticated;
revoke all on table public.profiles from anon, authenticated;
grant select on public.reviews  to authenticated;
grant insert (rating, title, content) on public.reviews to authenticated;
grant update (rating, title, content) on public.reviews to authenticated;
grant select on public.profiles to authenticated;
revoke all on table public.reviews_public from anon, authenticated;
grant select on public.reviews_public to anon, authenticated;

revoke execute on function public.handle_new_user()      from public, anon, authenticated;
revoke execute on function public.sync_verified()        from public, anon, authenticated;
revoke execute on function public.enforce_review_rules() from public, anon, authenticated;

-- 10) Hàm RPC cho Admin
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
