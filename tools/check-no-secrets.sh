#!/bin/sh
# Quét bí mật trong repo (repo được publish công khai qua GitHub Pages).
#   sh tools/check-no-secrets.sh             quét cây làm việc: tệp đang theo dõi + tệp chưa theo dõi nhưng KHÔNG bị .gitignore chặn
#   sh tools/check-no-secrets.sh --history   quét thêm TOÀN BỘ lịch sử git (mọi commit của mọi ref), CÙNG bộ mẫu với cây làm việc
#
# MÃ THOÁT:  0 = PASS  – quét HOÀN TẤT, không thấy bí mật
#            1 = FAIL  – thấy bí mật
#            2 = ERROR – quét KHÔNG hoàn tất (git/grep/base64 lỗi, không phải repo git, tham số sai…). KHÔNG BAO GIỜ được coi là PASS.
# KHÔNG in giá trị bí mật: chỉ in nhãn loại + "commit:đường-dẫn" (lịch sử) hoặc "đường-dẫn" (cây làm việc).
# Tên role "service_role" nhắc trong SQL/comment KHÔNG phải bí mật. JWT khác (vd anon key) chỉ cảnh báo WARN, không làm FAIL.
# Chỉ đọc: không sửa repo, không rewrite lịch sử, không dùng mạng.
cd "$(dirname "$0")/.." || { echo "RESULT: ERROR – không vào được thư mục repo"; exit 2; }

HISTORY=0
case "${1:-}" in
  "") ;;
  --history) HISTORY=1 ;;
  *) echo "Cách dùng: sh tools/check-no-secrets.sh [--history]" >&2; echo "RESULT: ERROR – tham số không hợp lệ"; exit 2 ;;
esac

PAT_TOKEN='sb_secret_[A-Za-z0-9_-]{8,}|sbp_[0-9a-f]{40}|sk-ant-[A-Za-z0-9_-]{20,}|(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----'
PAT_ASSIGN='(service_role_key|db_password|database_password)["'"'"']?[[:space:]]*[=:][[:space:]]*["'"'"']?[A-Za-z0-9._/+-]{12,}'
PAT_URI='postgres(ql)?://[^[:space:]"'"'"']+:[^[:space:]"'"'"'@]+@'
PAT_JWT='eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]*'
PATHSPEC=". :(exclude)_assets :(exclude)node_modules :(exclude)tools/check-no-secrets.sh :(exclude).env.example"

FAIL=0; ERR=0; WARN=0
err()  { echo "ERROR: $*" >&2; ERR=1; }

# ---- điều kiện tiên quyết: thiếu/hỏng là LỖI SCANNER, không phải PASS ----
for c in git grep sed cut tr base64 sort; do command -v "$c" >/dev/null 2>&1 || err "thiếu lệnh '$c'"; done
[ "$ERR" = 0 ] && { printf 'x' | base64 >/dev/null 2>&1 || err "'base64' không chạy được"; }
[ "$ERR" = 0 ] && { git rev-parse --git-dir >/dev/null 2>&1 || err "không phải git repo (scanner dùng git grep để tôn trọng .gitignore)"; }
[ "$ERR" = 0 ] || { echo "RESULT: ERROR – scanner không chạy được, KHÔNG được coi là PASS"; exit 2; }

# scan_list NHÃN CỜ_i MẪU [COMMIT] – chỉ liệt kê TỆP (git grep -l): không bao giờ có nội dung dòng trong đầu ra
scan_list() {
  lab="$1"; ci="$2"; pat="$3"; rev="${4:-}"
  if [ -n "$rev" ]; then out="$(git grep -I -l $ci -E -e "$pat" "$rev" -- $PATHSPEC 2>&1)"; rc=$?
  else out="$(git grep -I -l $ci -E -e "$pat" --untracked --exclude-standard -- $PATHSPEC 2>&1)"; rc=$?; fi
  case "$rc" in
    0) FAIL=1; while IFS= read -r l; do echo "FAIL [$lab] $l"; done <<EOF_L
$out
EOF_L
       ;;
    1) : ;;
    *) err "git grep lỗi (mã $rc) khi quét [$lab]${rev:+ ở commit $rev}" ;;
  esac
}

# scan_jwt [COMMIT] – cần đọc token để giải mã payload (chỉ trong biến, không in)
scan_jwt() {
  rev="${1:-}"
  if [ -n "$rev" ]; then out="$(git grep -I -o -n -E -e "$PAT_JWT" "$rev" -- $PATHSPEC 2>&1)"; rc=$?
  else out="$(git grep -I -o -n -E -e "$PAT_JWT" --untracked --exclude-standard -- $PATHSPEC 2>&1)"; rc=$?; fi
  case "$rc" in
    1) return ;;
    0) ;;
    *) err "git grep lỗi (mã $rc) khi quét [jwt]${rev:+ ở commit $rev}"; return ;;
  esac
  while IFS= read -r l; do
    [ -n "$l" ] || continue
    tok="${l##*:}"; loc="${l%:*}"                      # loc = [commit:]đường-dẫn:dòng ; tok = token (không in)
    p="$(printf '%s' "$tok" | cut -d. -f2 | tr '_-' '/+')"
    while [ $(( ${#p} % 4 )) -ne 0 ]; do p="$p="; done
    dec="$(printf '%s' "$p" | base64 -d 2>/dev/null)"
    if printf '%s' "$dec" | grep -q 'service_role'; then echo "FAIL [jwt-service_role] $loc"; FAIL=1
    else echo "WARN [jwt – kiểm tra là anon key] $loc"; WARN=$((WARN + 1)); fi
  done <<EOF_J
$out
EOF_J
}

scan_all() { rv="${1:-}"
  scan_list "secret-token"            ""   "$PAT_TOKEN"  "$rv"
  scan_list "secret-assignment"       "-i" "$PAT_ASSIGN" "$rv"
  scan_list "db-uri-có-mật-khẩu"      ""   "$PAT_URI"    "$rv"
  scan_jwt "$rv"
}

# ---- 1) cây làm việc ----
scan_all ""
files="$(git ls-files 2>&1)"; rc=$?
if [ "$rc" -ne 0 ]; then err "git ls-files lỗi (mã $rc)"
else
  envs="$(printf '%s\n' "$files" | sed -n -E '/(^|\/)\.env($|\.)/{/\.env\.example$/!p;}')"
  [ -n "$envs" ] && { while IFS= read -r l; do echo "FAIL [file-.env-được-theo-dõi] $l"; done <<EOF_E
$envs
EOF_E
  FAIL=1; }
fi
SCOPE="cây làm việc"

# ---- 2) lịch sử ----
if [ "$HISTORY" = 1 ]; then
  n="$(git rev-list --all --count 2>&1)"; rc=$?
  case "$n" in ''|*[!0-9]*) rc=1 ;; esac
  if [ "$rc" -ne 0 ]; then err "git rev-list --count lỗi: không lấy được số commit"
  elif [ "$n" -eq 0 ]; then echo "INFO: repo chưa có commit nào – không có lịch sử để quét"; SCOPE="cây làm việc + lịch sử (0 commit)"
  else
    revs="$(git rev-list --all 2>&1)"; rc=$?
    if [ "$rc" -ne 0 ] || [ -z "$revs" ]; then err "git rev-list --all lỗi (mã $rc) hoặc trả về rỗng dù repo có $n commit"
    else
      scanned=0; ERR_BEFORE=$ERR
      for c in $revs; do
        E0=$ERR; scan_all "$c"
        [ "$ERR" = "$E0" ] && scanned=$((scanned + 1))
      done
      [ "$scanned" -eq "$n" ] || err "chỉ quét hoàn tất $scanned/$n commit"
      added="$(git log --all --diff-filter=A --name-only --format= 2>&1)"; rc=$?
      if [ "$rc" -ne 0 ]; then err "git log lỗi (mã $rc) khi tìm .env từng được commit"
      else
        he="$(printf '%s\n' "$added" | sed -n -E '/(^|\/)\.env($|\.)/{/\.env\.example$/!p;}' | sort -u)"
        [ -n "$he" ] && { while IFS= read -r l; do echo "FAIL [file-.env-từng-được-commit] $l"; done <<EOF_H
$he
EOF_H
        FAIL=1; }
      fi
      SCOPE="cây làm việc + lịch sử ($scanned/$n commit)"
    fi
  fi
fi

# ---- kết quả ----
[ "$WARN" -gt 0 ] && echo "INFO: $WARN cảnh báo JWT không phải service_role (thường là anon key – công khai theo thiết kế)"
if [ "$ERR" = 1 ]; then
  [ "$FAIL" = 1 ] && echo "(ngoài ra đã thấy bí mật ở các dòng FAIL phía trên)"
  echo "RESULT: ERROR – quét KHÔNG hoàn tất, KHÔNG được coi là PASS"; exit 2
fi
if [ "$FAIL" = 1 ]; then echo "RESULT: FAIL – thấy bí mật (xem các dòng FAIL; giá trị không được in)"; exit 1; fi
echo "RESULT: PASS – quét hoàn tất ($SCOPE), không thấy bí mật"; exit 0
