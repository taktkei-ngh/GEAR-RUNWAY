-- ROLLBACK của đề xuất 20261210000000_profile_input_hardening → trả handle_new_user() về đúng bản baseline.
-- Không xoá/sửa dữ liệu nào (chỉ thay thân hàm). Chỉ chạy tay trên Supabase DEVELOPMENT project.
begin;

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

commit;
