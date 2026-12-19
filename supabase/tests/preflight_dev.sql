-- ============================================================
--  PREFLIGHT (CHỈ ĐỌC) – chạy trong SQL Editor của project DEV TRƯỚC KHI áp dụng migration 20261209120000_review_rbac.
--  Chỉ gồm SELECT, không ghi gì. Cho biết DB hiện tại có đúng là trạng thái "baseline" mà migration RBAC mong đợi không.
--  Kết quả: mỗi dòng 'ok' / 'THIẾU' / 'info'. Dòng cuối cùng nói PREFLIGHT ĐẠT hay KHÔNG ĐẠT.  Không đạt => ĐỪNG db push, gửi kết quả cho người hỗ trợ.
-- ============================================================
with expect(kind, name, ok) as (
  values
  ('bảng',     'public.profiles',                              to_regclass('public.profiles') is not null),
  ('bảng',     'public.reviews',                               to_regclass('public.reviews') is not null),
  ('view',     'public.reviews_public',                        to_regclass('public.reviews_public') is not null),
  ('RLS',      'profiles bật RLS',                             coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.profiles')), false)),
  ('RLS',      'reviews bật RLS',                              coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.reviews')), false)),
  ('policy',   'profiles_select_own',                          exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_select_own')),
  ('policy',   'reviews_select_own',                           exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reviews'  and policyname = 'reviews_select_own')),
  ('policy',   'reviews_insert_own',                           exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reviews'  and policyname = 'reviews_insert_own')),
  ('policy',   'reviews_update_own',                           exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reviews'  and policyname = 'reviews_update_own')),
  ('trigger',  'reviews_rules trên public.reviews',            exists (select 1 from pg_trigger where tgname = 'reviews_rules' and tgrelid = to_regclass('public.reviews') and not tgisinternal)),
  ('trigger',  'on_auth_user_created trên auth.users',         exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and tgrelid = to_regclass('auth.users') and not tgisinternal)),
  ('trigger',  'on_auth_user_confirmed trên auth.users',       exists (select 1 from pg_trigger where tgname = 'on_auth_user_confirmed' and tgrelid = to_regclass('auth.users') and not tgisinternal)),
  ('hàm',      'public.handle_new_user()',                     to_regprocedure('public.handle_new_user()') is not null),
  ('hàm',      'public.sync_verified()',                       to_regprocedure('public.sync_verified()') is not null),
  ('hàm',      'public.enforce_review_rules()',                to_regprocedure('public.enforce_review_rules()') is not null),
  ('cột',      'reviews có đủ cột (id,user_id,rating,title,content,status,is_demo,created_at,updated_at)',
                (select count(*) = 9 from information_schema.columns where table_schema = 'public' and table_name = 'reviews' and column_name in ('id','user_id','rating','title','content','status','is_demo','created_at','updated_at'))),
  ('ràng buộc','reviews.user_id duy nhất (unique)',            exists (select 1 from pg_constraint where conrelid = to_regclass('public.reviews') and contype = 'u' and conkey = array[(select attnum from pg_attribute where attrelid = to_regclass('public.reviews') and attname = 'user_id')])),
  ('chưa có', 'RBAC chưa được áp dụng (admin_roles chưa tồn tại)', to_regclass('public.admin_roles') is null and to_regprocedure('public.is_admin()') is null)
)
select kind as nhom, name as muc_kiem_tra, case when ok then 'ok' else 'THIẾU' end as ket_qua from expect
union all
select 'info', 'số dòng reviews / profiles',
  case when to_regclass('public.reviews') is not null and to_regclass('public.profiles') is not null
       then (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from public.reviews$q$, false, true, '')))[1]::text || ' / ' ||
            (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from public.profiles$q$, false, true, '')))[1]::text
       else '(bảng chưa tồn tại)' end
union all
select 'info', 'lịch sử migration của CLI',
  case when to_regclass('supabase_migrations.schema_migrations') is not null
       then coalesce((xpath('/row/c/text()', query_to_xml($q$select string_agg(version, ', ' order by version) as c from supabase_migrations.schema_migrations$q$, false, true, '')))[1]::text, '(rỗng)')
       else '(chưa có bảng lịch sử: baseline có thể đã được chạy bằng SQL Editor – vẫn hợp lệ)' end
union all
select '=>', 'KẾT LUẬN', case when (select bool_and(ok) from expect) then 'PREFLIGHT ĐẠT – DB đúng trạng thái baseline, có thể áp dụng migration RBAC' else 'PREFLIGHT KHÔNG ĐẠT – DỪNG, không db push' end;
