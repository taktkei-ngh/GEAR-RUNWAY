#!/bin/sh
# Kiểm tra cơ chế giữ LF của .gitattributes (F-04) bằng MÔ PHỎNG Windows (core.autocrlf=true) trong repo git tạm.
#   sh tools/tests/test-line-endings.sh   |   bash tools/tests/test-line-endings.sh
# KHÔNG thay thế việc chạy thật trên Git Bash/Windows: phần đó in rõ "NOT RUN".
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; MAIN="$(cd "$HERE/../.." && pwd)"
REAL_GIT="$(command -v git)" || { echo "thiếu git"; exit 2; }
ROOT="$(mktemp -d)" || exit 2; trap 'rm -rf "$ROOT"' EXIT
export HOME="$ROOT/home"; mkdir -p "$HOME"; export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0
P=0; F=0
ok(){ P=$((P+1)); echo "  PASS  $1"; }; bad(){ F=$((F+1)); echo "  FAIL  $1   $2"; }
cr() { tr -cd '\r' < "$1" | wc -c | tr -d ' '; }
FILES="tools/check-no-secrets.sh tools/backup-and-tag.sh supabase/migrations/20261209000000_baseline_reviews.sql supabase/tests/migrations.sha256 supabase/tests/run-local-tests.sh"

echo "== 1. .gitattributes của repo chính =="
[ -f "$MAIN/.gitattributes" ] || { bad ".gitattributes tồn tại" ""; }
for pat in '\*\.sh' '\*\.sql' '\*\.sha256'; do
  grep -Eq "^${pat}[[:space:]]+text[[:space:]]+eol=lf[[:space:]]*$" "$MAIN/.gitattributes" && ok "có quy tắc LF cho ${pat}" || bad "thiếu quy tắc LF cho ${pat}" ""
done
grep -Eq '^\*[[:space:]]+text=auto|^\*\.(html|js|css|png|jpg)' "$MAIN/.gitattributes" && bad ".gitattributes không được đụng HTML/JS/CSS/ảnh" "" || ok ".gitattributes không đụng HTML/JS/CSS/ảnh"

echo "== 2. Không tệp .sh/.sql/.sha256 nào của repo chính chứa CR =="
n=0; list="$("$REAL_GIT" -C "$MAIN" ls-files --cached --others --exclude-standard -- '*.sh' '*.sql' '*.sha256' 2>/dev/null)"
[ -n "$list" ] || list="$(cd "$MAIN" && find . -name '*.sh' -o -name '*.sql' -o -name '*.sha256' | grep -v node_modules)"
bad_files=""; for f in $list; do [ "$(cr "$MAIN/$f")" = 0 ] || bad_files="$bad_files $f"; n=$((n+1)); done
[ -z "$bad_files" ] && ok "$n tệp không có CR" || bad "tệp có CR" "$bad_files"

echo "== 3. git check-attr (repo tạm có đúng .gitattributes) =="
t="$(mktemp -d "$ROOT/attr.XXXXXX")"; ( cd "$t" && "$REAL_GIT" init -q && cp "$MAIN/.gitattributes" . && : > a.sh && : > b.sql && : > c.sha256 && : > d.html )
out="$("$REAL_GIT" -C "$t" check-attr eol -- a.sh b.sql c.sha256 d.html)"
for f in a.sh b.sql c.sha256; do case "$out" in *"$f: eol: lf"*) ok "$f => eol=lf" ;; *) bad "$f => eol=lf" "$out" ;; esac; done
case "$out" in *"d.html: eol: unspecified"*) ok "d.html không bị ép (unspecified)" ;; *) bad "d.html phải unspecified" "$out" ;; esac

simulate() { # $1 = có|không có .gitattributes ; in ra đường dẫn repo đã checkout
  d="$(mktemp -d "$ROOT/win.XXXXXX")"
  ( cd "$d" && "$REAL_GIT" init -q && "$REAL_GIT" config user.name t && "$REAL_GIT" config user.email t@t && "$REAL_GIT" config core.autocrlf true && "$REAL_GIT" config commit.gpgsign false
    for f in $FILES; do mkdir -p "$(dirname "$f")"; sed 's/$/\r/' "$MAIN/$f" > "$f"; done           # editor Windows lưu CRLF
    [ "$1" = co ] && cp "$MAIN/.gitattributes" .
    "$REAL_GIT" add -A >/dev/null 2>&1 && "$REAL_GIT" commit -q -m c >/dev/null 2>&1
    for f in $FILES; do rm -f "$f"; done; "$REAL_GIT" checkout -q -- . >/dev/null 2>&1 ) >/dev/null 2>&1; echo "$d"; }

echo "== 4. Mô phỏng Windows (core.autocrlf=true): có .gitattributes => checkout vẫn LF =="
w="$(simulate co)"
for f in $FILES; do
  [ "$(cr "$w/$f")" = 0 ] && ok "checkout $f: không CR" || bad "checkout $f còn CR" ""
  [ "$("$REAL_GIT" -C "$w" show "HEAD:$f" | tr -cd '\r' | wc -c | tr -d ' ')" = 0 ] && ok "blob $f: LF" || bad "blob $f có CR" ""
done
( cd "$w/supabase" && sha256sum -c tests/migrations.sha256 >/dev/null 2>&1 ) && ok "checksum baseline migration KHỚP sau mô phỏng Windows (không đổi)" || bad "checksum baseline sai sau mô phỏng" ""
[ "$(sha256sum "$w/supabase/migrations/20261209000000_baseline_reviews.sql" | cut -d' ' -f1)" = "$(sha256sum "$MAIN/supabase/migrations/20261209000000_baseline_reviews.sql" | cut -d' ' -f1)" ] && ok "baseline migration giống hệt bản gốc từng byte" || bad "baseline khác bản gốc" ""
( cd "$w" && sh -n tools/check-no-secrets.sh && sh -n tools/backup-and-tag.sh && sh -n supabase/tests/run-local-tests.sh ) 2>/dev/null && ok "sh -n các script sau checkout mô phỏng Windows" || bad "sh -n lỗi sau mô phỏng" ""
( cd "$w" && sh tools/check-no-secrets.sh >/dev/null 2>&1 ); rc=$?; [ "$rc" = 0 ] && ok "scanner chạy được trên bản checkout mô phỏng (exit=0)" || bad "scanner lỗi trên checkout mô phỏng" "exit=$rc"

echo "== 5. ĐỐI CHỨNG (không có .gitattributes): xác nhận nguy cơ có thật, để chắc bài test có hiệu lực =="
c="$(simulate no)"
[ "$(cr "$c/tools/check-no-secrets.sh")" -gt 0 ] && ok "đối chứng: không có .gitattributes thì script bị CRLF sau checkout" || bad "đối chứng không tái hiện được CRLF" ""
( cd "$c/supabase" && sha256sum -c tests/migrations.sha256 >/dev/null 2>&1 ) && bad "đối chứng: checksum lẽ ra phải SAI khi migration bị CRLF" "" || ok "đối chứng: checksum SAI khi migration bị CRLF (đúng như dự đoán)"
( cd "$c" && sh tools/check-no-secrets.sh >/dev/null 2>&1 ); echo "  INFO  đối chứng: scanner bản CRLF chạy ra exit=$? (thông tin, không dùng để kết luận)"

echo "== 6. Chuẩn hoá lại tệp đã lỡ commit CRLF bằng 'git add --renormalize' =="
r="$(mktemp -d "$ROOT/ren.XXXXXX")"
( cd "$r" && "$REAL_GIT" init -q && "$REAL_GIT" config user.name t && "$REAL_GIT" config user.email t@t && "$REAL_GIT" config commit.gpgsign false
  mkdir -p tools && sed 's/$/\r/' "$MAIN/tools/check-no-secrets.sh" > tools/check-no-secrets.sh && "$REAL_GIT" add -A && "$REAL_GIT" commit -q -m crlf
  cp "$MAIN/.gitattributes" . && "$REAL_GIT" add --renormalize . && "$REAL_GIT" commit -q -m renorm ) >/dev/null 2>&1
[ "$("$REAL_GIT" -C "$r" show HEAD:tools/check-no-secrets.sh | tr -cd '\r' | wc -c | tr -d ' ')" = 0 ] && ok "sau --renormalize blob là LF" || bad "--renormalize không chuẩn hoá" ""

echo "== 7. Git Bash / Windows thật =="
echo "  NOT RUN  chạy thật trên Git Bash/Windows – môi trường này không có Windows. Bạn cần tự chạy: sh tools/tests/test-line-endings.sh và sh tools/tests/verify-phase02-package.sh trong Git Bash."

echo; echo "TỔNG KẾT: $P PASS, $F FAIL, 1 NOT RUN (Windows thật)"; [ "$F" = 0 ] && { echo "RESULT: ALL PASS (trừ phần NOT RUN)"; exit 0; } || { echo "RESULT: CÓ TEST FAIL"; exit 1; }
