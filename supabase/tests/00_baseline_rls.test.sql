-- ============================================================
--  ⚠️ CHỈ HỢP LỆ Ở TRẠNG THÁI BASELINE (trước migration 20261209120000_review_rbac). Sau migration hãy chạy 01_review_rbac.test.sql
--     (baseline cho phép thành viên tự xoá review; test này không còn đúng sau khi áp dụng migration RBAC).
--  Test RLS cho BASELINE (profiles + reviews). Chạy được trên:
--    • Supabase DEVELOPMENT project (SQL Editor)  – tự ROLLBACK, không để lại dữ liệu
--    • Postgres thuần đã nạp _stub_supabase_auth.sql (xem run-local-tests.sh)
--  Giả lập khách / người dùng bằng request.jwt.claims + SET ROLE, giống cách PostgREST làm.
--  Lỗi = RAISE EXCEPTION "FAIL: ..."; chạy hết và in dòng OK = đạt.
--  ⚠️ Chưa có Admin ở baseline (chưa có bảng admin_roles) → test Admin sẽ thêm từ Giai đoạn 1 (xem cuối file).
-- ============================================================
begin;
select set_config('t.p0', (select count(*) from public.profiles)::text, true);

-- ---------- Fixtures (chạy bằng quyền owner, không có JWT => trigger chống giả mạo không can thiệp) ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'a@test.local', '{"full_name":"User A"}', now()),
  ('aaaaaaaa-0000-0000-0000-00000000000b', 'b@test.local', '{}',                      null),
  ('aaaaaaaa-0000-0000-0000-00000000000c', 'c@test.local', '{}',                      now()),
  ('aaaaaaaa-0000-0000-0000-00000000000d', 'd@test.local', '{}',                      now());

insert into public.reviews (user_id, rating, title, content, status, is_demo) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 5, 'A ok',   'Review đã duyệt của A, đủ dài.',  'approved', false),
  ('aaaaaaaa-0000-0000-0000-00000000000b', 4, 'B wait', 'Review đang chờ duyệt của B.',     'pending',  false),
  ('aaaaaaaa-0000-0000-0000-00000000000c', 3, 'C demo', 'Review demo đã duyệt của C ở đây.', 'approved', true);

-- lùi updated_at của review A để không dính rate limit 30s ở test bên dưới
alter table public.reviews disable trigger reviews_rules;
update public.reviews set updated_at = now() - interval '1 minute' where user_id in ('aaaaaaaa-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000b', 'aaaaaaaa-0000-0000-0000-00000000000c');
alter table public.reviews enable trigger reviews_rules;

-- ---------- T1: trigger handle_new_user / sync_verified ----------
do $$
declare n int; v boolean; nm text;
begin
  select count(*) into n from public.profiles;
  if n <> current_setting('t.p0')::int + 4 then raise exception 'FAIL T1: trigger phải tạo đúng 4 hồ sơ, thực tế %', n - current_setting('t.p0')::int; end if;
  select verified, display_name into v, nm from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000000a';
  if v is not true or nm <> 'User A' then raise exception 'FAIL T1: profile A sai (verified=%, name=%)', v, nm; end if;
  select verified into v from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000000b';
  if v is not false then raise exception 'FAIL T1: B chưa xác nhận email nhưng verified=%', v; end if;
  update auth.users set email_confirmed_at = now() where id = 'aaaaaaaa-0000-0000-0000-00000000000b';
  select verified into v from public.profiles where id = 'aaaaaaaa-0000-0000-0000-00000000000b';
  if v is not true then raise exception 'FAIL T1: sync_verified không cập nhật verified'; end if;
end $$;

-- ---------- T2: KHÁCH (anon) ----------
do $$
declare n int; ok boolean; cols int; expected int;
begin
  select count(*) into expected from public.reviews where status = 'approved' and not is_demo;   -- đo bằng quyền owner trước khi đổi role
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';

  select count(*) into n from public.reviews;
  if n <> 0 then raise exception 'FAIL T2: khách đọc được % dòng bảng reviews', n; end if;
  select count(*) into n from public.profiles;
  if n <> 0 then raise exception 'FAIL T2: khách đọc được % dòng bảng profiles', n; end if;

  select count(*) into n from public.reviews_public;
  if n <> expected then raise exception 'FAIL T2: reviews_public phải có đúng % review đã duyệt (không pending, không demo), thực tế %', expected, n; end if;
  select count(*) into cols from information_schema.columns
   where table_schema = 'public' and table_name = 'reviews_public' and column_name ilike '%email%';
  if cols <> 0 then raise exception 'FAIL T2: reviews_public lộ cột email'; end if;

  ok := false;
  begin
    insert into public.reviews (user_id, rating, content) values ('aaaaaaaa-0000-0000-0000-00000000000d', 5, 'Khách không được gửi review.');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL T2: khách INSERT được vào reviews'; end if;

  update public.reviews set status = 'approved'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL T2: khách UPDATE được % dòng reviews', n; end if;
  delete from public.reviews; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL T2: khách DELETE được % dòng reviews', n; end if;

  execute 'reset role';
end $$;

-- ---------- T3: người dùng đã đăng nhập A (có review, đã duyệt) ----------
do $$
declare n int; st text; demo boolean; ok boolean;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}', true);
  execute 'set local role authenticated';

  select count(*) into n from public.reviews;
  if n <> 1 then raise exception 'FAIL T3: A phải thấy đúng 1 review của mình, thực tế %', n; end if;
  select count(*) into n from public.reviews where user_id = 'aaaaaaaa-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'FAIL T3: A thấy review pending của B'; end if;
  select count(*) into n from public.profiles;
  if n <> 1 then raise exception 'FAIL T3: A phải chỉ thấy profile của mình, thực tế %', n; end if;

  -- không đụng được dữ liệu người khác
  update public.reviews set content = 'Sửa trộm review của B ở đây.' where user_id = 'aaaaaaaa-0000-0000-0000-00000000000b'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL T3: A sửa được review của B'; end if;
  delete from public.reviews where user_id = 'aaaaaaaa-0000-0000-0000-00000000000b'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL T3: A xoá được review của B'; end if;
  update public.profiles set display_name = 'hack' where id = 'aaaaaaaa-0000-0000-0000-00000000000b'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL T3: A sửa được profile của B'; end if;
  update public.profiles set verified = true where id = 'aaaaaaaa-0000-0000-0000-00000000000a'; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL T3: A tự sửa được profile (verified)'; end if;

  -- tự duyệt: sửa review của mình + cố đặt approved/is_demo => bị ép về pending/false
  update public.reviews set status = 'approved', is_demo = true, content = 'Nội dung đã chỉnh sửa hợp lệ.' where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
  select status, is_demo into st, demo from public.reviews where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
  if st <> 'pending' or demo is not false then raise exception 'FAIL T3: A tự duyệt được (status=%, is_demo=%)', st, demo; end if;

  -- rate limit 30s khi sửa liên tiếp
  ok := false;
  begin
    update public.reviews set content = 'Sửa lần hai ngay lập tức.' where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
  exception when raise_exception then ok := (sqlerrm = 'rate_limited'); end;
  if not ok then raise exception 'FAIL T3: không có rate limit 30s'; end if;

  execute 'reset role';
end $$;

-- ---------- T4: người dùng D gửi review mới (chống giả mạo + ràng buộc dữ liệu) ----------
do $$
declare n int; st text; uid uuid; ok boolean;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-00000000000d","role":"authenticated"}', true);
  execute 'set local role authenticated';

  -- cố mạo danh A + cố tự đặt approved
  insert into public.reviews (user_id, rating, content, status) values ('aaaaaaaa-0000-0000-0000-00000000000a', 5, 'Mạo danh A và tự duyệt.', 'approved');
  select user_id, status into uid, st from public.reviews;
  if uid <> 'aaaaaaaa-0000-0000-0000-00000000000d' then raise exception 'FAIL T4: user_id bị giả mạo thành %', uid; end if;
  if st <> 'pending' then raise exception 'FAIL T4: review mới phải pending, thực tế %', st; end if;

  ok := false;  -- mỗi tài khoản 1 review
  begin
    insert into public.reviews (rating, content) values (5, 'Review thứ hai của cùng tài khoản.');
  exception when unique_violation then ok := true; end;
  if not ok then raise exception 'FAIL T4: cho phép 2 review/tài khoản'; end if;

  execute 'reset role';
  delete from public.reviews where user_id = 'aaaaaaaa-0000-0000-0000-00000000000d';
  execute 'set local role authenticated';

  ok := false;  -- rating ngoài khoảng
  begin insert into public.reviews (rating, content) values (6, 'Rating 6 không hợp lệ.');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL T4: rating 6 được chấp nhận'; end if;

  ok := false;  -- nội dung quá ngắn
  begin insert into public.reviews (rating, content) values (5, 'ngắn');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL T4: nội dung < 10 ký tự được chấp nhận'; end if;

  execute 'reset role';
end $$;

-- ---------- T5 (dự phòng): Admin ----------
-- Baseline chưa có admin_roles / is_admin(). Từ Giai đoạn 1 sẽ thêm file 01_*.test.sql kiểm tra:
--   • tài khoản khách và khách đã đăng nhập KHÔNG ghi được vào admin_roles / bảng quản trị
--   • đăng ký mới không bao giờ có quyền admin
--   • Admin duyệt review / sửa giá / đổi trạng thái đơn được; người thường thì không

select 'OK – tất cả test RLS baseline đạt (đã ROLLBACK, không để lại dữ liệu)' as result;
rollback;
