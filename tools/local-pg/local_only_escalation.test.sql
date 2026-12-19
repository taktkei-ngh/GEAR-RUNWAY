-- Test CHỈ chạy trên Postgres thuần (cần SET SESSION AUTHORIZATION = quyền superuser): mô phỏng đúng PostgREST
-- (session_user = authenticator, current_user = anon/authenticated) rồi thử leo thang đặc quyền.
-- Không dùng được trên Supabase vì role postgres ở đó không phải superuser. Tự ROLLBACK.
begin;
create function pg_temp.expect(sql text) returns text language plpgsql as $$ begin execute sql; return 'ok'; exception when others then return sqlstate; end $$;
create function pg_temp.must(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAIL: %', m; end if; end $$;
create function pg_temp.api(sub uuid, r text) returns void language plpgsql as $$ begin
  execute 'reset role'; execute 'reset session authorization';
  perform set_config('request.jwt.claims', json_build_object('sub', sub, 'role', r)::text, true);
  execute 'set local session authorization authenticator'; execute format('set local role %I', r); end $$;

select pg_temp.api('aaaaaaaa-0000-0000-0000-00000000000a', 'authenticated');
do $$ begin
  perform pg_temp.must(session_user = 'authenticator' and current_user = 'authenticated', 'phiên phải là authenticator → authenticated');
  perform pg_temp.must(pg_temp.expect('set role postgres') = '42501', 'authenticated SET ROLE postgres được');
  perform pg_temp.must(pg_temp.expect('set role supabase_admin') <> 'ok', 'authenticated SET ROLE supabase_admin được');
  perform pg_temp.must(pg_temp.expect('create function public.btrim(text) returns text language sql as $f$ select 1::text $f$') = '42501', 'authenticated tạo được hàm trong public');
  perform pg_temp.must(pg_temp.expect('create table public.evil(x int)') = '42501', 'authenticated tạo được bảng trong public');
  perform pg_temp.must(pg_temp.expect('select count(*) from auth.users') = '42501', 'authenticated đọc được auth.users');
  perform pg_temp.must(pg_temp.expect('select count(*) from pg_authid') = '42501', 'authenticated đọc được pg_authid');
end $$;
-- Lưu ý: SET ROLE được kiểm theo session_user (authenticator là thành viên của anon và authenticated), nên bản thân PostgreSQL cho phép
-- anon↔authenticated trong cùng phiên. Ranh giới thật là: client KHÔNG chạy được SQL tuỳ ý, chỉ gọi REST/RPC đã được GRANT + RLS + kiểm tra trong hàm.
reset role; reset session authorization;

-- Trigger đăng ký chạy được khi người kích hoạt KHÔNG có EXECUTE trên hàm trigger (mô phỏng GoTrue/supabase_auth_admin chèn vào auth.users)
do $$ begin if not exists (select 1 from pg_roles where rolname = 'gotrue_sim') then create role gotrue_sim nologin; end if; end $$;
grant usage on schema auth to gotrue_sim;
grant insert, update, select on auth.users to gotrue_sim;
set local role gotrue_sim;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('aaaaaaaa-0000-0000-0000-0000000000f1', 'gotrue@sim.local', null, '{"full_name":"Sim"}');
update auth.users set email_confirmed_at = now() where id = 'aaaaaaaa-0000-0000-0000-0000000000f1';
reset role;
do $$ begin
  perform pg_temp.must((select count(*) from public.profiles where id = 'aaaaaaaa-0000-0000-0000-0000000000f1') = 1, 'trigger đăng ký không chạy khi người chèn thiếu EXECUTE (đăng ký sẽ lỗi!)');
  perform pg_temp.must((select verified from public.profiles where id = 'aaaaaaaa-0000-0000-0000-0000000000f1'), 'sync_verified không chạy khi người cập nhật thiếu EXECUTE');
end $$;
select 'OK – local-only: leo thang đặc quyền bị chặn, trigger đăng ký chạy đúng' as result;
rollback;
