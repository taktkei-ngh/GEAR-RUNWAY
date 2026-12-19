#!/bin/sh
# Tạo Git tag mốc + backup TRƯỚC khi tích hợp Backend. Không sửa file nào trong repo, không rewrite/xoá commit, không push.
# Chạy từ thư mục gốc repo (Git Bash trên Windows cũng được):  sh tools/backup-and-tag.sh [ten-tag]
# Thứ tự: quét bí mật (BẮT BUỘC) -> kiểm tra -> tạo tag -> backup. Quét lỗi/FAIL/không hoàn tất => DỪNG, không tạo gì.
# Backup lỗi thì tự gỡ tag vừa tạo (không để trạng thái nửa vời).
set -eu
SELF_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SELF_DIR/.."
TAG="${1:-baseline-pre-backend-20261209}"

git rev-parse --git-dir >/dev/null 2>&1 || { echo "Không phải Git repo"; exit 1; }

# ---- 0) Quét bí mật cả cây làm việc LẪN toàn bộ lịch sử git (fail-closed) ----
SCAN="$SELF_DIR/check-no-secrets.sh"
[ -f "$SCAN" ] || { echo "✖ Không thấy $SCAN – DỪNG (không backup khi chưa quét được bí mật)."; exit 1; }
echo "… Quét bí mật (cây làm việc + toàn bộ lịch sử git) trước khi backup"
set +e; sh "$SCAN" --history; SCAN_RC=$?; set -e
case "$SCAN_RC" in
  0) ;;
  1) echo "✖ Quét bí mật: FAIL. DỪNG – chưa tạo tag, chưa tạo backup/bundle. Xử lý bí mật (thu hồi/xoay khoá, bàn cách làm sạch lịch sử) rồi chạy lại. Script KHÔNG tự rewrite lịch sử."; exit 1 ;;
  *) echo "✖ Quét bí mật: LỖI SCANNER (mã $SCAN_RC) – quét không hoàn tất. DỪNG, không backup. KHÔNG được coi là sạch."; exit 1 ;;
esac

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
    && tar -czf "$BASE.tar.gz" --exclude="$NAME/.env" --exclude="$NAME/.env.*" --exclude="$NAME/supabase/.env*" --exclude="$NAME/supabase/.temp" -C .. "$NAME" \
    && git bundle create "$BASE.bundle" --all >/dev/null 2>&1 \
    && ( cd "$OUT" && sha256sum "$(basename "$BASE").tar.gz" > "$(basename "$BASE").tar.gz.sha256" ) ); then
  echo "Backup lỗi – gỡ tag '$TAG' vừa tạo."; git tag -d "$TAG" >/dev/null; rm -f "$BASE".*; exit 1
fi

echo "Backup : $BASE.tar.gz   (đã loại .env* và supabase/.temp)"
echo "Bundle : $BASE.bundle"
echo "SHA256 : $(cut -d' ' -f1 "$BASE.tar.gz.sha256")"
echo "Tag    : $TAG -> $(git rev-parse --short "$TAG^{commit}")  (local, CHƯA push)"
echo "Đẩy tag lên GitHub:  git push origin $TAG"
echo
echo "⚠️  CẢNH BÁO QUAN TRỌNG VỀ BÍ MẬT TRONG BACKUP:"
echo "    • File .bundle và thư mục .git bên trong .tar.gz chứa TOÀN BỘ LỊCH SỬ git. Việc loại .env* khỏi file nén"
echo "      KHÔNG làm cho bundle/.git 'sạch bí mật'."
echo "    • Quét lịch sử vừa PASS chỉ có nghĩa là không thấy các mẫu bí mật đã biết; không phải bảo đảm tuyệt đối."
echo "    • Hãy cất backup như tài liệu nhạy cảm: không upload công khai, không commit vào repo."
echo "    • Script này không rewrite hay xoá bất kỳ commit nào."
