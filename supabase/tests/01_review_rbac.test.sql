-- ============================================================
--  Test phân quyền review + Admin RBAC (trạng thái SAU migration 20261209120000_review_rbac).
--  Chạy được trên: Supabase DEVELOPMENT project (SQL Editor) hoặc Postgres thuần đã nạp _stub_supabase_auth.sql.
--  Toàn bộ nằm trong một transaction và ROLLBACK ở cuối: không để lại dữ liệu, kể cả các GRANT tạm.
--  Mô phỏng khách/thành viên/admin bằng request.jwt.claims + SET ROLE (giống PostgREST). Lỗi = "FAIL …"; thành công in dòng OK.
--
--  AN TOÀN TRÊN DB CÓ DỮ LIỆU THẬT: mọi assertion so sánh theo số liệu đo ngay trước đó (không giả định DB rỗng) và mọi lệnh ghi bằng quyền
--  owner chỉ chạm các dòng fixture (user id aaaaaaaa-0000-0000-0000-0000000000xx, email *@test.local). Mọi thứ nằm trong 1 transaction.
--  Nếu script bị dừng giữa chừng (lỗi/FAIL/đứt kết nối) hãy chạy NGAY:  rollback;
--  Nếu vì lý do nào đó đã lỡ commit, dọn bằng (chỉ xoá fixture):  delete from auth.users where email like '%@test.local' and id::text like 'aaaaaaaa-0000-0000-0000-%';
-- ============================================================
begin;
select set_config('t.p0', (select count(*) from public.profiles)::text, true);   -- số hồ sơ trước khi dựng fixture

-- ---------- helper (hàm tạm, mất khi hết phiên) ----------
create function pg_temp.u(n int) returns uuid language sql as $$ select ('aaaaaaaa-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
create function pg_temp.as_owner() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$ begin perform pg_temp.as_owner(); perform set_config('request.jwt.claims', '{"role":"anon"}', true); execute 'set local role anon'; end $$;
create function pg_temp.as_user(n int, extra jsonb default '{}') returns void language plpgsql as $$
begin perform pg_temp.as_owner();
  perform set_config('request.jwt.claims', (jsonb_build_object('sub', pg_temp.u(n), 'role', 'authenticated') || extra)::text, true);
  execute 'set local role authenticated'; end $$;
create function pg_temp.must(cond boolean, msg text) returns void language plpgsql as $$ begin if cond is not true then raise exception 'FAIL: %', msg; end if; end $$;
create function pg_temp.expect(sql text) returns text language plpgsql as $$ begin execute sql; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.errmsg(sql text) returns text language plpgsql as $$ begin execute sql; return ''; exception when others then return sqlerrm; end $$;
create function pg_temp.num(sql text) returns bigint language plpgsql as $$ declare n bigint; begin execute sql into n; return n; end $$;
create function pg_temp.txt(sql text) returns text language plpgsql as $$ declare t text; begin execute sql into t; return t; end $$;
create function pg_temp.rows(sql text) returns bigint language plpgsql as $$ declare n bigint; begin execute sql; get diagnostics n = row_count; return n; end $$;

-- ---------- Fixtures (quyền owner) ----------
-- 10=A (review đã duyệt) 11=B (chờ duyệt) 12=C (demo đã duyệt) 13=D (chưa có review) 14=E (ADMIN) 15=F (bị từ chối) 16=G (metadata tự xưng admin)
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  (pg_temp.u(10), 'a@test.local', '{"full_name":"User A"}', now()),
  (pg_temp.u(11), 'b@test.local', '{}', null),
  (pg_temp.u(12), 'c@test.local', '{}', now()),
  (pg_temp.u(13), 'd@test.local', '{}', now()),
  (pg_temp.u(14), 'e@test.local', '{}', now()),
  (pg_temp.u(15), 'f@test.local', '{}', now()),
  (pg_temp.u(16), 'g@test.local', '{"role":"admin","is_admin":true}', now());
insert into public.reviews (user_id, rating, title, content, status, is_demo) values
  (pg_temp.u(10), 5, 'A ok',    'Review đã duyệt của A, đủ dài.',      'approved', false),
  (pg_temp.u(11), 4, 'B wait',  'Review đang chờ duyệt của B.',        'pending',  false),
  (pg_temp.u(12), 3, 'C demo',  'Review demo đã duyệt của C ở đây.',   'approved', true),
  (pg_temp.u(15), 2, 'F reject','Review bị từ chối của F, đủ dài.',    'rejected', false);
insert into public.admin_roles (user_id) values (pg_temp.u(14));      -- cấp admin = thao tác của owner, không qua API
alter table public.reviews disable trigger reviews_rules;
update public.reviews set updated_at = now() - interval '1 minute' where user_id in (select pg_temp.u(g) from generate_series(10, 16) g);   -- chỉ fixture
alter table public.reviews enable trigger reviews_rules;

-- ---------- T1: hồ sơ tự tạo ----------
do $$ begin
  perform pg_temp.must((select count(*) from public.profiles) = current_setting('t.p0')::bigint + 7, 'T1 trigger phải tạo đúng 7 hồ sơ cho 7 fixture');
  perform pg_temp.must((select verified from public.profiles where id = pg_temp.u(10)), 'T1 A phải verified');
  perform pg_temp.must(not (select verified from public.profiles where id = pg_temp.u(11)), 'T1 B chưa xác nhận email');
end $$;

-- ---------- T2: KHÁCH (anon) ----------
do $$ begin
  perform pg_temp.must((select count(*) from public.reviews_public v join public.reviews r on r.id = v.id where r.status <> 'approved' or r.is_demo) = 0, 'T2 reviews_public chứa review không phải approved/không demo');
  perform set_config('t.pub', (select count(*) from public.reviews where status = 'approved' and not is_demo)::text, true);
  perform pg_temp.as_anon();
  perform pg_temp.must(pg_temp.num('select count(*) from public.reviews_public') = current_setting('t.pub')::bigint, 'T2 reviews_public phải có đúng số review approved không-demo');
  perform pg_temp.must(pg_temp.num($q$select count(*) from public.reviews_public where user_id in (select pg_temp.u(g) from generate_series(11, 16) g)$q$) = 0, 'T2 lộ review pending/rejected/demo của fixture');
  perform pg_temp.must(pg_temp.num($q$select count(*) from public.reviews_public where user_id = pg_temp.u(10)$q$) = 1, 'T2 review approved của A phải công khai');
  perform pg_temp.must(pg_temp.num($q$select count(*) from information_schema.columns where table_schema='public' and table_name='reviews_public' and column_name ilike '%email%'$q$) = 0, 'T2 reviews_public lộ email');
  perform pg_temp.must(pg_temp.expect('select 1 from public.reviews') = '42501', 'T2 khách đọc được bảng reviews');
  perform pg_temp.must(pg_temp.expect('select 1 from public.profiles') = '42501', 'T2 khách đọc được profiles');
  perform pg_temp.must(pg_temp.expect('select 1 from public.admin_roles') = '42501', 'T2 khách đọc được admin_roles');
  perform pg_temp.must(pg_temp.expect('select 1 from public.review_moderation_log') = '42501', 'T2 khách đọc được nhật ký');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content) values (5, 'Khách không được gửi review.')$q$) = '42501', 'T2 khách INSERT reviews');
  perform pg_temp.must(pg_temp.expect($q$update public.reviews set content = 'xxxxxxxxxxxx'$q$) = '42501', 'T2 khách UPDATE reviews');
  perform pg_temp.must(pg_temp.expect('delete from public.reviews') = '42501', 'T2 khách DELETE reviews');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews_public (id) values (gen_random_uuid())$q$) <> 'ok', 'T2 khách INSERT vào view');
  perform pg_temp.must(pg_temp.expect($q$update public.reviews_public set rating = 1$q$) <> 'ok', 'T2 khách UPDATE view');
  perform pg_temp.must(pg_temp.expect('delete from public.reviews_public') <> 'ok', 'T2 khách DELETE view');
  perform pg_temp.must(pg_temp.expect('select public.is_admin()') = '42501', 'T2 khách gọi được is_admin()');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_set_review_status(gen_random_uuid(), 'approved')$q$) = '42501', 'T2 khách gọi được admin_set_review_status');
  perform pg_temp.must(pg_temp.expect('select public.admin_delete_review(gen_random_uuid())') = '42501', 'T2 khách gọi được admin_delete_review');
  perform pg_temp.as_owner();
end $$;

-- ---------- T3: THÀNH VIÊN A (không phải admin) ----------
do $$ begin
  perform set_config('t.r3', (select count(*) from public.reviews)::text, true);
  perform pg_temp.as_user(10);
  perform pg_temp.must(pg_temp.num('select count(*) from public.reviews') = 1, 'T3 A phải thấy đúng 1 review (của mình)');
  perform pg_temp.must(pg_temp.num($q$select count(*) from public.reviews where user_id = pg_temp.u(11)$q$) = 0, 'T3 A thấy review của B');
  perform pg_temp.must(pg_temp.num('select count(*) from public.profiles') = 1, 'T3 A phải chỉ thấy profile của mình');
  perform pg_temp.must(pg_temp.num('select public.is_admin()::int') = 0, 'T3 A không được là admin');
  -- không đụng được bảng quyền / nhật ký
  perform pg_temp.must(pg_temp.expect('select 1 from public.admin_roles') = '42501', 'T3 A đọc admin_roles');
  perform pg_temp.must(pg_temp.expect($q$insert into public.admin_roles (user_id) values (pg_temp.u(10))$q$) = '42501', 'T3 A TỰ CẤP ADMIN (insert)');
  perform pg_temp.must(pg_temp.expect($q$update public.admin_roles set role = 'admin'$q$) = '42501', 'T3 A sửa admin_roles');
  perform pg_temp.must(pg_temp.expect('delete from public.admin_roles') = '42501', 'T3 A xoá admin_roles');
  perform pg_temp.must(pg_temp.expect('select 1 from public.review_moderation_log') = '42501', 'T3 A đọc nhật ký kiểm duyệt');
  -- KHÔNG ĐƯỢC XOÁ
  perform pg_temp.must(pg_temp.expect($q$delete from public.reviews where user_id = pg_temp.u(10)$q$) = '42501', 'T3 A TỰ XOÁ review của mình');
  perform pg_temp.must(pg_temp.expect($q$delete from public.reviews where user_id = pg_temp.u(11)$q$) = '42501', 'T3 A xoá review của B');
  perform pg_temp.must(pg_temp.expect('truncate public.reviews') = '42501', 'T3 A truncate reviews');
  -- không đụng được review người khác
  perform pg_temp.must(pg_temp.rows($q$update public.reviews set content = 'Sửa trộm review của B ở đây.' where user_id = pg_temp.u(11)$q$) = 0, 'T3 A sửa được review của B');
  -- không tự đổi cột quản trị
  perform pg_temp.must(pg_temp.expect($q$update public.reviews set status = 'approved' where user_id = pg_temp.u(10)$q$) = '42501', 'T3 A TỰ DUYỆT (status)');
  perform pg_temp.must(pg_temp.expect($q$update public.reviews set is_demo = true where user_id = pg_temp.u(10)$q$) = '42501', 'T3 A tự đặt is_demo');
  perform pg_temp.must(pg_temp.expect($q$update public.reviews set user_id = pg_temp.u(11) where user_id = pg_temp.u(10)$q$) = '42501', 'T3 A đổi user_id');
  perform pg_temp.must(pg_temp.expect($q$update public.reviews set created_at = now() where user_id = pg_temp.u(10)$q$) = '42501', 'T3 A đổi created_at');
  perform pg_temp.must(pg_temp.expect($q$update public.profiles set verified = true where id = pg_temp.u(10)$q$) = '42501', 'T3 A tự đặt verified');
  perform pg_temp.must(pg_temp.expect($q$insert into public.profiles (id) values (gen_random_uuid())$q$) = '42501', 'T3 A insert profiles');
  perform pg_temp.must(pg_temp.expect('delete from public.profiles') = '42501', 'T3 A delete profiles');
  -- không gọi được hàm admin
  perform pg_temp.must(pg_temp.expect($q$select public.admin_set_review_status(r.id, 'approved') from public.reviews r where r.user_id = pg_temp.u(10)$q$) = '42501', 'T3 A gọi admin_set_review_status');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_delete_review(r.id) from public.reviews r where r.user_id = pg_temp.u(10)$q$) = '42501', 'T3 A gọi admin_delete_review');
  -- sửa nội dung review của mình: được, nhưng quay lại pending; sửa liên tiếp bị rate limit
  perform pg_temp.must(pg_temp.rows($q$update public.reviews set content = 'Nội dung đã chỉnh sửa hợp lệ.' where user_id = pg_temp.u(10)$q$) = 1, 'T3 A không sửa được review của mình');
  perform pg_temp.must(pg_temp.errmsg($q$update public.reviews set content = 'Sửa lần hai ngay lập tức.' where user_id = pg_temp.u(10)$q$) = 'rate_limited', 'T3 thiếu rate limit 30s');
  perform pg_temp.as_owner();
  perform pg_temp.must((select status from public.reviews where user_id = pg_temp.u(10)) = 'pending', 'T3 review đã sửa phải về pending');
  perform pg_temp.must((select count(*) from public.reviews) = current_setting('t.r3')::bigint, 'T3 số review thay đổi ngoài ý muốn');
  perform pg_temp.must((select status from public.reviews where user_id = pg_temp.u(11)) = 'pending', 'T3 review của B bị đổi');
end $$;

-- ---------- T4: thành viên D gửi review mới (đúng cách frontend gửi: chỉ rating/title/content, dạng upsert) ----------
do $$ begin
  perform pg_temp.as_user(13);
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (user_id, rating, content) values (pg_temp.u(10), 5, 'Mạo danh A để gửi review.')$q$) = '42501', 'T4 D truyền được user_id');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content, status) values (5, 'Tự đặt trạng thái duyệt.', 'approved')$q$) = '42501', 'T4 D truyền được status');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content, is_demo) values (5, 'Tự đặt cờ demo ở đây.', true)$q$) = '42501', 'T4 D truyền được is_demo');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content) values (6, 'Rating 6 không hợp lệ.')$q$) = '23514', 'T4 rating 6 được chấp nhận');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content) values (5, 'ngắn')$q$) = '23514', 'T4 nội dung ngắn được chấp nhận');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, title, content) values (5, 'Tiêu đề', 'Nội dung hợp lệ đủ dài.') on conflict (user_id) do update set rating = excluded.rating, title = excluded.title, content = excluded.content$q$) = 'ok', 'T4 upsert lần đầu (insert) thất bại');
  perform pg_temp.must(pg_temp.num($q$select count(*) from public.reviews where user_id = pg_temp.u(13) and status = 'pending' and is_demo = false$q$) = 1, 'T4 review mới phải thuộc D, pending, không demo');
  perform pg_temp.must(pg_temp.errmsg($q$insert into public.reviews (rating, title, content) values (4, 'Lần hai', 'Nội dung lần hai đủ dài.') on conflict (user_id) do update set rating = excluded.rating, title = excluded.title, content = excluded.content$q$) = 'rate_limited', 'T4 upsert liền kề phải bị rate limit');
  perform pg_temp.as_owner();
  alter table public.reviews disable trigger reviews_rules;
  update public.reviews set updated_at = now() - interval '1 minute' where user_id = pg_temp.u(13);
  alter table public.reviews enable trigger reviews_rules;
  perform pg_temp.as_user(13);
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, title, content) values (4, 'Lần hai', 'Nội dung lần hai đủ dài.') on conflict (user_id) do update set rating = excluded.rating, title = excluded.title, content = excluded.content$q$) = 'ok', 'T4 upsert sau 30s (nhánh update) thất bại');
  perform pg_temp.as_owner();
  perform pg_temp.must((select rating from public.reviews where user_id = pg_temp.u(13)) = 4, 'T4 upsert không cập nhật rating');
  perform pg_temp.must((select count(*) from public.reviews where user_id = pg_temp.u(13)) = 1, 'T4 mỗi tài khoản chỉ 1 review');
end $$;

-- ---------- T5: ADMIN E ----------
do $$ declare b_upd text; c_id text; begin
  perform set_config('t.rall', (select count(*) from public.reviews)::text, true);
  perform set_config('t.pall', (select count(*) from public.profiles)::text, true);
  perform pg_temp.as_user(14);
  perform pg_temp.must(pg_temp.num('select public.is_admin()::int') = 1, 'T5 E phải là admin');
  perform pg_temp.must(pg_temp.num('select count(*) from public.reviews') = current_setting('t.rall')::bigint, 'T5 admin phải thấy TẤT CẢ review');
  perform pg_temp.must(pg_temp.num('select count(*) from public.profiles') = current_setting('t.pall')::bigint, 'T5 admin phải thấy TẤT CẢ hồ sơ');
  b_upd := pg_temp.txt($q$select updated_at::text from public.reviews where user_id = pg_temp.u(11)$q$);
  -- duyệt
  perform pg_temp.must(pg_temp.txt($q$select (public.admin_set_review_status(r.id, 'approved')).status from public.reviews r where r.user_id = pg_temp.u(11)$q$) = 'approved', 'T5 admin duyệt thất bại');
  perform pg_temp.must(pg_temp.txt($q$select updated_at::text from public.reviews where user_id = pg_temp.u(11)$q$) = b_upd, 'T5 kiểm duyệt làm đổi updated_at của khách');
  perform pg_temp.as_anon();
  perform pg_temp.must(pg_temp.num($q$select count(*) from public.reviews_public where user_id = pg_temp.u(11)$q$) = 1, 'T5 review đã duyệt phải hiện ở reviews_public');
  -- từ chối
  perform pg_temp.as_user(14);
  perform pg_temp.must(pg_temp.txt($q$select (public.admin_set_review_status(r.id, 'rejected')).status from public.reviews r where r.user_id = pg_temp.u(11)$q$) = 'rejected', 'T5 admin từ chối thất bại');
  perform pg_temp.as_anon();
  perform pg_temp.must(pg_temp.num($q$select count(*) from public.reviews_public where user_id = pg_temp.u(11)$q$) = 0, 'T5 review bị từ chối vẫn hiện công khai');
  -- duyệt review của A (đang pending sau khi sửa) rồi bất thường
  perform pg_temp.as_user(14);
  perform pg_temp.must(pg_temp.txt($q$select (public.admin_set_review_status(r.id, 'approved')).status from public.reviews r where r.user_id = pg_temp.u(10)$q$) = 'approved', 'T5 admin duyệt review A thất bại');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_set_review_status(r.id, 'hacked') from public.reviews r where r.user_id = pg_temp.u(10)$q$) = '22023', 'T5 status không hợp lệ phải bị từ chối');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_set_review_status(r.id, null) from public.reviews r where r.user_id = pg_temp.u(10)$q$) = '22023', 'T5 status null phải bị từ chối');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_set_review_status(gen_random_uuid(), 'approved')$q$) = 'P0002', 'T5 id không tồn tại phải báo lỗi');
  -- xoá
  c_id := pg_temp.txt($q$select id::text from public.reviews where user_id = pg_temp.u(12)$q$);
  perform pg_temp.must(pg_temp.txt(format('select public.admin_delete_review(%L::uuid)::text', c_id)) = 'true', 'T5 admin xoá thất bại');
  perform pg_temp.must(pg_temp.txt(format('select public.admin_delete_review(%L::uuid)::text', c_id)) = 'false', 'T5 xoá lần hai phải trả false');
  perform pg_temp.must(pg_temp.num(format('select count(*) from public.reviews where id = %L::uuid', c_id)) = 0, 'T5 review đã xoá vẫn còn');
  perform pg_temp.must(pg_temp.num('select count(*) from public.reviews') = current_setting('t.rall')::bigint - 1, 'T5 sau khi xoá phải ít hơn đúng 1 review');
  -- admin cũng KHÔNG ghi trực tiếp vào bảng / tự nhân quyền từ client: chỉ qua hàm admin_*
  perform pg_temp.must(pg_temp.expect($q$update public.reviews set status = 'approved'$q$) = '42501', 'T5 admin UPDATE trực tiếp cột status');
  perform pg_temp.must(pg_temp.expect('delete from public.reviews') = '42501', 'T5 admin DELETE trực tiếp');
  perform pg_temp.must(pg_temp.expect($q$insert into public.admin_roles (user_id) values (pg_temp.u(10))$q$) = '42501', 'T5 admin cấp admin cho người khác từ client');
  perform pg_temp.must(pg_temp.expect('select 1 from public.admin_roles') = '42501', 'T5 admin đọc trực tiếp admin_roles');
  perform pg_temp.as_owner();
  perform pg_temp.must((select count(*) from public.review_moderation_log where admin_id = pg_temp.u(14)) = 4, 'T5 nhật ký phải có 4 dòng của admin E (duyệt, từ chối, duyệt A, xoá)');
  perform pg_temp.must((select count(*) from public.review_moderation_log where action = 'deleted' and snapshot->>'content' = 'Review demo đã duyệt của C ở đây.' and admin_id = pg_temp.u(14)) = 1, 'T5 nhật ký xoá thiếu snapshot/admin');
  perform pg_temp.must((select count(*) from public.review_moderation_log where admin_id = pg_temp.u(14) and action = 'approved' and previous_status = 'pending') = 2, 'T5 nhật ký duyệt sai previous_status');
end $$;

-- ---------- T6: giả mạo admin từ phía client ----------
do $$ begin
  -- G tự xưng admin trong user_metadata (raw_user_meta_data) và trong claim JWT
  perform pg_temp.as_user(16, '{"is_admin":true,"admin":true,"app_metadata":{"role":"admin"},"user_metadata":{"role":"admin","is_admin":true}}');
  perform pg_temp.must(pg_temp.num('select public.is_admin()::int') = 0, 'T6 giả mạo claim/metadata thành admin được');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_delete_review(pg_temp.u(10))$q$) = '42501', 'T6 giả mạo admin gọi được admin_delete_review');
  perform pg_temp.must(pg_temp.num('select count(*) from public.reviews') = 0, 'T6 giả mạo admin đọc được review người khác');
  perform pg_temp.must(pg_temp.expect($q$insert into public.admin_roles (user_id) values (pg_temp.u(16))$q$) = '42501', 'T6 giả mạo admin ghi được admin_roles');
  -- claim role không khớp role DB cũng không nâng quyền
  perform pg_temp.as_user(16, '{"role":"service_role"}');
  perform pg_temp.must(pg_temp.num('select public.is_admin()::int') = 0, 'T6 claim role=service_role nâng quyền');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_delete_review(pg_temp.u(10))$q$) = '42501', 'T6 claim role=service_role xoá được');
  -- thu hồi admin có hiệu lực ngay
  perform pg_temp.as_owner();
  delete from public.admin_roles where user_id = pg_temp.u(14);
  perform pg_temp.as_user(14);
  perform pg_temp.must(pg_temp.num('select public.is_admin()::int') = 0, 'T6 thu hồi admin chưa có hiệu lực');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_delete_review(pg_temp.u(10))$q$) = '42501', 'T6 admin đã thu hồi vẫn xoá được');
  perform pg_temp.must(pg_temp.num('select count(*) from public.reviews') = 0, 'T6 admin đã thu hồi vẫn thấy review người khác');
  -- xoá tài khoản => mất quyền admin (cascade)
  perform pg_temp.as_owner();
  insert into auth.users (id, email, email_confirmed_at) values (pg_temp.u(17), 'h@test.local', now());
  insert into public.admin_roles (user_id) values (pg_temp.u(17));
  delete from auth.users where id = pg_temp.u(17);
  perform pg_temp.must((select count(*) from public.admin_roles where user_id = pg_temp.u(17)) = 0, 'T6 xoá user không xoá admin_roles');
end $$;

-- ---------- T7: lớp bảo vệ thứ hai (RLS + trigger vẫn chặn kể cả khi GRANT bị nới nhầm) ----------
do $$ begin
  perform pg_temp.as_owner();
  insert into public.admin_roles (user_id) values (pg_temp.u(14));      -- dựng lại 1 dòng để test update/delete có ý nghĩa
  perform set_config('t.ar', (select count(*) from public.admin_roles)::text, true);
  -- (a) nới nhầm quyền DELETE trên reviews: không có policy DELETE => 0 dòng
  grant delete on public.reviews to authenticated;
  perform pg_temp.as_user(10);
  perform pg_temp.must(pg_temp.rows('delete from public.reviews') = 0, 'T7a RLS không chặn DELETE khi GRANT bị nới');
  perform pg_temp.as_owner();
  perform pg_temp.must((select count(*) from public.reviews) = current_setting('t.rall')::bigint - 1, 'T7a review bị xoá dù không có policy DELETE');
  revoke delete on public.reviews from authenticated;
  -- (b) nới nhầm quyền UPDATE cột quản trị: trigger vẫn ép pending/is_demo=false/giữ user_id
  grant update (status, is_demo, user_id) on public.reviews to authenticated;
  alter table public.reviews disable trigger reviews_rules;
  update public.reviews set updated_at = now() - interval '1 minute' where user_id = pg_temp.u(13);
  alter table public.reviews enable trigger reviews_rules;
  perform pg_temp.as_user(13);
  perform pg_temp.must(pg_temp.rows($q$update public.reviews set status = 'approved', is_demo = true, user_id = pg_temp.u(10)$q$) = 1, 'T7b dựng test: update phải chạm 1 dòng');
  perform pg_temp.as_owner();
  perform pg_temp.must((select status from public.reviews where user_id = pg_temp.u(13)) = 'pending', 'T7b trigger không ép pending');
  perform pg_temp.must((select is_demo from public.reviews where user_id = pg_temp.u(13)) = false, 'T7b trigger không ép is_demo=false');
  perform pg_temp.must((select count(*) from public.reviews where user_id = pg_temp.u(13)) = 1, 'T7b trigger không giữ user_id');
  revoke update (status, is_demo, user_id) on public.reviews from authenticated;
  -- (c) nới nhầm quyền ghi/đọc admin_roles: RLS (không có policy) vẫn chặn
  grant select, insert, update, delete on public.admin_roles to authenticated;
  perform pg_temp.as_user(13);
  perform pg_temp.must(pg_temp.expect($q$insert into public.admin_roles (user_id) values (pg_temp.u(13))$q$) = '42501', 'T7c RLS không chặn INSERT admin_roles');
  perform pg_temp.must(pg_temp.errmsg($q$insert into public.admin_roles (user_id) values (pg_temp.u(13))$q$) like '%row-level security%', 'T7c lỗi phải do RLS');
  perform pg_temp.must(pg_temp.rows($q$update public.admin_roles set role = 'admin'$q$) = 0, 'T7c RLS không chặn UPDATE admin_roles');
  perform pg_temp.must(pg_temp.rows('delete from public.admin_roles') = 0, 'T7c RLS không chặn DELETE admin_roles');
  perform pg_temp.must(pg_temp.num('select count(*) from public.admin_roles') = 0, 'T7c RLS không chặn SELECT admin_roles');
  perform pg_temp.as_owner();
  perform pg_temp.must((select count(*) from public.admin_roles) = current_setting('t.ar')::bigint, 'T7c admin_roles bị đổi');
  revoke select, insert, update, delete on public.admin_roles from authenticated;
end $$;

-- ---------- T8: kiểm tra cấu trúc bảo mật ----------
do $$
declare bad text; n int;
begin
  perform pg_temp.as_owner();
  perform pg_temp.must((select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity) = 0, 'T8 có bảng public CHƯA bật RLS');
  select string_agg(c.relname, ',' order by c.relname) into bad from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r';
  perform pg_temp.must(bad = 'admin_roles,profiles,review_moderation_log,reviews', 'T8 danh sách bảng public đã đổi (' || bad || ') – cập nhật test sau khi rà soát RLS/GRANT cho bảng mới');
  perform pg_temp.must((select count(*) from pg_policies where schemaname = 'public' and (coalesce(qual, '') in ('true', '(true)') or coalesce(with_check, '') in ('true', '(true)'))) = 0, 'T8 có policy dùng USING/WITH CHECK (true)');
  perform pg_temp.must((select count(*) from pg_policies where schemaname = 'public' and cmd in ('DELETE', 'ALL')) = 0, 'T8 có policy DELETE/ALL');
  perform pg_temp.must((select count(*) from pg_policies where schemaname = 'public' and policyname = 'reviews_delete_own') = 0, 'T8 reviews_delete_own còn tồn tại');
  perform pg_temp.must((select count(*) from pg_policies where schemaname = 'public' and tablename in ('admin_roles', 'review_moderation_log')) = 0, 'T8 bảng quyền/nhật ký không được có policy');
  -- GRANT: anon không đụng bảng nào
  select string_agg(t || ':' || p, ' ') into bad from unnest(array['reviews','profiles','admin_roles','review_moderation_log']) t, unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p where has_table_privilege('anon', 'public.' || t, p);
  perform pg_temp.must(bad is null, 'T8 anon còn quyền bảng: ' || coalesce(bad, ''));
  -- authenticated: không ghi admin_roles/log/profiles, không xoá/truncate reviews, không update/insert cấp bảng reviews
  select string_agg(t || ':' || p, ' ') into bad from unnest(array['admin_roles','review_moderation_log']) t, unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p where has_table_privilege('authenticated', 'public.' || t, p);
  perform pg_temp.must(bad is null, 'T8 authenticated còn quyền admin_roles/log: ' || coalesce(bad, ''));
  select string_agg(p, ' ') into bad from unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p where has_table_privilege('authenticated', 'public.profiles', p);
  perform pg_temp.must(bad is null, 'T8 authenticated ghi được profiles: ' || coalesce(bad, ''));
  select string_agg(p, ' ') into bad from unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p where has_table_privilege('authenticated', 'public.reviews', p);
  perform pg_temp.must(bad is null, 'T8 authenticated có quyền cấp bảng trên reviews: ' || coalesce(bad, ''));
  select string_agg(c, ' ') into bad from unnest(array['id','user_id','status','is_demo','created_at','updated_at']) c where has_column_privilege('authenticated', 'public.reviews', c, 'INSERT') or has_column_privilege('authenticated', 'public.reviews', c, 'UPDATE');
  perform pg_temp.must(bad is null, 'T8 authenticated ghi được cột quản trị: ' || coalesce(bad, ''));
  perform pg_temp.must(has_column_privilege('authenticated', 'public.reviews', 'content', 'UPDATE') and has_column_privilege('authenticated', 'public.reviews', 'rating', 'INSERT') and has_column_privilege('authenticated', 'public.reviews', 'title', 'INSERT'), 'T8 thành viên mất quyền gửi/sửa rating-title-content');
  -- view công khai
  perform pg_temp.must(has_table_privilege('anon', 'public.reviews_public', 'SELECT') and has_table_privilege('authenticated', 'public.reviews_public', 'SELECT'), 'T8 reviews_public phải đọc được');
  perform pg_temp.must(not (has_table_privilege('anon', 'public.reviews_public', 'INSERT') or has_table_privilege('anon', 'public.reviews_public', 'UPDATE') or has_table_privilege('anon', 'public.reviews_public', 'DELETE') or has_table_privilege('authenticated', 'public.reviews_public', 'INSERT') or has_table_privilege('authenticated', 'public.reviews_public', 'UPDATE') or has_table_privilege('authenticated', 'public.reviews_public', 'DELETE')), 'T8 reviews_public ghi được qua API');
  perform pg_temp.must(pg_get_viewdef('public.reviews_public'::regclass) like '%approved%' and pg_get_viewdef('public.reviews_public'::regclass) like '%is_demo = false%', 'T8 định nghĩa reviews_public không còn lọc approved + is_demo=false');
  -- hàm
  select string_agg(f, ' ') into bad from unnest(array['public.is_admin()','public.admin_set_review_status(uuid,text)','public.admin_delete_review(uuid)']) f where has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE');
  perform pg_temp.must(bad is null, 'T8 quyền EXECUTE hàm admin sai: ' || coalesce(bad, ''));
  select string_agg(f, ' ') into bad from unnest(array['public.handle_new_user()','public.sync_verified()','public.enforce_review_rules()']) f where has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE');
  perform pg_temp.must(bad is null, 'T8 hàm trigger gọi được từ API: ' || coalesce(bad, ''));
  select string_agg(p.proname, ' ') into bad from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  perform pg_temp.must(bad is null, 'T8 hàm SECURITY DEFINER thiếu search_path: ' || coalesce(bad, ''));
  -- admin_roles gắn với auth.users
  perform pg_temp.must((select count(*) from pg_constraint where conrelid = 'public.admin_roles'::regclass and contype = 'f' and confrelid = 'auth.users'::regclass and confdeltype = 'c') = 1, 'T8 admin_roles phải FK tới auth.users ON DELETE CASCADE');
end $$;

select 'OK – tất cả test phân quyền review + Admin RBAC đạt (đã ROLLBACK, không để lại dữ liệu)' as result;
rollback;
