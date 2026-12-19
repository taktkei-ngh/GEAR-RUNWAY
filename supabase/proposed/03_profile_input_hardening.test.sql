-- Test cho đề xuất 20261210000000_profile_input_hardening (chạy SAU khi áp dụng nó). Không giả định DB rỗng; 1 transaction, ROLLBACK ở cuối.
-- Nếu dừng giữa chừng hãy chạy ngay:  rollback;
begin;
create function pg_temp.must(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAIL: %', m; end if; end $$;
create function pg_temp.prof(n int) returns public.profiles language sql as $$ select p from public.profiles p where p.id = ('cccccccc-0000-0000-0000-' || lpad(to_hex(n), 12, '0'))::uuid $$;
select set_config('t.snap', (select coalesce(md5(string_agg(p::text, '|' order by id)), '-') from public.profiles p), true);   -- hồ sơ sẵn có phải giữ nguyên

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('cccccccc-0000-0000-0000-000000000001', 'p1@test.local', now(), '{"full_name":"Nguyễn Văn A","avatar_url":"https://lh3.googleusercontent.com/a/ACg8ocAbC-123_xyz=s96-c"}'),
  ('cccccccc-0000-0000-0000-000000000002', 'p2@test.local', now(), '{"full_name":"B","avatar_url":"http://lh3.googleusercontent.com/a/abc"}'),
  ('cccccccc-0000-0000-0000-000000000003', 'p3@test.local', now(), '{"avatar_url":"javascript:alert(1)"}'),
  ('cccccccc-0000-0000-0000-000000000004', 'p4@test.local', now(), '{"avatar_url":"https://evil.example/pixel.gif"}'),
  ('cccccccc-0000-0000-0000-000000000005', 'p5@test.local', now(), jsonb_build_object('avatar_url', 'https://lh3.googleusercontent.com/' || repeat('a', 600))),
  ('cccccccc-0000-0000-0000-000000000006', 'p6@test.local', now(), jsonb_build_object('full_name', E'  Tên\u0007 có\n\t điều khiển ' || repeat('x', 200))),
  ('cccccccc-0000-0000-0000-000000000007', 'p7@test.local', null, '{"avatar_url":"https://lh3.googleusercontent.com.evil.example/a"}'),
  ('cccccccc-0000-0000-0000-000000000008', 'p8@test.local', now(), '{"name":"Chỉ có name","avatar_url":"https://lh3.googleusercontent.com/a/x y"}'),
  ('cccccccc-0000-0000-0000-000000000009', 'p9@test.local', now(), '{}'),
  ('cccccccc-0000-0000-0000-00000000000a', 'pa@test.local', now(), jsonb_build_object('full_name', E'\u202EGEAR RUNWAY Admin')),
  ('cccccccc-0000-0000-0000-00000000000b', 'pb@test.local', now(), jsonb_build_object('full_name', E'\u200B\u200B\u200B')),
  ('cccccccc-0000-0000-0000-00000000000c', 'pc@test.local', now(), jsonb_build_object('full_name', E'\u00A0\u00A0')),
  ('cccccccc-0000-0000-0000-00000000000d', 'pd@test.local', now(), jsonb_build_object('full_name', E'Admin\u0085\u2028Gear')),
  ('cccccccc-0000-0000-0000-00000000000e', 'pe@test.local', now(), jsonb_build_object('full_name', 'Nguyễn   Văn   A', 'avatar_url', 'https://LH3.googleusercontent.com/a/x')),
  ('cccccccc-0000-0000-0000-00000000000f', 'pf@test.local', now(), jsonb_build_object('full_name', repeat('Ư', 61), 'avatar_url', 'https://lh3.googleusercontent.com@evil.example/p.png')),
  ('cccccccc-0000-0000-0000-000000000010', 'pg@test.local', now(), jsonb_build_object('full_name', E'a\nb\tc', 'avatar_url', 'https://lh3.googleusercontent.com:443/a/x')),
  ('cccccccc-0000-0000-0000-000000000011', 'ph@test.local', now(), jsonb_build_object('avatar_url', 'https://lh3.googleusercontent.com/a/ACg8oc?sz=96&x=1#frag'));
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('cccccccc-0000-0000-0000-000000000013', 'pj@test.local', now(), jsonb_build_object('full_name', E'a \u200B b'));   -- bỏ ký tự vô hình rồi mới lộ 2 dấu cách liền nhau
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('cccccccc-0000-0000-0000-000000000012', 'pi@test.local', now(), NULL);   -- metadata NULL không được làm hỏng đăng ký

do $$ begin
  perform pg_temp.must((pg_temp.prof(1)).avatar_url = 'https://lh3.googleusercontent.com/a/ACg8ocAbC-123_xyz=s96-c', 'avatar Google hợp lệ phải được giữ');
  perform pg_temp.must((pg_temp.prof(1)).display_name = 'Nguyễn Văn A', 'tên hợp lệ phải được giữ');
  perform pg_temp.must((pg_temp.prof(2)).avatar_url is null, 'avatar http:// phải bị bỏ');
  perform pg_temp.must((pg_temp.prof(3)).avatar_url is null, 'avatar javascript: phải bị bỏ');
  perform pg_temp.must((pg_temp.prof(4)).avatar_url is null, 'avatar từ host lạ phải bị bỏ');
  perform pg_temp.must((pg_temp.prof(5)).avatar_url is null, 'avatar quá dài phải bị bỏ');
  perform pg_temp.must((pg_temp.prof(7)).avatar_url is null, 'avatar giả mạo host (…googleusercontent.com.evil.example) phải bị bỏ');
  perform pg_temp.must((pg_temp.prof(8)).avatar_url is null, 'avatar có khoảng trắng phải bị bỏ');
  perform pg_temp.must((pg_temp.prof(8)).display_name = 'Chỉ có name', 'tên lấy từ "name" khi không có full_name');
  perform pg_temp.must((pg_temp.prof(6)).display_name !~ '[[:cntrl:]]', 'tên không được chứa ký tự điều khiển');
  perform pg_temp.must(char_length((pg_temp.prof(6)).display_name) <= 60, 'tên phải ≤ 60 ký tự');
  perform pg_temp.must((pg_temp.prof(6)).display_name like 'Tên có%', 'tên phải được làm sạch nhưng giữ nội dung');
  perform pg_temp.must((pg_temp.prof(9)).display_name is null and (pg_temp.prof(9)).avatar_url is null, 'metadata rỗng => null');
  perform pg_temp.must((pg_temp.prof(1)).verified and not (pg_temp.prof(7)).verified, 'verified phải theo email_confirmed_at');
  perform pg_temp.must((pg_temp.prof(10)).display_name = 'GEAR RUNWAY Admin', 'RLO phải bị bỏ (chữ còn nguyên – chặn mạo danh thương hiệu là QUYẾT ĐỊNH CỦA CHỦ DỰ ÁN, không thuộc phạm vi này)');
  perform pg_temp.must((pg_temp.prof(11)).display_name is null, 'tên chỉ gồm zero-width phải là NULL');
  perform pg_temp.must((pg_temp.prof(12)).display_name is null, 'tên chỉ gồm NBSP phải là NULL');
  perform pg_temp.must((pg_temp.prof(13)).display_name = 'Admin Gear', 'U+0085/U+2028 phải thành 1 dấu cách');
  perform pg_temp.must((pg_temp.prof(14)).display_name = 'Nguyễn Văn A', 'nhiều khoảng trắng phải được gộp');
  perform pg_temp.must((pg_temp.prof(14)).avatar_url is null, 'host viết hoa không khớp => NULL (hành vi bảo thủ có chủ đích)');
  perform pg_temp.must(char_length((pg_temp.prof(15)).display_name) = 60, '61 ký tự Unicode phải bị cắt còn 60 (đếm ký tự, không đếm byte)');
  perform pg_temp.must((pg_temp.prof(15)).avatar_url is null, 'URL userinfo (host@evil) phải bị bỏ');
  perform pg_temp.must((pg_temp.prof(16)).display_name = 'a b c', 'xuống dòng/tab phải thành dấu cách');
  perform pg_temp.must((pg_temp.prof(16)).avatar_url is null, 'URL có cổng tường minh bị bỏ (bảo thủ)');
  perform pg_temp.must((pg_temp.prof(17)).avatar_url = 'https://lh3.googleusercontent.com/a/ACg8oc?sz=96&x=1#frag', 'URL Google hợp lệ có query/fragment phải được giữ');
  perform pg_temp.must((pg_temp.prof(19)).display_name = 'a b', 'sau khi bỏ ký tự vô hình phải gộp lại dấu cách (bước gộp thứ hai)');
  perform pg_temp.must((pg_temp.prof(18)).id is not null and (pg_temp.prof(18)).display_name is null and (pg_temp.prof(18)).avatar_url is null, 'metadata NULL vẫn tạo hồ sơ (đăng ký không bị chặn)');
  perform pg_temp.must((select coalesce(md5(string_agg(p::text, '|' order by id)), '-') from public.profiles p where p.id::text not like 'cccccccc-%') = current_setting('t.snap'), 'hồ sơ sẵn có bị thay đổi');
  perform pg_temp.must((select proconfig::text from pg_proc where oid = 'public.handle_new_user()'::regprocedure) like '%search_path=public, pg_temp%', 'handle_new_user phải ghim search_path = public, pg_temp');
  perform pg_temp.must(not has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE') and not has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE'), 'ACL của handle_new_user bị mở lại');
end $$;
select 'OK – test đề xuất profile_input_hardening đạt (đã ROLLBACK)' as result;
rollback;
