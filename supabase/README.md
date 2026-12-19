# supabase/ – Database của GEAR RUNWAY

> **Chỉ làm việc với Supabase DEVELOPMENT project.** Không chạy lệnh nào nhắm vào production. Không ghi project ref / key / mật khẩu production hay bất kỳ bí mật nào vào repo.

## Cấu trúc

| Đường dẫn | Vai trò |
|---|---|
| `schema.sql` | Schema **tổng hợp trạng thái hiện tại** (sau mọi migration) để đọc / khởi tạo project mới. Nguồn sự thật khi thay đổi DB là `migrations/`; `tests/run-local-tests.sh` kiểm `schema.sql` ≡ baseline + migrations. |
| `migrations/` | Migration theo thứ tự thời gian `YYYYMMDDHHMMSS_ten.sql`. Supabase CLI chỉ đọc thư mục này. |
| `rollbacks/` | Bản hoàn tác `YYYYMMDDHHMMSS_ten.down.sql`. **CLI không bao giờ tự chạy** – chỉ chạy tay trên DEV. |
| `tests/` | Test SQL (`00`…`02`), `preflight_dev.sql` (chỉ đọc), `migrations.sha256`, và `run-local-tests.sh`. **Không đặt tệp giả lập/phá hoại ở đây**: Supabase CLI coi thư mục này là nơi chứa test (`supabase test db`). |
| `proposed/` | Đề xuất thay đổi DB **chưa triển khai** (CLI không đọc). Xem `proposed/README.md`. |
| `.gitignore` | Không commit `.temp/`, `.branches/`, `.env*` của CLI. |
| `../tools/local-pg/` | Bản giả lập Supabase Auth + test chỉ-Postgres-thuần (ngoài `supabase/` có chủ đích). |

## Migration hiện có
- `20261209000000_baseline_reviews.sql` – schema gốc (bản sao byte-by-byte của `schema.sql` cũ). **Đã triển khai lên DEV → KHÔNG SỬA** (checksum trong `tests/migrations.sha256`, runner kiểm tra).
- `20261209120000_review_rbac.sql` – **Phase 0.1**: bỏ quyền tự xoá review của thành viên, thêm `admin_roles` + `is_admin()`, hàm `admin_set_review_status` / `admin_delete_review`, nhật ký kiểm duyệt, siết GRANT theo cột. Không đổi cấu trúc/dữ liệu `reviews`, `profiles`. **Trạng thái (theo chủ dự án, Phase 1): đã áp dụng lên DEV; `migration list --remote` khớp; `db push --dry-run --remote` up to date – Claude không tự xác minh remote.** Hướng dẫn: `docs/backend/PHASE-0.1.md`; kết quả audit: `docs/backend/PHASE-0.2-AUDIT.md`.

## Quy ước migration
1. Mỗi migration mới **bắt buộc** có `.down.sql` cùng tiền tố và được test: up×2 → test → down → trạng thái đúng như trước → up lại.
2. Migration đã áp dụng lên DEV thì **không sửa**; muốn đổi thì viết migration mới. Sau khi deploy, thêm checksum của nó vào `tests/migrations.sha256`. *(Còn tồn: dòng checksum của migration RBAC chưa được thêm vào `migrations.sha256` – chờ chủ dự án xác nhận; thêm dòng mới không làm đổi checksum nào đã có.)*
3. Viết idempotent khi có thể. Mỗi migration chạy trong 1 transaction (CLI đảm bảo); đừng thêm `begin/commit` vào migration.
4. Rollback có thể huỷ dữ liệu nên luôn có chốt `app.allow_destructive_rollback`; rollback theo thứ tự ngược (RBAC trước, baseline sau – làm sai thứ tự sẽ thất bại an toàn).
5. Bảng mới: bật RLS, `revoke all … from anon, authenticated`, cấp lại đúng quyền cần, thêm test. (`01_review_rbac.test.sql` mục T8 cố ý báo FAIL nếu có bảng `public` chưa được rà soát.)

## Dùng Supabase CLI an toàn
CLI thay đổi hành vi theo phiên bản. **Luôn kiểm tra trước**, và **luôn chỉ định project đích tường minh**:
```sh
supabase --version
supabase db push --help        # xem mặc định đích là local hay project đã link
```
Với CLI 3.x (đã đối chiếu `--help` của 3.5.0): `db push`, `migration list`, `test db` **mặc định nhắm DB LOCAL (Docker)**; muốn nhắm project đám mây phải thêm `--remote` (project đã link) hoặc `--remote=<ref>`. Dùng dạng tường minh để không phụ thuộc "project đang link":
```sh
supabase projects list                                  # đối chiếu <DEV_REF>; kiểm cả tên project
supabase migration list --remote=<DEV_REF>              # chỉ đọc
supabase db push --remote=<DEV_REF> --dry-run           # xem trước, không ghi
supabase db push --remote=<DEV_REF>                     # áp dụng
```
Với CLI cũ hơn, cờ có thể là `--linked`; cứ theo `--help` của đúng phiên bản bạn đang dùng. **Đừng** dán mật khẩu DB vào lệnh hay tài liệu – để CLI hỏi.

## Kiểm tra trên project DEV
1. Trước khi áp dụng migration: dán `tests/preflight_dev.sql` vào SQL Editor (chỉ SELECT). Phải thấy `PREFLIGHT ĐẠT`.
2. Sau khi áp dụng: dán `tests/01_review_rbac.test.sql` rồi `tests/02_audit_regression.test.sql` – mỗi tệp phải in dòng `OK – …`. Các test không giả định DB rỗng, chỉ chạm dòng fixture và tự `ROLLBACK`.
   - Nếu tệp dừng giữa chừng (lỗi/đứt kết nối) chạy ngay `rollback;`. Nếu lỡ commit, xoá fixture: `delete from auth.users where email like '%@test.local' and id::text like 'aaaaaaaa-0000-0000-0000-%';`
3. `tests/00_baseline_rls.test.sql` chỉ đúng ở trạng thái baseline (trước RBAC) – đừng chạy trên DB đã áp dụng RBAC.

## Hoàn tác (chỉ DEV, có thể mất dữ liệu)
Theo thứ tự ngược: `20261209120000…down.sql` (mất `admin_roles` + nhật ký kiểm duyệt; **trả lại quyền tự xoá và các quyền mặc định rộng của anon/authenticated như baseline**) rồi mới đến `20261209000000…down.sql` (mất `reviews`/`profiles`). Mỗi lần, trong **cùng một phiên** SQL Editor của project DEV:
```sql
select set_config('app.allow_destructive_rollback', 'yes', false);
-- dán nội dung file .down.sql tương ứng
```

## Test cục bộ không cần Docker/Supabase
```sh
createdb gear_scratch
DATABASE_URL=postgresql:///gear_scratch ALLOW_SCRATCH=1 sh supabase/tests/run-local-tests.sh
```
Cần `psql` + `pg_dump`. **DB phải có chữ `scratch` trong tên.** Script sẽ xoá schema `public` và `auth` của DB đó, nên tự từ chối nếu: thiếu `ALLOW_SCRATCH=1`, URL không chứa `scratch` hoặc trông như Supabase, tên DB thật không chứa `scratch`, hoặc DB có role đặc trưng của Supabase (`supabase_admin`, …). Runner kiểm: migration cũ không bị sửa · up×2 · test 00/01/02 trên DB sạch **và** trên DB đã có dữ liệu · `schema.sql` ≡ migrations (cài mới và nâng cấp) · rollback về đúng trạng thái trước và chạy lại được · rollback sai thứ tự thất bại an toàn · migration nguyên tử · test chỉ-Postgres-thuần · đề xuất `proposed/`.

## Kiểm tra gói và công cụ (không cần database)
```sh
sh tools/tests/verify-phase02-package.sh      # cú pháp, line endings, checksum, bí mật (kể cả lịch sử), phạm vi thay đổi, proposed/, git diff --check, các bộ test bên dưới
sh tools/tests/test-check-no-secrets.sh       # scanner trong repo git tạm (secret giả ghép lúc chạy)
sh tools/tests/test-backup-and-tag.sh         # backup/tag trong repo git tạm
sh tools/tests/test-line-endings.sh           # mô phỏng Windows core.autocrlf=true
sh tools/check-no-secrets.sh --history        # mã thoát: 0 = PASS, 1 = FAIL (thấy bí mật), 2 = LỖI SCANNER (quét không hoàn tất) – chỉ 0 mới là sạch
```
Mục `[NOT RUN]` trong đầu ra của `verify-phase02-package.sh` **không phải PASS**: đó là những việc cần bạn tự xác minh (Git Bash/Windows, Supabase thật, `config.toml`).
`tests/frozen-files.sha256` khoá 2 migration, 2 rollback và `schema.sql`; khi **chủ ý** thay đổi chúng (migration mới + cập nhật `schema.sql`), cập nhật tệp này trong cùng commit.

## Mục đích của hai tệp checksum (không nhầm lẫn)
| Tệp | Bảo vệ cái gì | Khi nào được đổi |
|---|---|---|
| `tests/migrations.sha256` | **Migration đã triển khai** (hiện: baseline) bất biến: sửa 1 byte là runner/verify báo FAIL | Chỉ **thêm dòng mới** khi một migration được xác nhận đã triển khai; **không bao giờ** sửa dòng cũ |
| `tests/frozen-files.sha256` | 5 tệp DB đóng băng: 2 migration, 2 rollback, `schema.sql` | Chỉ khi **chủ ý** thêm migration/đổi `schema.sql`, trong cùng commit |

## Reviews ở Frontend (Phase 1)
- `assets/gear/reviews.js` **không bao giờ** dùng dữ liệu DEMO trên production. DEMO chỉ chạy khi host là `localhost`/`127.0.0.1`/`[::1]` **và** có `?reviews-demo=1`. Cấu hình Supabase do `window.GEAR.reviews {url,key}` (nhúng vào HTML từ `data/catalog.json → store.reviews.supabase_url / anon_key`) – chỉ **anon key**; service_role / `sb_secret_` bị từ chối.
- Thành viên chỉ ghi được qua `POST /rest/v1/reviews?on_conflict=user_id` (rating/title/content). **Không có xoá** ở giao diện (khớp RBAC); kiểm duyệt/xoá là việc của admin qua RPC `admin_set_review_status` / `admin_delete_review` (chưa có giao diện admin).
- Test: `node --test tools/tests/reviews/reviews.test.js` (chạy nguyên văn `reviews.js` trong Node với DOM giả; **không** thay thế test trên trình duyệt/Supabase thật). Đề xuất `supabase/proposed/` được đánh giá ở `docs/backend/PHASE-1-PROFILE-HARDENING-REVIEW.md`.
