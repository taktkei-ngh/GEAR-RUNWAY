#!/bin/sh
# Kiểm thử tools/check-no-secrets.sh trong các repo git TẠM, CÔ LẬP (không đụng repo chính, không dùng secret thật).
#   sh tools/tests/test-check-no-secrets.sh            (dùng `sh`)     |    SCANNER_SH=bash bash tools/tests/test-check-no-secrets.sh
# Secret giả được GHÉP LÚC CHẠY từ các mảnh nên không có chuỗi bí mật hoàn chỉnh nào nằm trong tệp này (không tự làm scanner báo FAIL).
# Mã thoát: 0 = mọi kiểm thử PASS, 1 = có kiểm thử FAIL, 2 = không chạy được bộ test.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; SRC="${SCANNER_UNDER_TEST:-$HERE/../check-no-secrets.sh}"; MAIN="$(cd "$HERE/../.." && pwd)"   # SCANNER_UNDER_TEST: để thử đột biến
SH="${SCANNER_SH:-sh}"
[ -f "$SRC" ] || { echo "Không thấy $SRC"; exit 2; }
REAL_GIT="$(command -v git)" || { echo "thiếu git"; exit 2; }
ROOT="$(mktemp -d)" || exit 2; trap 'rm -rf "$ROOT"' EXIT
export HOME="$ROOT/home"; mkdir -p "$HOME"; export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0
main_state() { { "$REAL_GIT" -C "$MAIN" for-each-ref 2>/dev/null; "$REAL_GIT" -C "$MAIN" status --porcelain 2>/dev/null; "$REAL_GIT" -C "$MAIN" rev-parse HEAD 2>/dev/null; } | sha256sum | cut -d' ' -f1; }
MAIN_BEFORE="$(main_state)"

P=0; F=0
ok()  { P=$((P + 1)); echo "  PASS  $1"; }
bad() { F=$((F + 1)); echo "  FAIL  $1   $2"; }
expect() { # tên, mã_thực, mã_mong_đợi
  if [ "$2" = "$3" ]; then ok "$1 (exit=$2)"; else bad "$1" "(exit=$2, mong đợi $3)"; fi; }
contains()     { case "$1" in *"$2"*) ;; *) return 1 ;; esac; }
no_leak() { # tên, đầu_ra, giá_trị_bí_mật
  if contains "$2" "$3"; then bad "$1" "ĐẦU RA CHỨA GIÁ TRỊ BÍ MẬT"; else ok "$1 – đầu ra không chứa giá trị bí mật"; fi; }

newrepo() { d="$(mktemp -d "$ROOT/repo.XXXXXX")"; mkdir -p "$d/tools"; cp "$SRC" "$d/tools/check-no-secrets.sh"
  ( cd "$d" && git -c init.defaultBranch=main init -q && git config user.name t && git config user.email t@t && git config commit.gpgsign false \
    && echo clean > README.md && git add -A && git commit -q -m init ) >/dev/null 2>&1; echo "$d"; }
scan() { ( cd "$1" && shift && "$SH" tools/check-no-secrets.sh "$@" 2>&1; echo "::rc=$?" ); }   # in ra đầu ra rồi ::rc=N
rc_of()  { printf '%s\n' "$1" | sed -n 's/^::rc=//p' | tail -1; }
out_of() { printf '%s\n' "$1" | sed '/^::rc=/d'; }

# ---- secret giả, ghép lúc chạy ----
b64u() { printf '%s' "$1" | base64 | tr -d '=\n' | tr '+/' '-_'; }
HDR="$(b64u '{"alg":"HS256","typ":"JWT"}')"
SR_JWT="$HDR.$(b64u '{"role":"service_role","iss":"fake"}').$(b64u 'fake-signature-12345')"
ANON_JWT="$HDR.$(b64u '{"role":"anon","iss":"fake"}').$(b64u 'fake-signature-12345')"
V_SB="sb_secret_""Zq81fakeKeyAB"
V_SBP="sbp_""0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c"
V_ANT="sk-ant-""api03-FakeFakeFakeFakeFake12"
V_GHP="ghp_""FakeFakeFakeFakeFakeFakeFakeFake12"
V_GHPAT="github_pat_""FakeFakeFakeFakeFakeFakeFake12"
V_AWS="AKIA""FAKEFAKEFAKEFAKE"
V_PEM="-----BEGIN ""RSA PRIVATE KEY-----"
V_ASSIGN_SR="Zq81FakeServiceKeyValue9999"
V_ASSIGN_DB="Xk9FakeDbPassword2727"
V_URI_PW="Xk9FakeUriPw27"
V_URI="postgresql:""//postgres:${V_URI_PW}@db.example.invalid:5432/postgres"   # ghép lúc chạy: không có chuỗi URI hoàn chỉnh trong tệp này
cases() { # nhãn|dòng_nội_dung|giá_trị_cần_không_được_lộ
cat <<EOC
sb_secret|const a='$V_SB';|$V_SB
sbp token|const a='$V_SBP';|$V_SBP
anthropic key|const a='$V_ANT';|$V_ANT
github ghp|const a='$V_GHP';|$V_GHP
github fine-grained|const a='$V_GHPAT';|$V_GHPAT
aws access key|const a='$V_AWS';|$V_AWS
private key|$V_PEM|$V_PEM
SUPABASE_SERVICE_ROLE_KEY gán giá trị|SUPABASE_SERVICE_ROLE_KEY=$V_ASSIGN_SR|$V_ASSIGN_SR
DB_PASSWORD gán giá trị|DB_PASSWORD=$V_ASSIGN_DB|$V_ASSIGN_DB
database_password kiểu json|"database_password": "$V_ASSIGN_DB"|$V_ASSIGN_DB
URI postgres có mật khẩu|const u='$V_URI';|$V_URI_PW
JWT service_role|const k='$SR_JWT';|$SR_JWT
EOC
}

echo "== A. Secret đang nằm trong cây làm việc (chưa commit) => FAIL (1), không lộ giá trị =="
cases | while IFS='|' read -r label line value; do
  r="$(newrepo)"; printf '%s\n' "$line" > "$r/leak.txt"
  res="$(scan "$r")"; rc="$(rc_of "$res")"; out="$(out_of "$res")"
  # (vòng lặp chạy trong subshell nên ghi kết quả ra tệp)
  { [ "$rc" = 1 ] && contains "$out" "leak.txt" && ! contains "$out" "$value"; } && echo "PASS|A $label" || echo "FAIL|A $label (rc=$rc)"
done > "$ROOT/A.res"
while IFS='|' read -r st nm; do [ "$st" = PASS ] && ok "$nm: cây làm việc FAIL, nêu đúng tệp, không lộ giá trị" || bad "$nm" ""; done < "$ROOT/A.res"

echo "== B. Secret ở commit CŨ rồi đã xoá khỏi cây làm việc: quét cây = PASS, --history = FAIL, nêu commit + đường dẫn =="
cases | while IFS='|' read -r label line value; do
  r="$(newrepo)"; ( cd "$r" && printf '%s\n' "$line" > leak.txt && git add leak.txt && git commit -q -m "add" && git rm -q leak.txt && git commit -q -m "remove" ) >/dev/null 2>&1
  bad_commit="$("$REAL_GIT" -C "$r" log --format=%H --diff-filter=A -- leak.txt | head -1)"
  t="$(scan "$r")"; h="$(scan "$r" --history)"
  trc="$(rc_of "$t")"; hrc="$(rc_of "$h")"; hout="$(out_of "$h")"
  r1=0; [ "$trc" = 0 ] || r1=1
  [ "$hrc" = 1 ] || r1=1
  contains "$hout" "$bad_commit" || r1=1
  contains "$hout" "leak.txt" || r1=1
  contains "$hout" "$value" && r1=1
  contains "$hout" "RESULT: FAIL" || r1=1
  [ "$r1" = 0 ] && echo "PASS|B $label" || echo "FAIL|B $label (tree=$trc history=$hrc)"
done > "$ROOT/B.res"
while IFS='|' read -r st nm; do [ "$st" = PASS ] && ok "$nm: cây sạch PASS; history FAIL kèm commit hash + file, không lộ giá trị" || bad "$nm" ""; done < "$ROOT/B.res"

echo "== C. Secret chỉ nằm ở nhánh/tag khác (không thuộc HEAD) vẫn bị --history bắt =="
r="$(newrepo)"; ( cd "$r" && git checkout -q -b side && printf 'const a=%s;\n' "'$V_ANT'" > side.js && git add side.js && git commit -q -m side && git checkout -q main && git tag -a vtag -m t side ) >/dev/null 2>&1
h="$(scan "$r" --history)"; expect "nhánh khác" "$(rc_of "$h")" 1; no_leak "nhánh khác" "$(out_of "$h")" "$V_ANT"

echo "== D. JWT anon chỉ cảnh báo, không FAIL; file .env.example được bỏ qua; .env bị .gitignore không bị quét; .env được theo dõi => FAIL =="
r="$(newrepo)"; printf "const k='%s';\n" "$ANON_JWT" > "$r/anon.js"; res="$(scan "$r" --history)"; expect "anon JWT" "$(rc_of "$res")" 0; contains "$(out_of "$res")" "WARN" && ok "anon JWT có dòng WARN" || bad "anon JWT có dòng WARN" ""
r="$(newrepo)"; printf 'SUPABASE_SERVICE_ROLE_KEY=%s\n' "$V_ASSIGN_SR" > "$r/.env.example"; res="$(scan "$r" --history)"; expect ".env.example bị bỏ qua" "$(rc_of "$res")" 0
r="$(newrepo)"; ( cd "$r" && echo ".env" > .gitignore && git add .gitignore && git commit -q -m ign ) >/dev/null 2>&1; printf 'SUPABASE_SERVICE_ROLE_KEY=%s\n' "$V_ASSIGN_SR" > "$r/.env"; res="$(scan "$r" --history)"; expect ".env bị gitignore (không vào repo)" "$(rc_of "$res")" 0
r="$(newrepo)"; ( cd "$r" && printf 'A=1\n' > .env && git add -f .env && git commit -q -m env ) >/dev/null 2>&1; res="$(scan "$r")"; expect ".env được theo dõi" "$(rc_of "$res")" 1
r="$(newrepo)"; ( cd "$r" && printf 'A=1\n' > .env && git add -f .env && git commit -q -m env && git rm -q --cached .env && git commit -q -m unenv ) >/dev/null 2>&1; res="$(scan "$r")"; expect ".env đã gỡ khỏi cây: quét cây PASS" "$(rc_of "$res")" 0; res="$(scan "$r" --history)"; expect ".env từng được commit: --history FAIL" "$(rc_of "$res")" 1

echo "== E. Repo sạch / chưa có commit / tham số sai =="
r="$(newrepo)"; res="$(scan "$r" --history)"; expect "repo sạch --history" "$(rc_of "$res")" 0; contains "$(out_of "$res")" "RESULT: PASS" && ok "in rõ RESULT: PASS" || bad "in rõ RESULT: PASS" ""
r="$(mktemp -d "$ROOT/repo.XXXXXX")"; mkdir -p "$r/tools"; cp "$SRC" "$r/tools/"; ( cd "$r" && git -c init.defaultBranch=main init -q ) >/dev/null 2>&1; res="$(scan "$r" --history)"; expect "repo chưa có commit" "$(rc_of "$res")" 0
res="$(scan "$(newrepo)" --bogus)"; expect "tham số sai" "$(rc_of "$res")" 2

echo "== F. FAIL-CLOSED: lỗi công cụ KHÔNG BAO GIỜ được báo PASS (mã 2) =="
mkshim() { # tên, thân_script_kiểm_tra  -> tạo thư mục shim chứa 'git' (hoặc 'base64') giả
  s="$ROOT/shim_$1"; mkdir -p "$s"; printf '#!/bin/sh\n%s\nexec "%s" "$@"\n' "$2" "$REAL_GIT" > "$s/git"; chmod +x "$s/git"; echo "$s"; }
leakrepo() { r="$(newrepo)"; ( cd "$r" && printf 'const a=%s;\n' "'$V_ANT'" > leak.txt && git add leak.txt && git commit -q -m add && git rm -q leak.txt && git commit -q -m rm ) >/dev/null 2>&1; echo "$r"; }
runshim() { ( cd "$1" && PATH="$2:$PATH" "$SH" tools/check-no-secrets.sh $3 2>&1; echo "::rc=$?" ); }
r="$(leakrepo)"
s="$(mkshim revlist 'case "$1" in rev-list) echo "fatal: simulated rev-list failure" >&2; exit 128;; esac')"
res="$(runshim "$r" "$s" --history)"; expect "git rev-list lỗi" "$(rc_of "$res")" 2; contains "$(out_of "$res")" "RESULT: PASS" && bad "rev-list lỗi không được in PASS" "" || ok "rev-list lỗi: không in PASS"
s="$(mkshim revlistempty 'if [ "$1" = rev-list ] && [ "$2" = --all ] && [ -z "${3:-}" ]; then exit 0; fi')"
res="$(runshim "$r" "$s" --history)"; expect "git rev-list trả rỗng im lặng (repo có commit)" "$(rc_of "$res")" 2
s="$(mkshim count 'if [ "$1" = rev-list ] && [ "$3" = --count ]; then echo "garbage"; exit 0; fi')"
res="$(runshim "$r" "$s" --history)"; expect "git rev-list --count trả rác" "$(rc_of "$res")" 2
s="$(mkshim grepall 'case "$1" in grep) echo "fatal: simulated git grep failure" >&2; exit 128;; esac')"
res="$(runshim "$r" "$s" --history)"; expect "git grep lỗi (history)" "$(rc_of "$res")" 2
res="$(runshim "$r" "$s" "")"; expect "git grep lỗi (chỉ quét cây)" "$(rc_of "$res")" 2
s="$(mkshim grephist 'case "$1" in grep) if printf "%s " "$@" | grep -Eq "[0-9a-f]{40}"; then echo "fatal: simulated failure on commit scan" >&2; exit 128; fi;; esac')"
res="$(runshim "$r" "$s" --history)"; expect "git grep lỗi đúng lúc quét commit" "$(rc_of "$res")" 2
res="$(runshim "$r" "$s" "")"; expect "cùng shim nhưng không --history => quét cây vẫn PASS" "$(rc_of "$res")" 0
s="$(mkshim gitlog 'case "$1" in log) echo "fatal: simulated log failure" >&2; exit 128;; esac')"
res="$(runshim "$r" "$s" --history)"; expect "git log lỗi" "$(rc_of "$res")" 2
s="$(mkshim lsfiles 'case "$1" in ls-files) echo "fatal: simulated" >&2; exit 128;; esac')"
res="$(runshim "$r" "$s" "")"; expect "git ls-files lỗi" "$(rc_of "$res")" 2
sb="$ROOT/shim_b64"; mkdir -p "$sb"; printf '#!/bin/sh\nexit 1\n' > "$sb/base64"; chmod +x "$sb/base64"
res="$(runshim "$r" "$sb" "")"; expect "base64 hỏng" "$(rc_of "$res")" 2
sn="$ROOT/plain"; mkdir -p "$sn/tools"; cp "$SRC" "$sn/tools/"; res="$(scan "$sn" --history)"; expect "không phải git repo" "$(rc_of "$res")" 2
res="$(scan "$sn")"; expect "không phải git repo (chỉ quét cây)" "$(rc_of "$res")" 2

echo "== G. Scanner chỉ đọc: không đổi repo được quét =="
r="$(leakrepo)"; before="$( { "$REAL_GIT" -C "$r" for-each-ref; "$REAL_GIT" -C "$r" status --porcelain; } | sha256sum)"; scan "$r" --history >/dev/null
after="$( { "$REAL_GIT" -C "$r" for-each-ref; "$REAL_GIT" -C "$r" status --porcelain; } | sha256sum)"; [ "$before" = "$after" ] && ok "refs + status không đổi sau khi quét" || bad "scanner làm đổi repo" ""

echo "== H. Repo chính không bị thay đổi bởi bộ test =="
[ "$(main_state)" = "$MAIN_BEFORE" ] && ok "repo chính (refs/status/HEAD) không đổi" || bad "repo chính bị đổi" ""

echo; echo "TỔNG KẾT: $P PASS, $F FAIL   (shell chạy scanner: $SH)"
[ "$F" = 0 ] && { echo "RESULT: ALL PASS"; exit 0; } || { echo "RESULT: CÓ TEST FAIL"; exit 1; }
