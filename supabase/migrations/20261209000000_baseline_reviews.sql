-- ============================================================
--  GEAR RUNWAY – Community Reviews (Supabase)
--  Chạy toàn bộ file này trong Supabase → SQL Editor (1 lần).
--  Đăng nhập: dùng Supabase Auth (Authentication → Providers: bật Google và/hoặc Email).
--  Kiểm duyệt: review mới có status='pending'; duyệt = đổi status thành 'approved' trong Table Editor.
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

-- 3) Chặn giả mạo + chống spam (chạy ở server, frontend không thể bỏ qua)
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
drop trigger if exists reviews_rules on public.reviews;
create trigger reviews_rules before insert or update on public.reviews for each row execute function public.enforce_review_rules();

-- 4) RLS
alter table public.profiles enable row level security;
alter table public.reviews  enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated using (id = auth.uid());

drop policy if exists "reviews_select_own"  on public.reviews;
drop policy if exists "reviews_insert_own"  on public.reviews;
drop policy if exists "reviews_update_own"  on public.reviews;
drop policy if exists "reviews_delete_own"  on public.reviews;
create policy "reviews_select_own" on public.reviews for select to authenticated using (user_id = auth.uid());
create policy "reviews_insert_own" on public.reviews for insert to authenticated with check (user_id = auth.uid());
create policy "reviews_update_own" on public.reviews for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reviews_delete_own" on public.reviews for delete to authenticated using (user_id = auth.uid());

-- 5) View công khai: chỉ review đã duyệt, không dữ liệu thử nghiệm, KHÔNG có email
create or replace view public.reviews_public as
  select r.id, r.user_id, r.rating, r.title, r.content, r.created_at, r.updated_at,
         p.display_name, p.avatar_url, coalesce(p.verified, false) as verified
  from public.reviews r left join public.profiles p on p.id = r.user_id
  where r.status = 'approved' and r.is_demo = false;
grant select on public.reviews_public to anon, authenticated;
