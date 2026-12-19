#!/bin/sh
# Chạy migration + test trên POSTGRES THUẦN (scratch), KHÔNG dùng cho Supabase.
#   1) migration đã triển khai không bị sửa (checksum)         2) baseline: up×2 + test 00
#   3) +RBAC: up×2 + test 01 + 02 (DB sạch)                    4) cùng test trên DB ĐÃ CÓ DỮ LIỆU (+admin thật, nhật ký): đạt và không đổi dữ liệu
#   5) schema.sql ≡ baseline+migrations (cài mới / nâng cấp)   6) rollback RBAC: bị chặn khi thiếu xác nhận, về đúng baseline, chạy lại được, dữ liệu nguyên vẹn
#   7) rollback baseline sau RBAC (sai thứ tự) phải THẤT BẠI an toàn, không mất dữ liệu     8) migration RBAC là nguyên tử (lỗi giữa chừng không để lại gì)
#   9) rollback baseline đúng thứ tự dọn sạch     10) test chỉ-Postgres-thuần (leo thang đặc quyền, trigger đăng ký)     11) đề xuất proposed/ : test + rollback
# Cần: psql, pg_dump. DATABASE_URL trỏ DB scratch + ALLOW_SCRATCH=1.  ⚠️ Script DROP schema public + auth của DB đó.
set -eu
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?Đặt DATABASE_URL tới DB scratch}"
refuse() { echo "Từ chối: $1"; exit 2; }
[ "${ALLOW_SCRATCH:-}" = "1" ] || refuse "đặt ALLOW_SCRATCH=1 để xác nhận đây là DB scratch"
case "$DATABASE_URL" in *scratch*) ;; *) refuse "DATABASE_URL phải chứa 'scratch'";; esac
case "$DATABASE_URL" in *supabase.co*|*supabase.com*|*pooler*|*pgbouncer*) refuse "URL trông giống Supabase";; esac
P="psql -X -q -v ON_ERROR_STOP=1 $DATABASE_URL"
DB="$($P -At -c 'select current_database()')"
case "$DB" in *scratch*) ;; *) refuse "tên database thật ('$DB') không chứa 'scratch'";; esac
[ "$($P -At -c "select count(*) from pg_roles where rolname in ('supabase_admin','supabase_auth_admin','supabase_storage_admin','dashboard_user','pgbouncer')")" = "0" ] || refuse "database có role của Supabase – đây không phải Postgres thuần"

STUB=../tools/local-pg/stub_supabase_auth.sql; ESC=../tools/local-pg/local_only_escalation.test.sql
M1=migrations/20261209000000_baseline_reviews.sql;  D1=rollbacks/20261209000000_baseline_reviews.down.sql
M2=migrations/20261209120000_review_rbac.sql;       D2=rollbacks/20261209120000_review_rbac.down.sql
PM=proposed/20261210000000_profile_input_hardening.sql; PD=proposed/20261210000000_profile_input_hardening.down.sql
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
CONFIRM="select set_config('app.allow_destructive_rollback','yes',false);"

reset() { $P -c "drop schema if exists public cascade; drop schema if exists auth cascade; create schema public;" 2>/dev/null; $P -f $STUB 2>/dev/null; }
# Ảnh chụp cấu trúc: pg_dump schema public + trigger trên auth.users; GRANT/REVOKE được sắp xếp để không phụ thuộc thứ tự cấp quyền.
snap()  { { pg_dump -s -n public -O "$DATABASE_URL" | grep -v -E '^(--|\\restrict|\\unrestrict)' | sed '/^$/N;/^\n$/D' > "$TMP/raw.snap"
            grep -v -E '^(GRANT|REVOKE) ' "$TMP/raw.snap"; echo '--- ACL (đã sắp xếp) ---'; grep -E '^(GRANT|REVOKE) ' "$TMP/raw.snap" | sort
            $P -At -c "select 'TRG '||tgname||' '||tgrelid::regclass||' '||tgenabled::text from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal order by 1"; } > "$1"; }
datahash() { $P -At -c "select md5(coalesce((select string_agg(r::text,'|' order by id) from public.reviews r),'')) || md5(coalesce((select string_agg(p::text,'|' order by id) from public.profiles p),''))"; }
fullhash() { $P -At -c "select md5(coalesce((select string_agg(r::text,'|' order by id) from public.reviews r),'')) || md5(coalesce((select string_agg(p::text,'|' order by id) from public.profiles p),'')) || md5(coalesce((select string_agg(a::text,'|' order by user_id) from public.admin_roles a),'-')) || md5(coalesce((select string_agg(l::text,'|' order by id) from public.review_moderation_log l),'-'))"; }
seed()  { $P -c "insert into auth.users (id,email,raw_user_meta_data,email_confirmed_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001','x1@seed.local','{\"full_name\":\"Seed 1\"}',now()),
  ('bbbbbbbb-0000-0000-0000-000000000002','x2@seed.local','{}',null),
  ('bbbbbbbb-0000-0000-0000-000000000003','x3@seed.local','{}',now()),
  ('bbbbbbbb-0000-0000-0000-000000000004','x4@seed.local','{}',now());
  insert into public.reviews (user_id,rating,title,content,status,is_demo) values
  ('bbbbbbbb-0000-0000-0000-000000000001',5,'t1','Review đã duyệt dữ liệu thật.','approved',false),
  ('bbbbbbbb-0000-0000-0000-000000000002',4,null,'Review chờ duyệt dữ liệu thật.','pending',false),
  ('bbbbbbbb-0000-0000-0000-000000000003',3,'t3','Review bị từ chối dữ liệu thật.','rejected',false),
  ('bbbbbbbb-0000-0000-0000-000000000004',2,'t4','Review demo đã duyệt dữ liệu.','approved',true);"; }
seed_admin() { $P -c "insert into public.admin_roles (user_id) values ('bbbbbbbb-0000-0000-0000-000000000001');
  insert into public.review_moderation_log (review_id,author_id,action,previous_status,admin_id)
  select id,user_id,'approved','pending','bbbbbbbb-0000-0000-0000-000000000001' from public.reviews where status='approved' and not is_demo;"; }
unseed() { $P -c "delete from auth.users where email like '%@seed.local'"; }
run_test() { out="$($P -f "$1" 2>&1)" || { echo "$out" | grep -E "FAIL|ERROR" | head -3; echo "✖ $1 KHÔNG đạt"; exit 1; }; echo "$out" | grep -E "OK" | sed 's/^/   /'; }
same() { diff -u "$1" "$2" >/dev/null && echo "   $3" || { diff -u "$1" "$2" | head -40; echo "✖ $4"; exit 1; }; }

echo "1) migration/rollback/schema.sql đã đóng băng không bị sửa (checksum)"
sha256sum -c tests/migrations.sha256
sha256sum -c tests/frozen-files.sha256        # 2 migration + 2 rollback + schema.sql: cố ý đổi thì phải cập nhật tệp này trong cùng commit

echo "2) baseline: up×2 + test 00 (DB sạch)"
reset; $P -f "$M1"; $P -f "$M1"; run_test tests/00_baseline_rls.test.sql

echo "3) +RBAC: up×2 + test 01 + 02 (DB sạch)"
$P -f "$M2"; $P -f "$M2"; run_test tests/01_review_rbac.test.sql; run_test tests/02_audit_regression.test.sql

echo "4) test trên DB ĐÃ CÓ dữ liệu: đạt và không làm đổi dữ liệu"
reset; $P -f "$M1"; seed; H0="$(datahash)"; snap "$TMP/A.snap"
run_test tests/00_baseline_rls.test.sql; [ "$(datahash)" = "$H0" ] && echo "   baseline: dữ liệu không đổi sau test 00" || { echo "✖ test 00 làm đổi dữ liệu"; exit 1; }
$P -f "$M2"; $P -f "$M2"
[ "$(datahash)" = "$H0" ] && echo "   migration RBAC không đổi dữ liệu reviews/profiles" || { echo "✖ dữ liệu bị đổi bởi migration"; exit 1; }
snap "$TMP/B.snap"; seed_admin; HF="$(fullhash)"
run_test tests/01_review_rbac.test.sql; run_test tests/02_audit_regression.test.sql
[ "$(fullhash)" = "$HF" ] && echo "   RBAC: dữ liệu (kể cả admin_roles, nhật ký) không đổi sau test 01/02" || { echo "✖ test 01/02 làm đổi dữ liệu"; exit 1; }

echo "5) schema.sql ≡ baseline+migrations"
reset; $P -f schema.sql; $P -f schema.sql; snap "$TMP/C.snap"
same "$TMP/B.snap" "$TMP/C.snap" "cài mới (schema.sql ×2): giống hệt" "schema.sql lệch migrations"
run_test tests/01_review_rbac.test.sql
reset; $P -f "$M1"; seed; $P -f schema.sql; snap "$TMP/D.snap"
same "$TMP/B.snap" "$TMP/D.snap" "nâng cấp (baseline→schema.sql): giống hệt" "nâng cấp bằng schema.sql lệch"
[ "$(datahash)" = "$H0" ] && echo "   dữ liệu không đổi"

echo "6) rollback RBAC"
reset; $P -f "$M1"; seed; H0="$(datahash)"; $P -f "$M2"; seed_admin
if $P -f "$D2" >/dev/null 2>&1; then echo "✖ rollback chạy không cần xác nhận"; exit 1; else echo "   chặn đúng khi thiếu xác nhận"; fi
( echo "$CONFIRM"; cat "$D2" ) | $P; snap "$TMP/E.snap"
same "$TMP/A.snap" "$TMP/E.snap" "về đúng trạng thái baseline (schema + quyền + policy + hàm)" "rollback không về đúng baseline"
[ "$(datahash)" = "$H0" ] && echo "   dữ liệu reviews/profiles nguyên vẹn"
( echo "$CONFIRM"; cat "$D2" ) | $P; snap "$TMP/E2.snap"
same "$TMP/A.snap" "$TMP/E2.snap" "chạy rollback lần 2 vẫn an toàn (idempotent)" "rollback lần 2 làm lệch"
unseed; run_test tests/00_baseline_rls.test.sql
$P -f "$M2"; run_test tests/01_review_rbac.test.sql

echo "7) rollback baseline SAI THỨ TỰ (khi RBAC còn) phải thất bại an toàn"
reset; $P -f "$M1"; $P -f "$M2"; seed; H0="$(datahash)"
if ( echo "$CONFIRM"; cat "$D1" ) | $P >/dev/null 2>&1; then echo "✖ rollback baseline chạy được khi RBAC còn → mất dữ liệu"; exit 1; else echo "   thất bại đúng (không xoá được reviews khi hàm admin còn phụ thuộc)"; fi
[ "$(datahash)" = "$H0" ] && echo "   dữ liệu và bảng vẫn còn nguyên" || { echo "✖ dữ liệu bị mất"; exit 1; }

echo "8) migration RBAC nguyên tử (chạy một mình trên DB rỗng phải lỗi và không để lại gì)"
reset
if psql -X -q -1 -v ON_ERROR_STOP=1 "$DATABASE_URL" -f "$M2" >/dev/null 2>&1; then echo "✖ chạy được RBAC khi chưa có baseline"; exit 1; fi
[ "$($P -At -c "select count(*) from information_schema.tables where table_schema='public'")" = "0" ] && echo "   lỗi đúng và không để lại bảng nào (trong 1 transaction)" || { echo "✖ để lại đối tượng"; exit 1; }

echo "9) rollback đúng thứ tự RBAC rồi baseline: bị chặn khi thiếu xác nhận và sạch khi có xác nhận"
reset; $P -f "$M1"; $P -f "$M2"
if $P -f "$D1" >/dev/null 2>&1; then echo "✖ rollback baseline không cần xác nhận"; exit 1; else echo "   chặn đúng"; fi
( echo "$CONFIRM"; cat "$D2" "$D1" ) | $P
LEFT=$($P -At -c "select (select count(*) from information_schema.tables where table_schema='public') + (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal) + (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')")
[ "$LEFT" = "0" ] && echo "   không còn đối tượng nào của dự án" || { echo "✖ còn $LEFT đối tượng"; exit 1; }

echo "10) test chỉ-Postgres-thuần: leo thang đặc quyền kiểu PostgREST + trigger đăng ký"
reset; $P -f "$M1"; $P -f "$M2"; run_test "$ESC"

echo "11) đề xuất proposed/: áp dụng, test, rollback về đúng trạng thái trước"
reset; $P -f "$M1"; $P -f "$M2"; seed; H0="$(datahash)"; snap "$TMP/F.snap"
$P -f "$PM"; $P -f "$PM"; run_test proposed/03_profile_input_hardening.test.sql; run_test tests/01_review_rbac.test.sql; run_test tests/02_audit_regression.test.sql
[ "$(datahash)" = "$H0" ] && echo "   đề xuất không đổi dữ liệu hiện có"
$P -f "$PD"; snap "$TMP/G.snap"; same "$TMP/F.snap" "$TMP/G.snap" "rollback đề xuất về đúng trạng thái trước" "rollback đề xuất lệch"
echo "TẤT CẢ ĐẠT"
