#!/bin/sh
# Kiểm tra toàn vẹn gói Phase 0.2 + Phase 1 trong repo hiện tại (chỉ đọc; không sửa repo, không dùng mạng, không cần credentials).
#   sh tools/tests/verify-phase02-package.sh                 chạy mọi kiểm tra không cần database
#   DATABASE_URL=postgresql:///gear_scratch ALLOW_SCRATCH=1 sh tools/tests/verify-phase02-package.sh   chạy thêm bộ test PostgreSQL (DB scratch!)
# Mỗi dòng: [PASS] / [FAIL] / [NOT RUN]. NOT RUN KHÔNG phải PASS. Mã thoát: 0 = không có FAIL, 1 = có FAIL.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; cd "$ROOT" || exit 2
P=0; F=0; NR=0
pass() { P=$((P+1)); echo "[PASS]    $1"; }
fail() { F=$((F+1)); echo "[FAIL]    $1 – $2"; }
norun(){ NR=$((NR+1)); echo "[NOT RUN] $1 – $2"; }
IS_GIT=0; git rev-parse --git-dir >/dev/null 2>&1 && IS_GIT=1

echo "== 1. Cú pháp shell =="
bad=""; cnt=0
for f in tools/*.sh tools/tests/*.sh supabase/tests/*.sh; do [ -f "$f" ] || continue; cnt=$((cnt+1)); sh -n "$f" 2>/dev/null || bad="$bad $f"; done
[ -z "$bad" ] && pass "sh -n cho $cnt script" || fail "sh -n" "$bad"
if command -v bash >/dev/null 2>&1; then
  bad=""; for f in tools/*.sh tools/tests/*.sh supabase/tests/*.sh; do [ -f "$f" ] && { bash -n "$f" 2>/dev/null || bad="$bad $f"; }; done
  [ -z "$bad" ] && pass "bash -n cho $cnt script (gần với Git Bash)" || fail "bash -n" "$bad"
else norun "bash -n" "không có bash"; fi

echo "== 2. .gitattributes & line endings =="
for pat in '\*\.sh' '\*\.sql' '\*\.sha256'; do grep -Eq "^${pat}[[:space:]]+text[[:space:]]+eol=lf[[:space:]]*$" .gitattributes 2>/dev/null && pass ".gitattributes: ${pat} eol=lf" || fail ".gitattributes" "thiếu quy tắc ${pat}"; done
if [ "$IS_GIT" = 1 ]; then list="$(git ls-files --cached --others --exclude-standard -- '*.sh' '*.sql' '*.sha256')"; else list="$(find . -name '*.sh' -o -name '*.sql' -o -name '*.sha256')"; fi
bad=""; for f in $list; do [ "$(tr -cd '\r' < "$f" | wc -c | tr -d ' ')" = 0 ] || bad="$bad $f"; done
[ -z "$bad" ] && pass "không tệp .sh/.sql/.sha256 nào chứa CR" || fail "CRLF" "$bad"

echo "== 3. Checksum =="
( cd supabase && sha256sum -c tests/migrations.sha256 >/dev/null 2>&1 ) && pass "checksum migration baseline (tests/migrations.sha256)" || fail "checksum baseline" "sai hoặc thiếu"
( cd supabase && sha256sum -c tests/frozen-files.sha256 >/dev/null 2>&1 ) && pass "5 tệp DB đóng băng (2 migration, 2 rollback, schema.sql) không đổi" || fail "tệp đóng băng" "có tệp bị sửa"

echo "== 4. Bí mật =="
sh tools/check-no-secrets.sh --history >/tmp/.v02_scan.$$ 2>&1; rc=$?; rm -f /tmp/.v02_scan.$$
case "$rc" in 0) pass "check-no-secrets --history: PASS" ;; 1) fail "check-no-secrets --history" "FAIL (thấy bí mật) – chạy lại để xem vị trí" ;; *) fail "check-no-secrets --history" "LỖI SCANNER (mã $rc) – quét không hoàn tất" ;; esac

echo "== 5. Phạm vi thay đổi =="
if [ "$IS_GIT" = 1 ]; then
  prot=""; for p in index.html assets collections products pages data _assets _src tools/build.py tools/build_support.py tools/build_advisor.py tools/pack.py; do [ -e "$p" ] && prot="$prot $p"; done
  # Phase 1 chỉ được sửa MỘT tệp Frontend: assets/gear/reviews.js. Mọi thứ khác (trang chủ, hero, animation, catalog, AI Advisor, theme…) phải nguyên vẹn.
  if git diff --quiet HEAD -- $prot ':(exclude)assets/gear/reviews.js' 2>/dev/null && [ -z "$(git ls-files --others --exclude-standard -- $prot ':(exclude)assets/gear/reviews.js')" ]; then pass "Frontend/dữ liệu/build không đổi so với HEAD, ngoại trừ assets/gear/reviews.js ($(echo $prot | wc -w | tr -d ' ') mục được bảo vệ)"; else fail "phạm vi" "có thay đổi ngoài reviews.js trong: $(git diff --name-only HEAD -- $prot ':(exclude)assets/gear/reviews.js' | head -3 | tr '\n' ' ')"; fi
  out="$(git status --porcelain | sed 's/^...//' | grep -vE '^(\.gitattributes|\.env\.example|supabase/|tools/|docs/backend/|assets/gear/reviews\.js)' || true)"
  [ -z "$out" ] && pass "mọi thay đổi nằm trong phạm vi package (.gitattributes, .env.example, supabase/, tools/, docs/backend/, assets/gear/reviews.js)" || echo "[INFO]    thay đổi NGOÀI package (có từ trước hoặc của bạn, không phải do package): $(echo "$out" | tr '\n' ' ')"
else norun "phạm vi thay đổi" "không phải git repo"; fi

echo "== 6. supabase/proposed/ không bị triển khai tự động =="
[ -d supabase/proposed ] && pass "supabase/proposed/ tồn tại, nằm NGOÀI supabase/migrations/" || fail "proposed" "thiếu thư mục"
col=""; for f in supabase/proposed/*.sql; do b="$(basename "$f")"; [ -e "supabase/migrations/$b" ] && col="$col $b"; v="${b%%_*}"; case "$v" in [0-9]*) ls supabase/migrations 2>/dev/null | grep -q "^$v" && col="$col $v" ;; esac; done
[ -z "$col" ] && pass "không có tệp/phiên bản nào của proposed/ nằm trong migrations/" || fail "proposed lọt vào migrations" "$col"
bad="$(ls supabase/migrations | grep -vE '^[0-9]{14}_[a-z0-9_]+\.sql$' || true)"; [ -z "$bad" ] && pass "migrations/ chỉ có tệp đúng định dạng <14 số>_ten.sql" || fail "tên migration" "$bad"
if [ -f supabase/config.toml ]; then grep -qi proposed supabase/config.toml && fail "config.toml" "có nhắc tới 'proposed'" || pass "supabase/config.toml không nhắc tới proposed"; else norun "kiểm supabase/config.toml" "tệp không có trong repo này (nằm trên máy bạn) – hãy tự kiểm [db.migrations] schema_paths"; fi
norun "xác nhận CLI bỏ qua supabase/proposed/" "dựa trên tài liệu CLI (chỉ đọc supabase/migrations/); không kiểm chứng được offline"

echo "== 7. git diff --check (khoảng trắng thừa, dòng trống cuối tệp) trên các tệp của package =="
if [ "$IS_GIT" = 1 ]; then
  bad=""; for f in $(git ls-files --cached --others --exclude-standard -- .gitattributes .env.example supabase tools docs/backend); do
    [ -f "$f" ] || continue
    if git ls-files --error-unmatch "$f" >/dev/null 2>&1 && ! git diff --quiet HEAD -- "$f" 2>/dev/null; then git diff --check HEAD -- "$f" >/dev/null 2>&1 || bad="$bad $f"
    elif ! git ls-files --error-unmatch "$f" >/dev/null 2>&1; then git diff --no-index --check /dev/null "$f" >/dev/null 2>&1; [ $? -le 1 ] || bad="$bad $f"; fi
  done
  [ -z "$bad" ] && pass "git diff --check: không có lỗi khoảng trắng" || fail "git diff --check" "$bad"
else norun "git diff --check" "không phải git repo"; fi

echo "== 8. Các bộ test cô lập (không cần database) =="
for t in test-check-no-secrets test-backup-and-tag test-line-endings; do
  out="$(sh "tools/tests/$t.sh" 2>&1)"; rc=$?; last="$(printf '%s\n' "$out" | grep -E 'TỔNG KẾT' | tail -1)"
  [ "$rc" = 0 ] && pass "$t – $last" || fail "$t" "$last"
done

echo "== 8b. Frontend Reviews (Node, không cần gói ngoài) =="
if command -v node >/dev/null 2>&1; then
  node --check assets/gear/reviews.js 2>/dev/null && pass "node --check assets/gear/reviews.js" || fail "node --check" "reviews.js lỗi cú pháp"
  bad=""; for f in tools/tests/reviews/*.js; do node --check "$f" 2>/dev/null || bad="$bad $f"; done; [ -z "$bad" ] && pass "node --check cho test Reviews" || fail "node --check test" "$bad"
  out="$(node --test tools/tests/reviews/reviews.test.js 2>&1)"; rc=$?; sm="$(printf '%s\n' "$out" | grep -E '^# (tests|pass|fail)' | tr '\n' ' ')"
  [ "$rc" = 0 ] && pass "node --test reviews.test.js – $sm" || fail "node --test reviews.test.js" "$sm"
else norun "test Reviews (node)" "không có node"; fi

echo "== 9. Test PostgreSQL (DB scratch) =="
if [ -n "${DATABASE_URL:-}" ] && [ "${ALLOW_SCRATCH:-}" = 1 ]; then
  out="$(sh supabase/tests/run-local-tests.sh 2>&1)"; rc=$?; printf '%s\n' "$out" | tail -1 | grep -q 'TẤT CẢ ĐẠT' && [ "$rc" = 0 ] && pass "run-local-tests.sh: TẤT CẢ ĐẠT" || fail "run-local-tests.sh" "$(printf '%s\n' "$out" | tail -2 | tr '\n' ' ')"
else norun "run-local-tests.sh" "cần DATABASE_URL tới DB scratch + ALLOW_SCRATCH=1 (xem supabase/README.md)"; fi
norun "test trên Supabase thật (preflight_dev.sql, 01/02 trong SQL Editor, db push)" "KHÔNG thuộc môi trường này – bạn phải tự chạy theo checklist ở PHASE-0.2-AUDIT.md"
norun "chạy trên Git Bash / Windows thật" "môi trường không có Windows"

echo; echo "TỔNG KẾT: $P PASS, $F FAIL, $NR NOT RUN"
[ "$F" = 0 ] && { echo "RESULT: KHÔNG CÓ FAIL (các mục NOT RUN vẫn cần được xác minh)"; exit 0; } || { echo "RESULT: CÓ FAIL"; exit 1; }
