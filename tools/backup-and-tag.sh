#!/bin/sh
# Tạo Git tag mốc + backup TRƯỚC khi tích hợp Backend. Không sửa file nào trong repo, không push.
# Chạy từ thư mục gốc repo (Git Bash trên Windows cũng được):  sh tools/backup-and-tag.sh [ten-tag]
# Thứ tự: kiểm tra -> tạo tag -> backup. Backup lỗi thì tự gỡ tag vừa tạo (không để trạng thái nửa vời).
set -eu
cd "$(dirname "$0")/.."
TAG="${1:-baseline-pre-backend-20261209}"

git rev-parse --git-dir >/dev/null 2>&1 || { echo "Không phải Git repo"; exit 1; }
git var GIT_COMMITTER_IDENT >/dev/null 2>&1 || { echo "Git chưa có user.name/user.email. Chạy: git config user.name \"Tên\" && git config user.email \"mail\""; exit 1; }
[ -z "$(git tag -l "$TAG")" ] || { echo "Tag '$TAG' đã tồn tại – dừng, không ghi đè."; exit 1; }

DIRTY="$(git status --porcelain)"
if [ -n "$DIRTY" ]; then
  echo "⚠️  Có thay đổi chưa commit. Tag chỉ gắn vào commit HEAD; file backup thì chứa cả các thay đổi này:"
  echo "$DIRTY"
fi

NAME="$(basename "$(pwd)")"
OUT="../GEAR-RUNWAY-backups"          # nằm NGOÀI repo để không bị đẩy lên GitHub Pages
STAMP="$(date +%H%M%S)"
BASE="$OUT/${NAME}-${TAG}-${STAMP}"

git tag -a "$TAG" -m "Moc truoc khi tich hop Backend (Supabase). Commit $(git rev-parse --short HEAD)"
if ! ( mkdir -p "$OUT" \
    && tar -czf "$BASE.tar.gz" -C .. "$NAME" \
    && git bundle create "$BASE.bundle" --all >/dev/null 2>&1 \
    && ( cd "$OUT" && sha256sum "$(basename "$BASE").tar.gz" > "$(basename "$BASE").tar.gz.sha256" ) ); then
  echo "Backup lỗi – gỡ tag '$TAG' vừa tạo."; git tag -d "$TAG" >/dev/null; rm -f "$BASE".*; exit 1
fi

echo "Backup : $BASE.tar.gz"
echo "Bundle : $BASE.bundle"
echo "SHA256 : $(cut -d' ' -f1 "$BASE.tar.gz.sha256")"
echo "Tag    : $TAG -> $(git rev-parse --short "$TAG^{commit}")  (local, CHƯA push)"
echo "Đẩy tag lên GitHub:  git push origin $TAG"
