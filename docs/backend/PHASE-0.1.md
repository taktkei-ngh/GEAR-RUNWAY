# Phase 0.1 – Phân quyền đánh giá & Admin RBAC

> **Trạng thái triển khai (cập nhật Phase 1, 2026-12-11).** Theo thông tin **chủ dự án cung cấp** (không phải do Claude tự xác minh): baseline và migration RBAC `20261209120000_review_rbac` **đã được áp dụng lên Supabase DEV**; `supabase migration list --remote` từng cho thấy local/remote khớp; `supabase db push --dry-run --remote` từng báo "up to date". Claude **không** kết nối Supabase trong các phase này nên **không tự xác nhận được điều đó**, và chưa có bằng chứng test trên Supabase thật nào do Claude chạy (xem mục NOT VERIFIED trong `PHASE-1-REPORT.md`). Các đoạn bên dưới mô tả lúc "chưa triển khai" (hướng dẫn, checklist, kết luận READY) là **lịch sử** – đừng chạy lại như thể chưa áp dụng.

Phạm vi: chỉ Database (`supabase/`, `docs/`). **Không sửa Frontend**, không chạy `build.py`, không chạy `supabase db push`, không chạm dữ liệu review hiện có, không sửa migration baseline.

## 1. Mô hình quyền

| Vai trò | reviews | profiles | admin_roles / nhật ký | reviews_public |
|---|---|---|---|---|
| Khách (anon) | ✖ | ✖ | ✖ | đọc (chỉ `approved` và `is_demo=false`) |
| Thành viên | đọc của mình · **gửi** · **sửa** `rating/title/content` của mình · **không xoá** · không đụng `status/is_demo/user_id/created_at/updated_at` | đọc hồ sơ của mình · không ghi | ✖ | đọc |
| Admin | đọc tất cả · duyệt / từ chối / xoá qua `admin_set_review_status`, `admin_delete_review` | đọc tất cả | ✖ qua API (chỉ chủ project cấp/thu hồi bằng SQL) | đọc |

Vì sao admin dùng hàm RPC thay vì ghi trực tiếp: quyền theo cột của Postgres gắn với role DB, mà admin và thành viên **cùng** role `authenticated`. Hàm `SECURITY DEFINER` kiểm `is_admin()` rồi mới ghi, đồng thời ghi nhật ký (`review_moderation_log`, có snapshot nội dung khi xoá để khôi phục nếu xoá nhầm).

Admin không thể bị giả mạo từ client: `is_admin()` chỉ dựa vào bảng `admin_roles` và `auth.uid()` (JWT đã ký). Không đọc `user_metadata`, claim tuỳ ý hay tham số do client gửi. Trigger `enforce_review_rules` nay dựa vào `current_user` (role thật của phiên) thay vì claim JWT.

## 2. File đã thay đổi / thêm
**Thêm mới**
- `supabase/migrations/20261209120000_review_rbac.sql` – migration.
- `supabase/rollbacks/20261209120000_review_rbac.down.sql` – rollback có chốt xác nhận.
- `supabase/tests/01_review_rbac.test.sql` – test RBAC (T1–T8).
- `supabase/tests/migrations.sha256` – checksum migration đã triển khai.
- `docs/backend/PHASE-0.1.md` – tài liệu này.

**Sửa**
- `supabase/schema.sql` – thành bản tổng hợp trạng thái hiện tại; được kiểm bằng so sánh `pg_dump` với baseline + migrations.
- `supabase/tests/run-local-tests.sh` – kiểm cả hai migration, đồng bộ `schema.sql`, rollback, bảo toàn dữ liệu.
- `supabase/tests/00_baseline_rls.test.sql` – chỉ thêm cảnh báo đầu file: chỉ hợp lệ ở trạng thái baseline.
- `supabase/README.md`, `docs/backend/PHASE-0.md` – cập nhật mô tả.
- `tools/check-no-secrets.sh` – sửa báo nhầm: không còn coi tên role `service_role` trong SQL/comment là bí mật; nay bắt giá trị gán `SERVICE_ROLE_KEY`/mật khẩu DB, khoá `sb_secret_`, chuỗi kết nối DB có mật khẩu, và JWT có payload `role=service_role` (anon key chỉ cảnh báo). Đã thử với khoá giả cài cắm: 5/5 trường hợp xấu bị chặn, trường hợp sạch và anon key không bị chặn.

**Không đổi:** `supabase/migrations/20261209000000_baseline_reviews.sql`, mọi file Frontend, `data/catalog.json`.

## 3. Tác động tới Frontend (ĐÃ XỬ LÝ ở Phase 1)
> *Phase 1 đã gỡ nút "Xóa đánh giá" và `store.remove` khỏi `assets/gear/reviews.js` (xem `PHASE-1-REPORT.md`). Đoạn dưới là mô tả vấn đề gốc ở thời điểm Phase 0.1.*

- `assets/gear/reviews.js` có `store.remove` (dòng ~120–122, gửi `DELETE /rest/v1/reviews?user_id=eq.…`) và nút "Xóa đánh giá" (`gr-del`, dòng ~232) cho review của chính người dùng. Sau migration, lệnh này bị Supabase từ chối (HTTP 403, mã `42501`). **Nút/luồng "xoá đánh giá của tôi" ở chế độ live sẽ lỗi** cho tới khi Frontend được sửa (ẩn nút hoặc đổi thành "yêu cầu xoá"). Hiện `window.GEAR.reviews` trống nên chế độ live chưa bật; chế độ demo (localStorage) không bị ảnh hưởng.
- Luồng gửi/sửa (`POST ?on_conflict=user_id` với `rating/title/content`) khớp với quyền theo cột và đã được test dạng upsert.
- `reviews_public` vẫn trả `user_id` như baseline (chưa đổi để không phá Frontend).

## 4. Kết quả test (Postgres 16.16 thuần + stub Supabase Auth, trong môi trường của mình)
**Đã chạy và đạt** – `sh supabase/tests/run-local-tests.sh`:
1. Checksum migration baseline khớp (không bị sửa).
2. Baseline: chạy 2 lần không lỗi; test 00 đạt.
3. + RBAC: chạy 2 lần không lỗi; test 01 đạt; dữ liệu `reviews`/`profiles` (3 + 3 dòng seed) **giống hệt** (md5) sau migration.
4. `schema.sql` cho cấu trúc DB **giống hệt** baseline + migrations (so `pg_dump` + trigger trên `auth.users`), cả khi cài mới (chạy 2 lần) lẫn khi nâng cấp từ baseline; test 01 đạt trên DB cài từ `schema.sql`.
5. Rollback RBAC: bị chặn khi thiếu xác nhận; có xác nhận thì DB **về đúng trạng thái baseline** (so `pg_dump`), dữ liệu nguyên vẹn; test 00 và 01 đạt sau khi quay lại và áp dụng lại.
6. Rollback baseline: bị chặn khi thiếu xác nhận; có xác nhận thì không còn đối tượng nào của dự án.

> Cập nhật Phase 0.2: test 00/01 nay không giả định DB rỗng; thêm `02_audit_regression.test.sql`; tệp giả lập `auth` đã chuyển sang `tools/local-pg/`. Xem `PHASE-0.2-FIX-LOG.md`.

**Test 01 bao gồm:** khách chỉ xem review công khai và không ghi được gì (kể cả qua view); A không xem/sửa review của B, không xoá, không tự duyệt, không đổi `is_demo/user_id/created_at/verified`, không tự cấp Admin, không gọi được hàm admin, bị rate limit 30s; upsert đúng như Frontend; Admin duyệt / từ chối / xoá, `updated_at` không đổi khi kiểm duyệt, nhật ký đúng; Admin không ghi trực tiếp bảng hay cấp Admin từ client; giả mạo (metadata, claim `is_admin`, `app_metadata`, claim `role=service_role`) không nâng quyền; thu hồi admin có hiệu lực ngay; xoá user thì mất quyền; lớp bảo vệ thứ hai (kể cả khi GRANT bị nới nhầm, RLS/trigger vẫn chặn); cấu trúc: RLS bật trên mọi bảng, không policy `USING (true)`, không policy DELETE, `anon` không có quyền bảng, hàm admin không gọi được bởi `anon`, mọi hàm `SECURITY DEFINER` có `search_path`.

**Test có thật sự bắt lỗi?** Mình cố ý làm yếu DB theo 14 cách (trả lại quyền xoá, cấp quyền cột `status`, cho ghi `admin_roles`, `is_admin()` tin claim JWT, policy `USING (true)`, `anon` đọc reviews, hàm xoá không kiểm admin, tắt trigger, tắt RLS, bỏ lọc `is_demo` ở view, cấp EXECUTE cho `anon`, cho thành viên sửa `profiles`…): **cả 14 đều bị test báo FAIL**, bản gốc thì đạt.

**CHƯA chạy / chưa kiểm chứng**
- Chưa chạy trên Supabase thật (kể cả `01_review_rbac.test.sql` trong SQL Editor). Stub `auth` chỉ mô phỏng `auth.users`, `auth.uid()`, `auth.role()`, role `anon`/`authenticated` và default privileges; PostgREST/GoTrue thật chưa được thử.
- Chưa thử qua HTTP API thật (PostgREST), chưa thử với Frontend thật.
- Chưa chạy `supabase db push` / `supabase link` (theo yêu cầu).
- Script `.sh` chưa thử trên Windows Git Bash.

## 5. Hướng dẫn triển khai (làm tay, chỉ project DEV) – LỊCH SỬ
> *Theo chủ dự án, bước triển khai này đã được thực hiện (xem trạng thái ở đầu tệp). Giữ lại để tham chiếu/rollback; **đừng chạy lại** `db push` chỉ vì đọc mục này.*
Tuyệt đối không tự deploy. **Điều kiện tiên quyết và các bước chi tiết (đã sửa sau audit Phase 0.2) nằm ở `docs/backend/PHASE-0.2-AUDIT.md`, mục "Checklist trước khi triển khai Phase 0.1 lên DEV"** – hãy làm theo checklist đó. Tóm tắt:

1. Giải nén gói **`gear-runway-phase0.2-final.zip`** (đã gồm toàn bộ Phase 0 + 0.1 + 0.2, không cần giải nén các gói cũ) vào thư mục gốc repo; `git status` chỉ được thấy file mới/đã nêu; `sh tools/check-no-secrets.sh --history` phải thoát mã 0 (`RESULT: PASS`) và `sh tools/tests/verify-phase02-package.sh` không có `[FAIL]`.
2. Backup: `sh tools/backup-and-tag.sh`; ghi lại số dòng `reviews`/`profiles` trên DEV.
3. Dán `supabase/tests/preflight_dev.sql` vào SQL Editor của DEV → phải `PREFLIGHT ĐẠT`.
4. `supabase --version`, `supabase projects list`; `supabase migration list --remote=<DEV_REF>`; `supabase db push --remote=<DEV_REF> --dry-run` (chỉ được liệt kê `20261209120000_review_rbac.sql`); rồi mới `supabase db push --remote=<DEV_REF>`. **Lưu ý:** với CLI 3.x lệnh `db push` không kèm `--remote` nhắm DB local, không phải project DEV.
5. Đếm lại số dòng (phải giữ nguyên); chạy `01_review_rbac.test.sql` và `02_audit_regression.test.sql` (không giả định DB rỗng).
6. Cấp Admin đầu tiên (thao tác của chủ project, SQL Editor, không qua API):
   ```sql
   insert into public.admin_roles (user_id, granted_by)
   select id, null from auth.users where email = '<email admin>';
   ```
   Kiểm tra: đăng nhập tài khoản đó rồi `select public.is_admin();` → `true`; tài khoản thường → `false`.
7. Kiểm tra tay: tài khoản thường không xoá được review; admin duyệt bằng `select public.admin_set_review_status('<review_id>', 'approved');`, xoá bằng `select public.admin_delete_review('<review_id>');`. Nên kiểm duyệt **qua hai hàm này** (Table Editor/SQL trực tiếp vẫn làm được nhưng không được ghi vào nhật ký).
8. Thêm checksum của migration vừa triển khai vào `supabase/tests/migrations.sha256`.

**Rollback** (chỉ DEV): xem `supabase/README.md`, mục "Hoàn tác".

## 6. Việc để giai đoạn sau
- Frontend: ẩn/đổi nút xoá review của thành viên (mục 3).
- Gỡ `user_id` khỏi `reviews_public`; làm review gắn `product_id`, "đã mua" (Giai đoạn 4).
- Giao diện Admin gọi các hàm `admin_*` (Giai đoạn 5).
- Cân nhắc cho Admin đọc nhật ký kiểm duyệt qua API (hiện chỉ xem được bằng SQL Editor).
