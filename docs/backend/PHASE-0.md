# Giai đoạn 0 – Backup, baseline, môi trường development

> **Cập nhật Phase 0.1:** `supabase/schema.sql` nay là bản tổng hợp trạng thái hiện tại (sau migration RBAC), không còn là bản sao của baseline; baseline vẫn nguyên ở `migrations/20261209000000_baseline_reviews.sql`. Mục 3–4 dưới đây mô tả đúng thời điểm Giai đoạn 0. Xem `docs/backend/PHASE-0.1.md`.

Ngày: 2026-12-09 · Phạm vi: **không chạm Frontend** (không sửa file nào có sẵn, không chạy `build.py`), **không kết nối Supabase nào**, không chạy SQL lên production.

## 1. Bản backup gốc
File ZIP bạn gửi chính là bản backup nguyên vẹn *trước* mọi thay đổi của Giai đoạn 0 (mình chỉ đọc, không sửa).
`GEAR-RUNWAY-cleanup.zip` · 25.379.963 byte · SHA-256 `c0c6dc131a1b0239d0d93dfd0a553b3a9474d1795d410705533d02ec71acc5e4`
→ Hãy **giữ riêng** file này ở nơi an toàn (ổ khác / cloud) và đối chiếu SHA-256 khi cần.

## 2. Git tag + backup thứ hai (chạy trên máy bạn)
Repo hiện ở commit `c5b4a19` (nhánh `main`). Hai thay đổi chưa commit (`.gitignore`, `chay-website.bat`) **chỉ khác kiểu xuống dòng CRLF/LF**, không khác nội dung, nên gắn tag vào `c5b4a19` là đúng trạng thái.

```sh
git config user.name  "Tên bạn"      # nếu máy chưa cấu hình
git config user.email "mail@bạn"
sh tools/backup-and-tag.sh           # Git Bash trên Windows cũng chạy được
git push origin baseline-pre-backend-20261209     # tuỳ chọn: đẩy tag lên GitHub
```
Script: kiểm tra danh tính Git → tạo tag chú thích `baseline-pre-backend-20261209` → tạo `../GEAR-RUNWAY-backups/*.tar.gz` (cả `.git` và thay đổi chưa commit) + `.bundle` (toàn bộ lịch sử) + `.sha256`. Không ghi đè tag cũ, không push, backup nằm **ngoài repo** (để không bị publish lên GitHub Pages).

Khôi phục khi cần: `git checkout baseline-pre-backend-20261209` (xem code) hoặc giải nén `.tar.gz`.

## 3. File mới (đều là file THÊM, không file nào có sẵn bị sửa)
| File | Mục đích |
|---|---|
| `supabase/migrations/20261209000000_baseline_reviews.sql` | Baseline = bản sao byte-by-byte của `supabase/schema.sql` (tại thời điểm Giai đoạn 0) |
| `supabase/rollbacks/20261209000000_baseline_reviews.down.sql` | Hoàn tác baseline, có chốt chặn xác nhận |
| `supabase/tests/00_baseline_rls.test.sql` | Test RLS: khách, người dùng, chống giả mạo, rate limit, ràng buộc dữ liệu |
| `supabase/tests/_stub_supabase_auth.sql` | (đã chuyển sang `tools/local-pg/stub_supabase_auth.sql` ở Phase 0.2; tệp cũ chỉ còn là placeholder vô hại, có thể xoá) |
| `supabase/tests/run-local-tests.sh` | Chạy up×2 → test → chặn rollback → rollback → up lại → test |
| `supabase/README.md` | Quy ước migration, cách áp dụng lên DEV, cách rollback |
| `.env.example` | Mẫu biến môi trường DEV (không có giá trị thật) |
| `tools/backup-and-tag.sh` | Tag + backup (mục 2) |
| `tools/check-no-secrets.sh` | Quét `service_role`, chuỗi DB, `.env` bị track |
| `docs/backend/PHASE-0.md` | Tài liệu này |

Cài đặt: giải nén gói vào **thư mục gốc repo**. Không file nào trùng tên với file có sẵn.

## 4. Kết quả kiểm tra (Postgres 16 thuần + stub auth, trong môi trường của mình)
- Migration baseline giống `schema.sql` từng byte (`cmp`).
- Chạy migration 2 lần liên tiếp không lỗi (idempotent).
- Test RLS đạt. Để chắc test không "đạt giả", mình cố tình làm yếu DB và test đều báo FAIL: cho khách đọc `reviews`; cho người dùng sửa `profiles`; vô hiệu hoá ép `pending`; bỏ rate limit.
- Rollback bị chặn khi thiếu xác nhận; có xác nhận thì bảng/trigger/hàm xoá sạch (0/0/0); up lại + test lại vẫn đạt.
- `check-no-secrets.sh`: repo sạch (exit 0) và bắt được khi chèn thử chuỗi `sb_secret_…` (exit 1).
- `backup-and-tag.sh`: từ chối khi thiếu danh tính Git (không để lại file thừa), tạo tag + `.tar.gz` + `.bundle` + `.sha256` đúng, `sha256sum -c` OK, từ chối chạy lần 2.

## 5. Chưa kiểm tra / giới hạn
- **Chưa chạy trên Supabase thật.** `auth.users` thật có nhiều cột hơn bản stub; nếu phần dựng dữ liệu của test lỗi trên project DEV thì chỉ cần chỉnh lệnh `insert into auth.users`.
- `supabase init/link/db push` chưa chạy thử (cần project DEV của bạn).
- Script `.sh` chưa thử trên Windows Git Bash.
- Test Admin: đã có từ Phase 0.1 (`01_review_rbac.test.sql`).
- Frontend chưa được nối với Supabase (`window.GEAR.reviews` vẫn rỗng). Việc nối URL/anon key của DEV sẽ làm ở giai đoạn sau bằng file mới, không sửa HTML hàng loạt.

## 6. Đối chiếu 10 yêu cầu của bạn
1. Tag + backup → đã có script + checksum bản gốc; **tag chưa tạo trong repo của bạn** (mình không có quyền) → bạn chạy mục 2.
2. Không `build.py`, không ghi đè Frontend → ✔ (0 file có sẵn bị sửa).
3. Không đổi giao diện → ✔.
4. Migration rõ ràng + rollback → ✔ (baseline, đã test khứ hồi).
5. RLS test khách + Admin → khách/người dùng ✔ (Phase 0); Admin ✔ (Phase 0.1: `01_review_rbac.test.sql`).
6. Admin không cấp qua đăng ký → ✔ Phase 0.1: `admin_roles` không có policy và không có GRANT cho `anon/authenticated`; chỉ cấp bằng SQL do chủ project chạy.
7. Snapshot đơn hàng → Giai đoạn 3.
8. Không SQL lên production → ✔ (chưa chạy SQL lên bất kỳ Supabase nào).
9. Giữ `catalog.json` fallback → ✔ (không đụng).
10. Chỉ DEV → quy tắc ghi trong `supabase/README.md` và `.env.example`; test cục bộ chỉ chạy được trên DB tên chứa `scratch`.
