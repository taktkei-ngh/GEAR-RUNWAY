-- ============================================================
--  Phase 0.2 – test hồi quy từ đợt audit (tấn công thực tế vào lớp phân quyền). Chạy SAU migration 20261209120000_review_rbac.
--  Chạy được trên Supabase DEV (SQL Editor) hoặc Postgres thuần + tools/local-pg/stub_supabase_auth.sql.
--  Không giả định DB rỗng; chỉ ghi vào các dòng fixture (uuid aaaaaaaa-0000-0000-0000-0000000000xx); 1 transaction, ROLLBACK ở cuối.
--  Nếu dừng giữa chừng hãy chạy ngay:  rollback;
--  Lưu ý: test này KHÔNG chứng minh được những gì cần phiên PostgREST thật (xem docs/backend/PHASE-0.2-AUDIT.md, mục Compatibility).
-- ============================================================
begin;

create function pg_temp.u(n int) returns uuid language sql as $$ select ('aaaaaaaa-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
create function pg_temp.as_owner() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$ begin perform pg_temp.as_owner(); perform set_config('request.jwt.claims', '{"role":"anon"}', true); execute 'set local role anon'; end $$;
create function pg_temp.as_user(n int) returns void language plpgsql as $$ begin perform pg_temp.as_owner();
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.must(cond boolean, msg text) returns void language plpgsql as $$ begin if cond is not true then raise exception 'FAIL: %', msg; end if; end $$;
create function pg_temp.expect(sql text) returns text language plpgsql as $$ begin execute sql; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.errmsg(sql text) returns text language plpgsql as $$ begin execute sql; return ''; exception when others then return sqlstate || ':' || sqlerrm; end $$;
create function pg_temp.rows(sql text) returns bigint language plpgsql as $$ declare n bigint; begin execute sql; get diagnostics n = row_count; return n; end $$;
create function pg_temp.num(sql text) returns bigint language plpgsql as $$ declare n bigint; begin execute sql into n; return n; end $$;

-- Fixtures: 10=A (có review đã duyệt) 11=B (có review đã duyệt) 12=D (chưa có review) 13=E (admin) 14=G (kẻ tấn công, chưa có review)
insert into auth.users (id, email, email_confirmed_at) values
  (pg_temp.u(10), 'a2@test.local', now()), (pg_temp.u(11), 'b2@test.local', now()), (pg_temp.u(12), 'd2@test.local', now()),
  (pg_temp.u(13), 'e2@test.local', now()), (pg_temp.u(14), 'g2@test.local', now());
insert into public.reviews (user_id, rating, title, content, status) values
  (pg_temp.u(10), 5, 'A', 'Review đã duyệt của A, đủ dài.', 'approved'),
  (pg_temp.u(11), 4, 'B', 'Review đã duyệt của B, đủ dài.', 'approved');
insert into public.admin_roles (user_id) values (pg_temp.u(13));
alter table public.reviews disable trigger reviews_rules;
update public.reviews set updated_at = now() - interval '1 minute' where user_id in (pg_temp.u(10), pg_temp.u(11));
alter table public.reviews enable trigger reviews_rules;

-- ---------- R1: upsert (đúng cách Frontend gửi) không được dùng để ghi cột quản trị ----------
do $$ begin
  perform pg_temp.as_user(10);   -- A đã có review => nhánh DO UPDATE
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content) values (5, 'Nội dung hợp lệ đủ dài.') on conflict (user_id) do update set status = 'approved'$q$) = '42501', 'R1 upsert DO UPDATE SET status');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content) values (5, 'Nội dung hợp lệ đủ dài.') on conflict (user_id) do update set is_demo = true$q$) = '42501', 'R1 upsert DO UPDATE SET is_demo');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content) values (5, 'Nội dung hợp lệ đủ dài.') on conflict (user_id) do update set user_id = excluded.user_id$q$) = '42501', 'R1 upsert DO UPDATE SET user_id');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content) values (5, 'Nội dung hợp lệ đủ dài.') on conflict (user_id) do update set created_at = now()$q$) = '42501', 'R1 upsert DO UPDATE SET created_at');
  perform pg_temp.as_user(12);   -- D chưa có review => nhánh INSERT
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (rating, content, status) values (5, 'Nội dung hợp lệ đủ dài.', 'approved') on conflict (user_id) do nothing$q$) = '42501', 'R1 upsert INSERT cột status');
  perform pg_temp.must(pg_temp.expect($q$insert into public.reviews (user_id, rating, content) values (pg_temp.u(11), 5, 'Nội dung hợp lệ đủ dài.') on conflict (user_id) do update set content = excluded.content$q$) = '42501', 'R1 upsert mạo danh B qua user_id');
  perform pg_temp.as_owner();
  perform pg_temp.must((select content from public.reviews where user_id = pg_temp.u(11)) = 'Review đã duyệt của B, đủ dài.', 'R1 review của B bị đổi');
  perform pg_temp.must((select status from public.reviews where user_id = pg_temp.u(10)) = 'approved', 'R1 review của A bị đổi');
end $$;

-- ---------- R2: không đụng được hàng của người khác bằng UPDATE/DELETE biến thể ----------
do $$ begin
  perform pg_temp.as_user(10);
  perform pg_temp.must(pg_temp.rows($q$update public.reviews set content = 'Sửa trộm bằng subquery ở đây.' where id in (select id from public.reviews where user_id = pg_temp.u(11))$q$) = 0, 'R2 UPDATE bằng subquery chạm review của B');
  perform pg_temp.must(pg_temp.rows($q$update public.reviews r set content = 'Sửa trộm bằng FROM ở đây.' from public.reviews r2 where r2.user_id = pg_temp.u(11) and r.id = r2.id$q$) = 0, 'R2 UPDATE … FROM chạm review của B');
  perform pg_temp.must(pg_temp.expect($q$delete from public.reviews where id in (select id from public.reviews where user_id = pg_temp.u(11))$q$) = '42501', 'R2 DELETE bằng subquery');
  perform pg_temp.must(pg_temp.rows($q$select * from public.reviews where user_id = pg_temp.u(11) for update$q$) = 0, 'R2 SELECT … FOR UPDATE khoá được hàng của B');
  perform pg_temp.as_owner();
end $$;

-- ---------- R3: hàm admin không làm lộ review có tồn tại hay không (không có "oracle") ----------
do $$ declare e1 text; e2 text; rid uuid; begin
  select id into rid from public.reviews where user_id = pg_temp.u(11);
  perform pg_temp.as_user(14);   -- G: thành viên thường
  e1 := pg_temp.errmsg(format('select public.admin_delete_review(%L::uuid)', rid));
  e2 := pg_temp.errmsg('select public.admin_delete_review(gen_random_uuid())');
  perform pg_temp.must(e1 = e2 and e1 like '42501:%', 'R3 admin_delete_review trả lời khác nhau cho id có/không tồn tại: ' || e1 || ' | ' || e2);
  e1 := pg_temp.errmsg(format($q$select public.admin_set_review_status(%L::uuid, 'rejected')$q$, rid));
  e2 := pg_temp.errmsg($q$select public.admin_set_review_status(gen_random_uuid(), 'rejected')$q$);
  perform pg_temp.must(e1 = e2 and e1 like '42501:%', 'R3 admin_set_review_status có oracle: ' || e1 || ' | ' || e2);
  perform pg_temp.as_anon();
  perform pg_temp.must(pg_temp.expect(format('select public.admin_delete_review(%L::uuid)', rid)) = '42501', 'R3 anon gọi được admin_delete_review');
  perform pg_temp.must(pg_temp.expect(format($q$select public.admin_set_review_status(%L::uuid, 'rejected')$q$, rid)) = '42501', 'R3 anon gọi được admin_set_review_status');
  perform pg_temp.must(pg_temp.expect('select public.is_admin()') = '42501', 'R3 anon gọi được is_admin');
  perform pg_temp.as_owner();
  perform pg_temp.must((select status from public.reviews where id = rid) = 'approved', 'R3 review bị đổi bởi người không phải admin');
end $$;

-- ---------- R4: bảng/schema nhạy cảm, bảng nhật ký, hàm trigger ----------
do $$ begin
  perform pg_temp.as_user(14);
  perform pg_temp.must(pg_temp.expect('select count(*) from auth.users') = '42501', 'R4 authenticated đọc được auth.users');
  perform pg_temp.must(pg_temp.expect('select count(*) from pg_authid') = '42501', 'R4 authenticated đọc được pg_authid');
  perform pg_temp.must(pg_temp.expect($q$insert into public.review_moderation_log (review_id, action) values (gen_random_uuid(), 'approved')$q$) = '42501', 'R4 authenticated ghi được nhật ký');
  perform pg_temp.must(pg_temp.expect('select public.enforce_review_rules()') = '42501', 'R4 authenticated gọi được hàm trigger enforce_review_rules');
  perform pg_temp.must(pg_temp.expect('select public.handle_new_user()') = '42501', 'R4 authenticated gọi được handle_new_user');
  perform pg_temp.as_anon();
  perform pg_temp.must(pg_temp.expect('select count(*) from auth.users') = '42501', 'R4 anon đọc được auth.users');
  perform pg_temp.must(pg_temp.expect('select public.sync_verified()') = '42501', 'R4 anon gọi được sync_verified');
  perform pg_temp.as_owner();
end $$;

-- ---------- R5: kẻ tấn công đổi search_path / dựng bảng tạm trùng tên để lừa hàm SECURITY DEFINER ----------
do $$ begin
  perform pg_temp.as_user(14);
  perform pg_temp.must(pg_temp.expect('create temp table admin_roles (user_id uuid, role text)') = 'ok', 'R5 dựng test: không tạo được bảng tạm');
  perform pg_temp.must(pg_temp.expect($q$insert into pg_temp.admin_roles values (pg_temp.u(14), 'admin')$q$) = 'ok', 'R5 dựng test: không ghi được bảng tạm');
  perform pg_temp.must(pg_temp.expect('set local search_path = pg_temp, public') = 'ok', 'R5 dựng test: không đổi được search_path');
  perform pg_temp.must(pg_temp.num('select public.is_admin()::int') = 0, 'R5 bảng tạm admin_roles trùng tên đã lừa được is_admin()');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_delete_review(gen_random_uuid())$q$) = '42501', 'R5 bảng tạm trùng tên đã lừa được admin_delete_review');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_set_review_status(gen_random_uuid(), 'approved')$q$) = '42501', 'R5 bảng tạm trùng tên đã lừa được admin_set_review_status');
  perform pg_temp.as_owner();
  execute 'reset search_path';
end $$;

-- ---------- R6: admin thật vẫn hoạt động dù search_path bị đổi (hàm ghim search_path) ----------
do $$ declare rid uuid; begin
  select id into rid from public.reviews where user_id = pg_temp.u(10);
  perform pg_temp.as_user(13);
  perform pg_temp.must(pg_temp.expect('set local search_path = pg_temp') = 'ok', 'R6 dựng test');
  perform pg_temp.must(pg_temp.expect(format($q$select public.admin_set_review_status(%L::uuid, 'rejected')$q$, rid)) = 'ok', 'R6 admin thật bị hỏng khi search_path bị đổi');
  perform pg_temp.as_owner();
  execute 'reset search_path';
  perform pg_temp.must((select status from public.reviews where id = rid) = 'rejected', 'R6 admin không từ chối được');
end $$;

-- ---------- R8: nhật ký kiểm duyệt ghi CHÍNH XÁC (Phase 1 – P0.4): từng dòng đúng review/tác giả/hành động/trạng thái trước/admin; snapshot khi xoá đủ và không lộ dữ liệu cá nhân ----------
do $$
declare rid_a uuid; rid_b uuid; r record; n int; seq text; snap jsonb;
begin
  select id into rid_a from public.reviews where user_id = pg_temp.u(10);   -- A: R6 đã từ chối bằng admin => 1 dòng log (rejected, trước đó approved)
  select id into rid_b from public.reviews where user_id = pg_temp.u(11);   -- B: các lần thử của thành viên ở R3 KHÔNG được để lại dòng log nào
  perform pg_temp.must((select count(*) from public.review_moderation_log where review_id = rid_b) = 0, 'R8 thao tác bị từ chối của người không phải admin đã để lại dòng nhật ký');
  perform pg_temp.as_user(13);
  perform pg_temp.must(pg_temp.expect(format($q$select public.admin_set_review_status(%L::uuid, 'approved')$q$, rid_a)) = 'ok', 'R8 admin duyệt A');
  perform pg_temp.must(pg_temp.expect(format($q$select public.admin_set_review_status(%L::uuid, 'pending')$q$, rid_a)) = 'ok', 'R8 admin đưa A về pending');
  perform pg_temp.must(pg_temp.expect(format($q$select public.admin_set_review_status(%L::uuid, 'rejected')$q$, rid_a)) = 'ok', 'R8 admin từ chối A');
  perform pg_temp.must(pg_temp.expect(format($q$select public.admin_set_review_status(%L::uuid, 'hacked')$q$, rid_a)) = '22023', 'R8 status sai phải bị từ chối');
  perform pg_temp.must(pg_temp.expect($q$select public.admin_set_review_status(gen_random_uuid(), 'approved')$q$) = 'P0002', 'R8 id không tồn tại');
  perform pg_temp.must(pg_temp.expect(format('select public.admin_delete_review(%L::uuid)', rid_b)) = 'ok', 'R8 admin xoá review của B');
  perform pg_temp.must(pg_temp.expect('select public.admin_delete_review(gen_random_uuid())') = 'ok', 'R8 xoá id không tồn tại trả false, không lỗi');
  perform pg_temp.as_owner();
  -- (1) chuỗi hành động trên review của A, theo thứ tự, mỗi dòng đúng admin + tác giả + review
  select string_agg(action || ':' || coalesce(previous_status, '∅'), ' > ' order by id), count(*) into seq, n from public.review_moderation_log where review_id = rid_a;
  perform pg_temp.must(seq = 'rejected:approved > approved:rejected > pending:approved > rejected:pending', 'R8 chuỗi nhật ký của A sai: ' || coalesce(seq, 'NULL'));
  perform pg_temp.must((select count(*) from public.review_moderation_log where review_id = rid_a and admin_id = pg_temp.u(13) and author_id = pg_temp.u(10) and snapshot is null and created_at >= now() - interval '1 minute') = n, 'R8 có dòng log sai admin/tác giả/snapshot/thời gian');
  -- (2) các lần bị từ chối (status sai, id không tồn tại) KHÔNG sinh dòng log
  perform pg_temp.must((select count(*) from public.review_moderation_log where review_id = rid_a) = 4, 'R8 số dòng log của A phải đúng 4 (không ghi lần thất bại)');
  perform pg_temp.must((select count(*) from public.review_moderation_log where admin_id = pg_temp.u(13) and review_id not in (rid_a, rid_b)) = 0, 'R8 có dòng log cho review không tồn tại');
  -- (3) xoá B: đúng 1 dòng, action deleted, previous_status approved, snapshot đủ & đúng, không chứa dữ liệu cá nhân
  select * into r from public.review_moderation_log where review_id = rid_b;
  perform pg_temp.must(found and (select count(*) from public.review_moderation_log where review_id = rid_b) = 1, 'R8 xoá B phải để đúng 1 dòng log');
  perform pg_temp.must(r.action = 'deleted' and r.previous_status = 'approved' and r.admin_id = pg_temp.u(13) and r.author_id = pg_temp.u(11), 'R8 dòng log xoá sai action/previous_status/admin/tác giả');
  snap := r.snapshot;
  perform pg_temp.must((select array_agg(k order by k) from jsonb_object_keys(snap) k) = array['content', 'created_at', 'rating', 'title'], 'R8 snapshot phải có đúng 4 khoá rating/title/content/created_at, thực tế: ' || coalesce((select string_agg(k, ',') from jsonb_object_keys(snap) k), 'NULL (không có snapshot)'));
  perform pg_temp.must(snap->>'content' = 'Review đã duyệt của B, đủ dài.' and (snap->>'rating')::int = 4 and snap->>'title' = 'B' and (snap->>'created_at')::timestamptz is not null, 'R8 snapshot sai nội dung');
  perform pg_temp.must(snap::text !~* 'b2@test\.local|user_id|email|display_name|avatar', 'R8 snapshot lộ dữ liệu cá nhân (email/user_id/tên/ảnh)');
  perform pg_temp.must(not exists (select 1 from public.reviews where id = rid_b), 'R8 review B phải đã bị xoá');
  -- (4) log không sửa/xoá được qua API kể cả với admin (đã chặn bằng GRANT+RLS; nhắc lại ở đây cho dòng log vừa tạo)
  perform pg_temp.as_user(13);
  perform pg_temp.must(pg_temp.expect($q$update public.review_moderation_log set action = 'approved'$q$) = '42501', 'R8 admin sửa được nhật ký');
  perform pg_temp.must(pg_temp.expect('delete from public.review_moderation_log') = '42501', 'R8 admin xoá được nhật ký');
  perform pg_temp.as_owner();
end $$;

-- ---------- R7: GHI NHẬN LỖI ĐÃ BIẾT (không phải assertion) – F-DB-3: dữ liệu hồ sơ lấy thẳng từ metadata do client tự khai ----------
do $$ declare n int; a int; v text; begin
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    (pg_temp.u(15), 'h2@test.local', now(), jsonb_build_object('full_name', 'GEAR RUNWAY Admin ✔', 'avatar_url', 'javascript:alert(1)'));
  select avatar_url into v from public.profiles where id = pg_temp.u(15);
  raise notice 'KNOWN-ISSUE F-DB-3: avatar_url lưu nguyên "%" (không kiểm scheme/host/độ dài); display_name tuỳ ý, vd "%"', v, (select display_name from public.profiles where id = pg_temp.u(15));
  raise notice 'DIAG: authenticated có CREATE trên schema public? %  | anon? %', has_schema_privilege('authenticated', 'public', 'CREATE'), has_schema_privilege('anon', 'public', 'CREATE');
end $$;

select 'OK – test hồi quy audit Phase 0.2 đạt (đã ROLLBACK, không để lại dữ liệu)' as result;
rollback;
