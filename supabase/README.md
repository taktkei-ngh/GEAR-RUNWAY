# supabase/ – Database của GEAR RUNWAY

> **Chỉ làm việc với Supabase DEVELOPMENT project.** Không chạy bất kỳ lệnh nào nhắm vào project production. Không ghi project ref / key production vào repo.

## Cấu trúc

| Đường dẫn | Vai trò |
|---|---|
| `schema.sql` | Schema **tổng hợp trạng thái hiện tại** (sau mọi migration) để đọc / khởi tạo project mới. Nguồn sự thật khi thay đổi DB là `migrations/`; `run-local-tests.sh` kiểm `schema.sql` ≡ baseline + migrations. |
| `migrations/` | Các migration theo thứ tự thời gian, tên `YYYYMMDDHHMMSS_ten.sql`. Supabase CLI chỉ đọc thư mục này. |
| `rollbacks/` | Bản hoàn tác tương ứng, tên `YYYYMMDDHHMMSS_ten.down.sql`. **CLI không bao giờ tự chạy** – chỉ chạy tay trên DEV. |
| `tests/` | Test RLS (khách / người dùng / Admin) và bộ chạy thử trên Postgres thuần. |

## Quy ước migration
1. Mỗi migration mới **bắt buộc** có file `.down.sql` cùng tiền tố thời gian, và được test up → test → down → up lại.
2. Migration đã áp dụng lên DEV thì **không sửa**; muốn đổi thì viết migration mới.
3. Viết idempotent khi có thể (`if not exists`, `drop … if exists`).
4. Rollback có thể huỷ dữ liệu nên file down luôn có chốt chặn `app.allow_destructive_rollback`.
5. Không đặt bí mật trong SQL (repo được publish công khai qua GitHub Pages).

## Migration hiện có
- `20261209000000_baseline_reviews.sql` – schema gốc (bản sao byte-by-byte của `schema.sql` cũ). **Đã dùng để triển khai → KHÔNG SỬA** (checksum trong `tests/migrations.sha256`, runner kiểm tra).
- `20261209120000_review_rbac.sql` – **Phase 0.1**: bỏ quyền tự xoá review của thành viên, thêm `admin_roles` + `is_admin()`, hàm `admin_set_review_status` / `admin_delete_review`, nhật ký kiểm duyệt, siết GRANT theo cột. Không đổi cấu trúc/dữ liệu `reviews`, `profiles`. Hướng dẫn: `docs/backend/PHASE-0.1.md`.

## Áp dụng lên DEV (làm tay, có kiểm tra)
```sh
supabase init                          # chỉ lần đầu: tạo supabase/config.toml (không đụng file có sẵn)
supabase login
supabase link --project-ref <DEV_PROJECT_REF>
supabase projects list                 # xác nhận dấu "linked" nằm ở project DEV
supabase db push --dry-run             # xem trước
supabase db push                       # áp dụng
```
Sau đó mở SQL Editor của **project DEV**, dán `tests/01_review_rbac.test.sql` và chạy: phải thấy dòng `OK – …`. Test tự `ROLLBACK`.
(`tests/00_baseline_rls.test.sql` chỉ đúng ở trạng thái baseline, trước migration RBAC – dùng bởi runner cục bộ, **đừng chạy trên DB đã áp dụng RBAC**.)

## Hoàn tác (chỉ DEV, có thể mất dữ liệu)
Rollback theo thứ tự ngược: `20261209120000…down.sql` (mất `admin_roles` + nhật ký kiểm duyệt, trả lại quyền tự xoá + quyền mặc định rộng) rồi mới đến `20261209000000…down.sql` (mất `reviews`/`profiles`). Mỗi lần, trong **cùng một phiên** SQL Editor của project DEV:
```sql
select set_config('app.allow_destructive_rollback', 'yes', false);
-- dán nội dung file .down.sql tương ứng
```

## Test cục bộ không cần Docker/Supabase
```sh
createdb gear_scratch
DATABASE_URL=postgresql:///gear_scratch ALLOW_SCRATCH=1 sh supabase/tests/run-local-tests.sh
```
Chạy trên Postgres thuần với `tests/_stub_supabase_auth.sql` (giả lập `auth.uid()`…). **DB phải có chữ `scratch` trong tên** – script sẽ xoá schema `public` và `auth` của DB đó. Cần `psql` và `pg_dump`.
Runner kiểm: migration cũ không bị sửa · baseline + RBAC chạy 2 lần không lỗi · test 00 và 01 · dữ liệu reviews/profiles không đổi · `schema.sql` ≡ migrations (cài mới và nâng cấp) · rollback về đúng trạng thái trước · rollback bị chặn khi thiếu xác nhận.

## Quy tắc khi thêm bảng mới
Supabase mặc định cấp ALL cho `anon`/`authenticated` trên bảng mới. Mỗi migration tạo bảng phải: bật RLS, `revoke all … from anon, authenticated`, cấp lại đúng quyền cần thiết, và thêm test. `01_review_rbac.test.sql` (T8) cố ý báo FAIL nếu xuất hiện bảng `public` chưa được rà soát.
