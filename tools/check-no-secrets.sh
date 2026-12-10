#!/bin/sh
# Quét nhanh để chắc chắn không có bí mật trong repo (repo được publish công khai qua GitHub Pages).
# Thoát mã 1 nếu thấy: khoá sb_secret_…, giá trị gán cho SERVICE_ROLE_KEY / DB password, chuỗi kết nối DB có mật khẩu,
# JWT có payload role=service_role, hoặc file .env thật được Git theo dõi.
# Chỉ nhắc tên role "service_role" trong SQL/comment thì KHÔNG bị coi là bí mật. JWT khác (vd anon key) chỉ cảnh báo.
cd "$(dirname "$0")/.."
EXC="--exclude-dir=.git --exclude-dir=_assets --exclude-dir=node_modules --exclude=check-no-secrets.sh --exclude=.env.example --exclude=*.md"
FAIL=0
if grep -rInE $EXC 'sb_secret_[A-Za-z0-9_-]{8,}' . ; then echo "✖ Có khoá sb_secret_"; FAIL=1; fi
if grep -rInEi $EXC "(service_role_key|db_password|database_password)[\"']?[[:space:]]*[=:][[:space:]]*[\"']?[A-Za-z0-9._/+-]{12,}" . ; then echo "✖ Có giá trị gán cho SERVICE_ROLE_KEY / DB password"; FAIL=1; fi
if grep -rInE $EXC "postgres(ql)?://[^[:space:]\"']+:[^[:space:]\"'@]+@" . ; then echo "✖ Có chuỗi kết nối DB kèm mật khẩu"; FAIL=1; fi
if git ls-files 2>/dev/null | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$'; then echo "✖ File .env đang được Git theo dõi"; FAIL=1; fi
JWTS="$(grep -rIohE $EXC 'eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]*' . 2>/dev/null | sort -u)"
if [ -n "$JWTS" ]; then
  for t in $JWTS; do
    p="$(printf '%s' "$t" | cut -d. -f2 | tr '_-' '/+')"
    while [ $(( ${#p} % 4 )) -ne 0 ]; do p="$p="; done
    if printf '%s' "$p" | base64 -d 2>/dev/null | grep -q 'service_role'; then echo "✖ JWT service_role: $(printf '%s' "$t" | cut -c1-24)…"; FAIL=1; else echo "⚠ Có JWT (kiểm tra là anon key): $(printf '%s' "$t" | cut -c1-24)…"; fi
  done
fi
[ "$FAIL" = 0 ] && echo "✔ Không thấy bí mật (khoá service_role / mật khẩu DB / .env)"
exit $FAIL
