#!/bin/sh
# Kiểm thử tools/backup-and-tag.sh trong repo git TẠM cô lập (secret giả ghép lúc chạy). Không đụng repo chính.
#   sh tools/tests/test-backup-and-tag.sh        |   SCANNER_SH=bash bash tools/tests/test-backup-and-tag.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; TOOLS="$HERE/.."; MAIN="$(cd "$HERE/../.." && pwd)"; SH="${SCANNER_SH:-sh}"
REAL_GIT="$(command -v git)" || { echo "thiếu git"; exit 2; }
ROOT="$(mktemp -d)" || exit 2; trap 'rm -rf "$ROOT"' EXIT
export HOME="$ROOT/home"; mkdir -p "$HOME"; export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0
main_state() { { "$REAL_GIT" -C "$MAIN" for-each-ref 2>/dev/null; "$REAL_GIT" -C "$MAIN" status --porcelain 2>/dev/null; } | sha256sum | cut -d' ' -f1; }
MB="$(main_state)"
P=0; F=0
ok(){ P=$((P+1)); echo "  PASS  $1"; }; bad(){ F=$((F+1)); echo "  FAIL  $1   $2"; }
expect() { [ "$2" = "$3" ] && ok "$1 (exit=$2)" || bad "$1" "(exit=$2, mong đợi $3)"; }
has() { case "$1" in *"$2"*) return 0;; *) return 1;; esac; }
V_ANT="sk-ant-""api03-FakeFakeFakeFakeFake12"

mkcase() { # tạo thư mục case chứa repo tên GEAR-RUNWAY + 2 script thật; in ra đường dẫn repo
  c="$(mktemp -d "$ROOT/case.XXXXXX")"; r="$c/GEAR-RUNWAY"; mkdir -p "$r/tools"
  cp "${BACKUP_UNDER_TEST:-$TOOLS/backup-and-tag.sh}" "$r/tools/backup-and-tag.sh"; cp "$TOOLS/check-no-secrets.sh" "$r/tools/"
  ( cd "$r" && git -c init.defaultBranch=main init -q && git config user.name t && git config user.email t@t && git config commit.gpgsign false \
    && echo clean > README.md && git add -A && git commit -q -m init ) >/dev/null 2>&1; echo "$r"; }
run() { ( cd "$1" && shift && "$SH" tools/backup-and-tag.sh "$@" 2>&1; echo "::rc=$?" ); }
rc_of(){ printf '%s\n' "$1" | sed -n 's/^::rc=//p' | tail -1; }
backups_of() { ls "$(dirname "$1")/GEAR-RUNWAY-backups" 2>/dev/null | wc -l | tr -d ' '; }
tags_of() { "$REAL_GIT" -C "$1" tag -l | wc -l | tr -d ' '; }
leak_history() { ( cd "$1" && printf 'const a=%s;\n' "'$V_ANT'" > leak.txt && git add leak.txt && git commit -q -m add && git rm -q leak.txt && git commit -q -m rm ) >/dev/null 2>&1; }

echo "== 1. Repo sạch: tạo tag + tar.gz + bundle + sha256, có cảnh báo về bundle, tar không chứa .env =="
r="$(mkcase)"; printf 'K=1\n' > "$r/.env"; mkdir -p "$r/supabase/.temp"; echo x > "$r/supabase/.temp/project-ref"
res="$(run "$r" tag-ok)"; expect "repo sạch" "$(rc_of "$res")" 0
[ "$(tags_of "$r")" = 1 ] && ok "đã tạo đúng 1 tag" || bad "tag" ""
[ "$(backups_of "$r")" = 3 ] && ok "có 3 tệp backup (tar.gz, bundle, sha256)" || bad "số tệp backup" "$(backups_of "$r")"
has "$res" "TOÀN BỘ LỊCH SỬ git" && has "$res" "KHÔNG làm cho bundle" && ok "in cảnh báo: bundle chứa toàn bộ lịch sử, không phải bản sạch secrets" || bad "cảnh báo bundle" ""
has "$res" "không rewrite" || has "$res" "không rewrite hay xoá" && ok "nêu rõ không rewrite lịch sử" || bad "nêu không rewrite" ""
T="$(ls "$(dirname "$r")"/GEAR-RUNWAY-backups/*.tar.gz)"; [ "$(tar -tzf "$T" | grep -cE '/\.env$|supabase/\.temp')" = 0 ] && ok "tar không chứa .env / supabase/.temp" || bad "tar chứa .env" ""
( cd "$(dirname "$T")" && sha256sum -c ./*.sha256 >/dev/null 2>&1 ) && ok "sha256 khớp" || bad "sha256" ""
"$REAL_GIT" -C "$r" bundle verify "$(ls "$(dirname "$r")"/GEAR-RUNWAY-backups/*.bundle)" >/dev/null 2>&1 && ok "git bundle hợp lệ" || bad "bundle verify" ""

echo "== 2. Bí mật trong LỊCH SỬ (đã xoá khỏi cây) => DỪNG trước khi tạo tag/backup/bundle =="
r="$(mkcase)"; leak_history "$r"; res="$(run "$r")"
expect "history có secret" "$(rc_of "$res")" 1; [ "$(tags_of "$r")" = 0 ] && ok "không tạo tag" || bad "đã tạo tag" ""; [ "$(backups_of "$r")" = 0 ] && ok "không tạo backup/bundle" || bad "đã tạo backup" "$(backups_of "$r")"
has "$res" "FAIL" && ok "báo FAIL rõ ràng" || bad "báo FAIL" ""; has "$res" "$V_ANT" && bad "LỘ GIÁ TRỊ BÍ MẬT" "" || ok "không in giá trị bí mật"

echo "== 3. Bí mật trong cây làm việc => DỪNG =="
r="$(mkcase)"; printf 'const a=%s;\n' "'$V_ANT'" > "$r/leak.txt"; res="$(run "$r")"
expect "cây làm việc có secret" "$(rc_of "$res")" 1; [ "$(tags_of "$r")" = 0 ] && [ "$(backups_of "$r")" = 0 ] && ok "không tạo tag/backup" || bad "đã tạo tag/backup" ""

echo "== 4. Scanner lỗi/không hoàn tất => DỪNG (fail-closed), không coi là sạch =="
r="$(mkcase)"; s="$ROOT/shim_revlist"; mkdir -p "$s"; printf '#!/bin/sh\ncase "$1" in rev-list) echo "fatal: simulated" >&2; exit 128;; esac\nexec "%s" "$@"\n' "$REAL_GIT" > "$s/git"; chmod +x "$s/git"
res="$( cd "$r" && PATH="$s:$PATH" "$SH" tools/backup-and-tag.sh 2>&1; echo "::rc=$?" )"
expect "git rev-list lỗi trong scanner" "$(rc_of "$res")" 1; has "$res" "LỖI SCANNER" && ok "nêu rõ lỗi scanner" || bad "nêu lỗi scanner" ""
[ "$(tags_of "$r")" = 0 ] && [ "$(backups_of "$r")" = 0 ] && ok "không tạo tag/backup" || bad "đã tạo tag/backup" ""
r="$(mkcase)"; rm -f "$r/tools/check-no-secrets.sh"; res="$(run "$r")"; expect "thiếu scanner" "$(rc_of "$res")" 1; [ "$(tags_of "$r")" = 0 ] && [ "$(backups_of "$r")" = 0 ] && ok "không tạo tag/backup khi thiếu scanner" || bad "đã tạo khi thiếu scanner" ""

echo "== 5. Tag đã tồn tại => dừng, không tạo backup thừa; không rewrite lịch sử =="
r="$(mkcase)"; run "$r" t1 >/dev/null; n1="$(backups_of "$r")"; head1="$("$REAL_GIT" -C "$r" rev-parse HEAD)"; res="$(run "$r" t1)"
expect "tag trùng" "$(rc_of "$res")" 1; [ "$(backups_of "$r")" = "$n1" ] && ok "không tạo thêm backup" || bad "tạo backup thừa" ""
[ "$("$REAL_GIT" -C "$r" rev-parse HEAD)" = "$head1" ] && ok "HEAD không đổi (không rewrite lịch sử)" || bad "HEAD đổi" ""

echo "== 6. Repo chính không bị thay đổi =="
[ "$(main_state)" = "$MB" ] && ok "repo chính không đổi" || bad "repo chính bị đổi" ""
echo; echo "TỔNG KẾT: $P PASS, $F FAIL"; [ "$F" = 0 ] && { echo "RESULT: ALL PASS"; exit 0; } || { echo "RESULT: CÓ TEST FAIL"; exit 1; }
