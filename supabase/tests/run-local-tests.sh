#!/bin/sh
# Chạy migration + test trên POSTGRES THUẦN (scratch), KHÔNG dùng cho Supabase.
# Kiểm:  (1) migration cũ không bị sửa (checksum)   (2) baseline: up×2 + test 00
#        (3) +RBAC: up×2 + test 01, dữ liệu reviews/profiles KHÔNG đổi
#        (4) schema.sql ≡ baseline+migrations (cài mới và nâng cấp)   (5) rollback: bị chặn khi thiếu xác nhận, về đúng trạng thái trước, dữ liệu nguyên vẹn, up lại + test lại
# Cần: psql, pg_dump. DATABASE_URL trỏ DB scratch (tên chứa "scratch") + ALLOW_SCRATCH=1.  ⚠️ Script DROP schema public + auth của DB đó.
set -eu
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?Đặt DATABASE_URL tới DB scratch}"
[ "${ALLOW_SCRATCH:-}" = "1" ] || { echo "Từ chối: đặt ALLOW_SCRATCH=1 để xác nhận đây là DB scratch"; exit 2; }
case "$DATABASE_URL" in *scratch*) ;; *) echo "Từ chối: DATABASE_URL phải chứa 'scratch'"; exit 2;; esac
P="psql -X -q -v ON_ERROR_STOP=1 $DATABASE_URL"
M1=migrations/20261209000000_baseline_reviews.sql;  D1=rollbacks/20261209000000_baseline_reviews.down.sql
M2=migrations/20261209120000_review_rbac.sql;       D2=rollbacks/20261209120000_review_rbac.down.sql
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

reset() { $P -c "drop schema if exists public cascade; drop schema if exists auth cascade; create schema public;" 2>/dev/null; $P -f tests/_stub_supabase_auth.sql; }
# Ảnh chụp cấu trúc: pg_dump schema public (+ trigger trên auth.users). Dòng GRANT/REVOKE được sắp xếp để không phụ thuộc thứ tự cấp quyền.
snap()  { { pg_dump -s -n public -O "$DATABASE_URL" | grep -v -E '^(--|\\restrict|\\unrestrict)' | sed '/^$/N;/^\n$/D' > "$TMP/raw.snap"
            grep -v -E '^(GRANT|REVOKE) ' "$TMP/raw.snap"; echo '--- ACL (đã sắp xếp) ---'; grep -E '^(GRANT|REVOKE) ' "$TMP/raw.snap" | sort
            $P -At -c "select 'TRG '||tgname||' '||tgrelid::regclass||' '||tgenabled::text from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal order by 1"; } > "$1"; }
datahash() { $P -At -c "select md5(coalesce((select string_agg(r::text,'|' order by id) from public.reviews r),'')) || md5(coalesce((select string_agg(p::text,'|' order by id) from public.profiles p),''))"; }
seed()  { $P -c "insert into auth.users (id,email,raw_user_meta_data,email_confirmed_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001','x1@seed.local','{\"full_name\":\"Seed 1\"}',now()),
  ('bbbbbbbb-0000-0000-0000-000000000002','x2@seed.local','{}',null),
  ('bbbbbbbb-0000-0000-0000-000000000003','x3@seed.local','{}',now());
  insert into public.reviews (user_id,rating,title,content,status,is_demo) values
  ('bbbbbbbb-0000-0000-0000-000000000001',5,'t1','Review đã duyệt dữ liệu thật.','approved',false),
  ('bbbbbbbb-0000-0000-0000-000000000002',4,null,'Review chờ duyệt dữ liệu thật.','pending',false),
  ('bbbbbbbb-0000-0000-0000-000000000003',3,'t3','Review bị từ chối dữ liệu thật.','rejected',false);"; }
run_test() { out="$($P -f "$1" 2>&1)" || { echo "$out" | grep -E "FAIL|ERROR" | head -3; echo "✖ $1 KHÔNG đạt"; exit 1; }; echo "$out" | grep -E "OK" | sed 's/^/   /'; }

echo "1) migration đã triển khai không bị sửa (checksum)"
sha256sum -c tests/migrations.sha256

echo "2) baseline: up×2 + test 00 (DB sạch)"
reset; $P -f "$M1"; $P -f "$M1"; run_test tests/00_baseline_rls.test.sql

echo "3) +RBAC: up×2 + test 01 (DB sạch); với dữ liệu thật: không đổi sau migration"
$P -f "$M2"; $P -f "$M2"; run_test tests/01_review_rbac.test.sql
reset; $P -f "$M1"; seed; H0="$(datahash)"; snap "$TMP/A.snap"
$P -f "$M2"; $P -f "$M2"
[ "$(datahash)" = "$H0" ] && echo "   dữ liệu reviews/profiles không đổi" || { echo "✖ dữ liệu bị đổi bởi migration"; exit 1; }
snap "$TMP/B.snap"

echo "4) schema.sql ≡ baseline+migrations"
reset; $P -f schema.sql; $P -f schema.sql; snap "$TMP/C.snap"
diff -u "$TMP/B.snap" "$TMP/C.snap" >/dev/null && echo "   cài mới (schema.sql ×2)  : giống hệt" || { diff -u "$TMP/B.snap" "$TMP/C.snap" | head -30; echo "✖ schema.sql lệch"; exit 1; }
run_test tests/01_review_rbac.test.sql
reset; $P -f "$M1"; seed; $P -f schema.sql; snap "$TMP/D.snap"
diff -u "$TMP/B.snap" "$TMP/D.snap" >/dev/null && echo "   nâng cấp (baseline→schema.sql): giống hệt" || { echo "✖ nâng cấp lệch"; exit 1; }
[ "$(datahash)" = "$H0" ] && echo "   dữ liệu không đổi"

echo "5) rollback RBAC"
reset; $P -f "$M1"; $P -f "$M2"; seed
if $P -f "$D2" >/dev/null 2>&1; then echo "✖ rollback chạy không cần xác nhận"; exit 1; else echo "   chặn đúng khi thiếu xác nhận"; fi
$P -c "insert into public.admin_roles (user_id) values ('bbbbbbbb-0000-0000-0000-000000000001')"
H1="$(datahash)"
( echo "select set_config('app.allow_destructive_rollback','yes',false);"; cat "$D2" ) | $P
snap "$TMP/E.snap"
diff -u "$TMP/A.snap" "$TMP/E.snap" >/dev/null && echo "   về đúng trạng thái baseline (schema + quyền + policy + hàm)" || { diff -u "$TMP/A.snap" "$TMP/E.snap" | head -40; echo "✖ rollback không về đúng baseline"; exit 1; }
[ "$(datahash)" = "$H1" ] && echo "   dữ liệu reviews/profiles nguyên vẹn"
$P -c "delete from auth.users where email like '%@seed.local'"      # dọn dữ liệu seed để test chạy trên DB sạch
run_test tests/00_baseline_rls.test.sql
$P -f "$M2"; run_test tests/01_review_rbac.test.sql

echo "6) rollback baseline (huỷ profiles/reviews) bị chặn khi thiếu xác nhận và sạch khi có xác nhận"
if $P -f "$D1" >/dev/null 2>&1; then echo "✖ rollback baseline chạy không cần xác nhận"; exit 1; else echo "   chặn đúng"; fi
( echo "select set_config('app.allow_destructive_rollback','yes',false);"; cat "$D2" "$D1" ) | $P
LEFT=$($P -At -c "select (select count(*) from information_schema.tables where table_schema='public') + (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal) + (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public')")
[ "$LEFT" = "0" ] && echo "   không còn đối tượng nào của dự án" || { echo "✖ còn $LEFT đối tượng"; exit 1; }
echo "TẤT CẢ ĐẠT"
