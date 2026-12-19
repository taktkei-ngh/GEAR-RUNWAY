# Phase 0.2 – Audit bảo mật backend & mức sẵn sàng triển khai (Phase 0 + Phase 0.1)

> **Trạng thái triển khai (cập nhật Phase 1, 2026-12-11).** Theo thông tin **chủ dự án cung cấp** (không phải do Claude tự xác minh): baseline và migration RBAC `20261209120000_review_rbac` **đã được áp dụng lên Supabase DEV**; `supabase migration list --remote` từng cho thấy local/remote khớp; `supabase db push --dry-run --remote` từng báo "up to date". Claude **không** kết nối Supabase trong các phase này nên **không tự xác nhận được điều đó**, và chưa có bằng chứng test trên Supabase thật nào do Claude chạy (xem mục NOT VERIFIED trong `PHASE-1-REPORT.md`). Các đoạn bên dưới mô tả lúc "chưa triển khai" (hướng dẫn, checklist, kết luận READY) là **lịch sử** – đừng chạy lại như thể chưa áp dụng.
> Các kết luận **READY** ở mục "KẾT LUẬN" và checklist mục 7 là kết luận **tại thời điểm audit** (trước khi chủ dự án triển khai RBAC lên DEV). Nút "Xóa đánh giá" ở Frontend (mục 3.3 và checklist bước 14) **đã được xử lý ở Phase 1**.

Ngày audit: 2026-12-10 · Phạm vi: `supabase/` (README, schema.sql, migrations, rollbacks, tests), `docs/backend/PHASE-0.md`, `PHASE-0.1.md`, `tools/check-no-secrets.sh` (và các tệp liên quan trực tiếp: `tools/backup-and-tag.sh`, `.env.example`, `.gitignore`).

> ## KẾT LUẬN (bản FINAL, sau vòng audit thứ hai)
>
> **A. Tích hợp gói Phase 0.2 vào Git: READY FOR GIT INTEGRATION — CÓ ĐIỀU KIỆN BẮT BUỘC.** Mọi lỗi bắt buộc của vòng 2 (F-17…F-20) đã sửa và có test; các bộ test chạy được trong môi trường này đều PASS (mục 5). **Điều kiện:** bước kiểm tra trên **Git Bash/Windows thật là NOT RUN** (không có Windows ở đây) – hãy chạy `sh tools/tests/verify-phase02-package.sh` và `sh tools/tests/test-line-endings.sh` trong Git Bash **trước khi commit**; nếu có FAIL thì kết luận này không còn hiệu lực.
>
> **B. Triển khai migration Phase 0.1 (`20261209120000_review_rbac`) lên Supabase DEV: READY FOR DEV DEPLOYMENT** — chỉ khi hoàn tất checklist ở mục 7. Không còn lỗi CRITICAL/HIGH **đang mở**. Nếu preflight hoặc `--dry-run` cho kết quả khác kỳ vọng, kết luận chuyển thành **NOT READY**.
>
> **Đính chính vòng 2:** ở bản trước mình ghi "không phát hiện HIGH" và ghi `--history` "đạt". Cả hai đều sai: `--history` chỉ kiểm một phần mẫu và **báo PASS khi `git rev-list` lỗi** (fail-open) – đó là lỗi HIGH (F-17) trong chính sản phẩm của mình. Đã sửa và có test; xem mục 8.
>
> **Đây KHÔNG phải tuyên bố production-ready**, và **chưa có bất kỳ test nào chạy trên Supabase thật** (mục 5.3). Rủi ro còn lại ở mục 8.4.

## 1. Phương pháp & môi trường
Đây là audit **tĩnh + thực nghiệm cục bộ**. Mình không kết nối, không đọc và không thay đổi bất kỳ Supabase cloud nào; không dùng service_role key, mật khẩu DB hay access token; không chạy `build.py` / `db push`; không sửa Frontend; không sửa migration baseline; không tạo dữ liệu review thật (chỉ fixture trong transaction rồi ROLLBACK).

| Mã | Môi trường | Dùng để |
|---|---|---|
| **E1** | PostgreSQL 16.16 thuần (apt) + `tools/local-pg/stub_supabase_auth.sql` (giả lập `auth.users`, `auth.uid()`, `auth.role()`, role `anon/authenticated/authenticator`, default privileges kiểu Supabase) | Mọi test SQL, rollback, so sánh `pg_dump`, đột biến |
| **E2** | Supabase CLI **3.5.0** (gói npm, chạy offline: `--version`, `--help`, và `test db` ở chế độ local không có Docker). Không login, không link, không gọi tới project nào | Đối chiếu hành vi mặc định của lệnh |
| **E3** | Supabase thật (DEV hoặc production) | **KHÔNG được dùng. Không có bằng chứng từ E3.** |

Hạn chế cần biết: E1 không có PostgREST/GoTrue/Realtime thật, `authenticated`/`anon` ở đó là role giả lập; `auth.users` giả lập ít cột hơn bản thật; session test chạy bằng superuser (đã bù một phần bằng test dùng `SET SESSION AUTHORIZATION authenticator`, xem mục 5).

## 2. Kiểm kê tệp (không giả định tệp tồn tại)
| Tệp / thư mục | Trạng thái trong bản repo được audit |
|---|---|
| `supabase/README.md`, `supabase/schema.sql` | Có |
| `supabase/migrations/` | Có 2 tệp: `20261209000000_baseline_reviews.sql`, `20261209120000_review_rbac.sql` (phiên bản duy nhất, đúng thứ tự, mỗi migration đều có rollback) |
| `supabase/rollbacks/` | Có 2 tệp `.down.sql` tương ứng |
| `supabase/tests/` | Có `00_baseline_rls`, `01_review_rbac`, `migrations.sha256`, `run-local-tests.sh`, `_stub_supabase_auth.sql` (nay là placeholder) |
| `docs/backend/PHASE-0.md`, `PHASE-0.1.md` | Có |
| `tools/check-no-secrets.sh` | Có |
| **`supabase/config.toml`** | **THIẾU trong bản được audit.** (Bạn đã `supabase init/link` trên máy nên tệp này chắc chắn tồn tại ở máy bạn; mình **không** đọc được nên **không audit** cấu hình CLI/Auth cục bộ.) |
| **`supabase/.gitignore`**, `.gitattributes` | **THIẾU** (đã thêm, xem F-05, F-13) |
| Cấu hình Auth/Dashboard của project DEV | Không truy cập được (đúng giới hạn) → mục F-07 là việc của bạn |

Bất biến đã kiểm: `sha256(migrations/20261209000000_baseline_reviews.sql)` = `69424acb…584a78` = sha256 của `supabase/schema.sql` gốc lấy từ `git HEAD`, và khớp `tests/migrations.sha256`. **Mình không thể xác minh bản baseline đang chạy trên DEV có đúng byte-by-byte bản này** (cần đọc DEV); `tests/preflight_dev.sql` (chỉ đọc) kiểm trạng thái đối tượng thay cho việc đó.

## 3. Phát hiện

Thang: **CRITICAL** = khai thác được từ xa để lấy/ghi dữ liệu trái phép hoặc leo quyền; **HIGH** = tương tự nhưng cần điều kiện hẹp, hoặc có thể gây mất dữ liệu diện rộng; **MEDIUM** = suy yếu phòng thủ / dễ gây sự cố vận hành / rò rỉ nhỏ; **LOW** = rủi ro thấp, lint, vệ sinh; **INFO** = ghi nhận.

| ID | Mức | Phát hiện | Trạng thái |
|---|---|---|---|
| F-01 | MEDIUM | Test 00/01 giả định DB rỗng; lệnh dựng fixture `update public.reviews set updated_at = …` **không có WHERE** | **Đã sửa** |
| F-02 | MEDIUM | Tệp stub (ghi đè `auth.uid()`, đổi default privileges) nằm trong `supabase/tests/` – thư mục Supabase CLI dùng cho test – và không có chốt chặn | **Đã sửa** |
| F-03 | MEDIUM | `run-local-tests.sh` (DROP schema `public` + `auth`) chỉ bảo vệ bằng kiểm chuỗi "scratch" trong URL | **Đã sửa** |
| F-04 | MEDIUM | Hướng dẫn CLI trong tài liệu sai với CLI 3.x (mặc định nhắm DB **local**; cần `--remote`) | **Đã sửa (tài liệu)** |
| F-05 | MEDIUM | Không có `.gitattributes`; repo của bạn có dấu hiệu `autocrlf` (đã thấy CRLF ở `.gitignore`, `chay-website.bat`) → `.sh`/`.sql` có thể bị chuyển CRLF: `sh` lỗi `\r`, checksum migration sai | **Đã sửa** |
| F-06 | MEDIUM | `handle_new_user()` chép `display_name`/`avatar_url` do **người đăng ký tự khai** vào hồ sơ công khai (qua `reviews_public`), không kiểm gì | **Đề xuất đã test, CHƯA triển khai** |
| F-07 | MEDIUM | Cấu hình Supabase Auth (xác nhận email, đăng nhập ẩn danh, redirect URL, CAPTCHA) không kiểm tra được | **Mở – việc của bạn** |
| F-08 | LOW | `reviews_public` công khai `user_id` (UUID tài khoản) và là view "security definer" (Advisor sẽ cảnh báo) | Chấp nhận có chủ đích / backlog |
| F-09 | LOW | `enforce_review_rules()` không ghim `search_path`; `handle_new_user()`/`sync_verified()` ghim `public` nhưng không có `pg_temp` ở cuối | Không khai thác được (bằng chứng R5); backlog |
| F-10 | LOW | Kiểm duyệt qua Table Editor/SQL trực tiếp **không** vào nhật ký (chỉ hai hàm `admin_*` ghi nhật ký) | Backlog + hướng dẫn quy trình |
| F-11 | LOW | `check-no-secrets.sh` (bản cũ) bỏ sót `sbp_`, `sk-ant-`, token GitHub, AWS, private key, file `.md` | **Đã sửa** (nhưng bản sửa đó vẫn còn lỗi HIGH – xem F-17) |
| F-12 | LOW | `backup-and-tag.sh` đóng gói cả `.env*` (có thể chứa service_role key) | **Đã sửa** |
| F-13 | LOW | `supabase/.temp/` (do CLI sinh) không bị `.gitignore` chặn | **Đã sửa** |
| F-14 | LOW | Test chạy trên DEV mà dừng giữa chừng có thể để transaction/fixture | **Đã sửa (hướng dẫn + giới hạn ghi)** |
| F-15 | LOW | Tài liệu cũ lỗi thời (PHASE-0.md nói test Admin "chờ Giai đoạn 1", đường dẫn stub…) | **Đã sửa** |
| F-16 | INFO | Xem mục 3.3 (ghi nhận) | – |
| F-17 | **HIGH** | `tools/check-no-secrets.sh --history` (bản vòng 1): chỉ kiểm một phần mẫu (thiếu gán `SERVICE_ROLE_KEY`/`DB_PASSWORD`, JWT `service_role`), và **fail-open**: `for c in $(git rev-list --all 2>/dev/null)` ⇒ nếu rev-list lỗi, vòng lặp rỗng và vẫn báo "sạch" | **Đã sửa + test** (mục 8) |
| F-18 | MEDIUM | `tools/backup-and-tag.sh` không quét bí mật trước khi tạo tag/backup/bundle; tài liệu dễ gây hiểu nhầm rằng loại `.env` là đủ trong khi `.bundle` và `.git` trong `.tar.gz` chứa TOÀN BỘ lịch sử | **Đã sửa + test** (mục 8) |
| F-19 | MEDIUM | Scanner không có test riêng; việc mình "đã thử" ở vòng 1 chỉ là vài ca thủ công, và bộ test vòng 2 lúc đầu có lỗi của chính mình (bộ đếm tên repo mất trong `$(…)` ⇒ mọi ca dùng chung 1 repo ⇒ kết quả PASS bị nhiễm) | **Đã sửa + test có đột biến** (mục 8) |
| F-20 | MEDIUM | Line endings: chưa có test mô phỏng `core.autocrlf=true`, chưa chứng minh checksum migration không đổi; Windows thật chưa kiểm | Mô phỏng **đã test**; Windows thật **NOT RUN** |

### 3.1 Chi tiết các phát hiện MEDIUM
**F-01 – Test không an toàn/không đúng trên DB có dữ liệu.** `supabase/tests/00_baseline_rls.test.sql` (T1: "profiles phải có 4 dòng", T2) và `01_review_rbac.test.sql` (T1: 7 hồ sơ, T2: public = 1, T5: tổng 5 review, nhật ký = 4…). *Bằng chứng:* chạy bản cũ trên DB có sẵn 1 review thật → `FAIL T1: profiles phải có 4 dòng, thực tế 5` và `FAIL: T1 profiles phải có 7 dòng`. *Nguy cơ:* kết quả FAIL giả trên DEV khiến người dùng nới test hoặc bỏ qua; lệnh `update … set updated_at` không WHERE sẽ sửa review thật nếu transaction vô tình commit. *Sửa:* so sánh theo số đo ngay trước đó, chỉ ghi vào dòng fixture, thêm hướng dẫn dọn dẹp; chứng minh bằng chạy trên DB có dữ liệu + admin thật + nhật ký và so hash (không đổi).

**F-02 – Stub trong đường dẫn test của CLI.** `supabase/tests/_stub_supabase_auth.sql`: `create or replace function auth.uid()`, `alter default privileges … grant all …`. *Bằng chứng:* `supabase test db --help` (CLI 3.5.0): "Tests a database with pgTAP… Pass `--remote` for the linked project"; theo tài liệu CLI, lệnh chạy các tệp `.sql` trong `supabase/tests/`. **Mình không tái hiện được việc quét thư mục này** (CLI cần Docker/DB để chạy), nên mức độ là rủi ro có cơ sở, chưa phải sự cố đã xảy ra. *Nguy cơ:* chạy nhầm `supabase test db --remote` sẽ thực thi stub lên DEV. *Sửa:* chuyển ra `tools/local-pg/`, thêm 2 chốt chặn trong chính stub (từ chối nếu có role đặc trưng của Supabase; từ chối nếu tên DB không chứa `scratch`), tệp cũ thay bằng placeholder chỉ báo lỗi. Đã chạy thử cả 3 tình huống từ chối.

**F-03 – Chốt chặn của runner yếu.** Trước: `case "$DATABASE_URL" in *scratch*)`. Một URL trỏ nhầm DB thật nhưng có chuỗi "scratch" ở đâu đó (hoặc DB chưa đặt tên) lọt qua. *Sửa:* truy vấn DB thật: tên DB phải chứa `scratch`, từ chối nếu có role `supabase_admin`/`supabase_auth_admin`/`supabase_storage_admin`/`dashboard_user`/`pgbouncer`, từ chối URL dạng `supabase.co/.com/pooler/pgbouncer`. Đã thử 5 tình huống từ chối.

**F-04 – Hướng dẫn CLI sai theo phiên bản.** `PHASE-0.1.md` (cũ) và `supabase/README.md` (cũ) ghi `supabase db push` / `--dry-run` không kèm cờ đích. *Bằng chứng (CLI 3.5.0, `--help`):* `db push`, `migration list`, `test db` đều "Local by default. Pass `--remote` for the linked project, or `--remote=<ref|branch|url>`". *Nguy cơ:* lệnh không kèm `--remote` chạy lên DB local (hoặc, với CLI cũ mặc định linked, lên project đang link mà bạn không chủ ý). *Sửa:* tài liệu yêu cầu kiểm tra `supabase --version`/`--help` và dùng dạng tường minh `--remote=<DEV_REF>`, kèm `migration list` (chỉ đọc) và `--dry-run` trước khi đẩy.

**F-05 – CRLF.** Không có `.gitattributes`. *Bằng chứng:* `git diff` của `.gitignore` và `chay-website.bat` chỉ khác `^M`. *Nguy cơ:* `sh tools/*.sh` lỗi, `sha256sum -c tests/migrations.sha256` báo sai trên Windows. *Sửa:* thêm `.gitattributes` (`*.sh`, `*.sql`, `*.sha256` luôn LF). Không đụng HTML/JS/ảnh. **Mình chưa thử trên Windows.**

**F-06 – Dữ liệu hồ sơ do client tự khai.** `supabase/migrations/20261209000000_baseline_reviews.sql` (`handle_new_user`). *Bằng chứng (E1):* đăng ký với metadata `avatar_url` dài 100.033 ký tự → lưu nguyên; `avatar_url = javascript:alert(1)` → lưu nguyên; `display_name = "GEAR RUNWAY Admin ✔"` → lưu nguyên (chỉ cắt còn 60 ký tự). Các trường này hiện công khai qua `reviews_public` khi review được duyệt. *Giảm nhẹ hiện có:* Frontend chỉ chấp nhận `https://`, dùng `textContent`, `referrerpolicy=no-referrer` (đã đọc `reviews.js`, không sửa). *Rủi ro còn lại:* avatar `https://host-của-kẻ-tấn-công/pixel` → mỗi khách xem review bị lộ IP cho bên thứ ba; phình dữ liệu; mạo danh tên. *Xử lý:* **đề xuất đã test** ở `supabase/proposed/` (chỉ nhận ảnh https của Google OAuth ≤500 ký tự, bỏ ký tự điều khiển, ghim `search_path`); **chưa nằm trong `migrations/`**, không làm thay đổi dữ liệu có sẵn. Trong lúc chờ: khi duyệt review, nhìn cả tên và ảnh hồ sơ.

**F-07 – Cấu hình Auth (không kiểm tra được).** Cần bạn xác nhận trong Dashboard của DEV (và sau này production): (a) **Confirm email** bật – `profiles.verified` chỉ có nghĩa khi email thật sự được xác nhận; (b) **Anonymous sign-ins** tắt – người dùng ẩn danh cũng mang role `authenticated` và sẽ được coi là "thành viên" (vẫn bị kiểm duyệt, nhưng không có email); (c) **Site URL / Redirect URLs** chỉ gồm đúng các origin của bạn (không wildcard `*`) – Frontend dùng luồng implicit, token nằm trong URL fragment; (d) cân nhắc CAPTCHA/giới hạn tốc độ (Frontend gọi `/auth/v1/otp` với `create_user: true`); (e) **không** bật Realtime/publish các bảng nội bộ (`admin_roles`, `review_moderation_log`).

### 3.2 LOW (tóm tắt lý do)
- **F-08** `reviews_public` có `user_id` (Frontend chỉ dùng để chọn màu avatar, có fallback `r.id` – đã đọc code) và là view security-definer: *cố ý*, vì khách cần đọc review mà không có quyền trên bảng gốc. Supabase Advisor sẽ báo mức cao cho view này; đó là kết quả mong đợi. Gỡ `user_id` cần phối hợp Frontend → để sau.
- **F-09** `enforce_review_rules()` không ghim `search_path`. *Bằng chứng không khai thác được:* thành viên không tạo được hàm/bảng trong `public` (E1: `42501`), `pg_catalog` luôn được tìm trước, các hàm `SECURITY DEFINER` quan trọng (`is_admin`, `admin_*`) đã ghim `public, pg_temp` và chống được bảng tạm trùng tên (test R5). Advisor có thể hiện cảnh báo "search_path mutable" cho hàm này.
- **F-10** Table Editor/SQL dùng role `postgres` nên trigger (`current_user` không phải `anon/authenticated`) cho phép đổi `status` nhưng **không ghi nhật ký**. Quy trình khuyến nghị: duyệt qua `admin_set_review_status`/`admin_delete_review`. Muốn ghi nhật ký mọi đường → trigger log (backlog, cần migration).
- **F-12/13/14/15** vệ sinh công cụ & tài liệu, đã sửa (xem FIX-LOG). F-11 xem F-17.

### 3.3 INFO
- Rollback phase 0.1 (`…review_rbac.down.sql`) **trả lại** quyền tự xoá và các quyền mặc định rộng của `anon/authenticated` – đúng yêu cầu "về trạng thái trước", nhưng nghĩa là rollback làm yếu bảo mật có chủ đích.
- Frontend (`assets/gear/reviews.js` dòng ~120–122, ~232) còn nút "Xóa đánh giá" sẽ lỗi 403 ở chế độ live (không sửa theo giới hạn). **→ Đã xử lý ở Phase 1: nút và `store.remove` đã gỡ.** Frontend cũng lưu phiên trong `localStorage` và dùng luồng implicit (token trên URL fragment) – ngoài phạm vi audit này; nên cân nhắc PKCE ở giai đoạn Frontend.
- `tests/migrations.sha256` chỉ bảo vệ baseline; sau khi Phase 0.1 lên DEV hãy thêm checksum của nó.
- Một số "lỗi" mà mình thử rồi **loại**: `ALTER ROLE authenticated SET …` thành công và `SET ROLE anon↔authenticated` được phép trong cùng phiên – đó là ngữ nghĩa chuẩn của PostgreSQL (role được đổi mặc định của chính nó; `SET ROLE` kiểm theo `session_user`), không phải leo thang: ranh giới thật là client không chạy được SQL tuỳ ý, chỉ gọi REST/RPC đã qua GRANT + RLS + kiểm tra trong hàm.

## 4. Trả lời checklist của bạn

**A. Database**
- *Migration chạy đúng thứ tự?* **Có.** Hai phiên bản tăng dần, duy nhất; migration 2 phụ thuộc baseline; chạy riêng migration 2 trên DB rỗng thất bại sạch và **không để lại gì** khi chạy trong một transaction (mô phỏng bằng `psql -1`; việc CLI bọc mỗi migration trong một transaction là hành vi mình biết nhưng **chưa kiểm chứng ở đây**) – runner bước 8. (E1)
- *Chạy lặp lại được?* **Có.** Cả hai migration chạy ×2 không lỗi, cả trên DB rỗng và DB có dữ liệu; `schema.sql` chạy ×2 cũng vậy. (E1)
- *`schema.sql` khớp baseline + migrations?* **Có**, chứng minh bằng so sánh `pg_dump -s` (+ trigger trên `auth.users`, ACL đã sắp xếp) giữa: (baseline→migration 2), (`schema.sql` cài mới ×2), (baseline→`schema.sql` nâng cấp) – giống hệt. (E1)
- *Nguy cơ mất dữ liệu?* Migration 2 **không** xoá/sửa dữ liệu: md5 của `reviews`+`profiles` (4 dòng + 4 hồ sơ seed) không đổi sau migration, và sau mọi test. Rủi ro còn lại nằm ở **rollback** (có chốt xác nhận) và `on delete cascade` từ `auth.users` (xoá tài khoản ⇒ xoá review/quyền admin của họ – có chủ đích). Rollback baseline khi RBAC còn **thất bại an toàn** (`cannot drop table reviews because other objects depend on it`) và dữ liệu nguyên vẹn.

**B. Security** (E1; chi tiết trong `01_review_rbac` T1–T8 và `02_audit_regression` R1–R7)
- *RLS bật trên mọi bảng public?* **Có** (4/4: `profiles`, `reviews`, `admin_roles`, `review_moderation_log`); test T8 FAIL nếu thêm bảng mới chưa được rà soát. Không policy nào dùng `true`; không policy DELETE/ALL.
- *`anon` đọc được dữ liệu riêng tư?* **Không.** `anon` không có quyền bảng nào ngoài `SELECT reviews_public`; đọc `reviews`/`profiles`/`admin_roles`/nhật ký/`auth.users` → `42501`; không ghi được cả vào view.
- *Thành viên tự cấp Admin?* **Không.** `admin_roles` không có GRANT cho API và không có policy (hai lớp; test nới GRANT tạm thời vẫn bị RLS chặn). Giả mạo qua `user_metadata`, claim `is_admin`, `app_metadata`, `role=service_role` đều không nâng quyền (`is_admin()` chỉ dựa `admin_roles` + `auth.uid()`).
- *Sửa `status/is_demo/user_id` trái phép?* **Không.** Quyền theo cột chỉ cho `rating,title,content`; thử cả upsert `ON CONFLICT DO UPDATE SET status/is_demo/user_id/created_at` → `42501`; nếu GRANT bị nới nhầm, trigger vẫn ép `pending`/`is_demo=false`/giữ `user_id`.
- *Admin RPC kiểm quyền phía server?* **Có**, `is_admin()` là câu lệnh đầu tiên; không có "oracle" (id tồn tại hay không → cùng lỗi `42501 forbidden`); `anon` không có EXECUTE.
- *`SECURITY DEFINER` có `search_path` an toàn?* `is_admin`, `admin_set_review_status`, `admin_delete_review`: **có** (`public, pg_temp`, thử bằng bảng tạm trùng tên và đổi `search_path` → không bị lừa). `handle_new_user`, `sync_verified`: ghim `public`, không `pg_temp` cuối (LOW, F-09; đã tham chiếu bảng có tiền tố schema nên không khai thác được).
- *GRANT có cấp quá quyền?* Với `anon`/`authenticated`: **không** sau migration 2 (T8 liệt kê từng quyền, kể cả theo cột). `service_role` giữ quyền mặc định (bỏ qua RLS, không bao giờ để lộ ra Frontend). **Lưu ý:** trước khi áp dụng migration 2 (tức trạng thái DEV hiện tại – baseline), `anon`/`authenticated` có `ALL` theo mặc định Supabase và chỉ nhờ RLS+trigger mới an toàn; migration 2 siết lại.
- *`reviews_public` có lộ thông tin nhạy cảm?* Không có email; có `user_id` (LOW, F-08), `display_name`, `avatar_url` do người dùng tự khai (F-06), `verified`. Chỉ trả `approved` & `is_demo=false` (T2 kiểm bằng join với bảng gốc).

**C. Review**
- Khách chỉ đọc approved & không demo ✔ · Thành viên chỉ gửi/xem/sửa của mình ✔ (kể cả upsert đúng như Frontend) · Không tự xoá ✔ (`42501`; và RLS chặn nếu GRANT bị nới) · Không tự duyệt ✔ (sửa nội dung ⇒ về `pending`) · Admin duyệt/từ chối/xoá ✔ · Ghi nhật ký ✔ **qua hai hàm `admin_*`** (kèm snapshot khi xoá); **không** ghi khi dùng Table Editor/SQL (F-10).

**D. Rollback**
- *Đúng thứ tự?* Phải RBAC rồi baseline; làm sai thứ tự thất bại an toàn (đã chứng minh). *Khôi phục trạng thái trước?* **Có**: sau `…review_rbac.down.sql`, `pg_dump` (cấu trúc, quyền, policy, hàm, trigger) **giống hệt** trạng thái baseline; dữ liệu nguyên vẹn; chạy rollback lần 2 vẫn an toàn; áp dụng lại + test lại đạt. *Chốt chặn?* Có (`app.allow_destructive_rollback`, bị chặn khi thiếu – đã thử cho cả hai file). Hạn chế: chốt này là dấu hiệu ý định, không phân biệt được DEV với production (database Supabase đều tên `postgres`) – hãy luôn kiểm tra đang đứng ở project nào.

**E. Compatibility** – xem mục 5.

## 5. Báo cáo test (đã chạy gì, ở đâu, kết quả)

### 5.1 Đã chạy – E1 (PostgreSQL 16.16 thuần + stub)
| Test | Kết quả |
|---|---|
| `run-local-tests.sh` bước 1–11 (checksum; baseline ×2 + test 00; RBAC ×2 + test 01/02; test trên DB **có dữ liệu** + admin + nhật ký và hash không đổi; `schema.sql` ≡ migrations (mới/nâng cấp); rollback RBAC (chặn → về đúng baseline → lặp lại → up lại); rollback sai thứ tự thất bại an toàn; migration nguyên tử; rollback đúng thứ tự dọn sạch; test chỉ-Postgres-thuần; đề xuất `proposed/` + rollback) | **TẤT CẢ ĐẠT** |
| Đột biến test 01 (14 cách làm yếu DB, trên DB có dữ liệu) | **14/14 bị bắt**; bản gốc đạt |
| Đột biến test 02 (6 cách) | 5/6 bị bắt; "cấp EXECUTE hàm admin cho anon" không bắt được bằng hành vi (hàm tự từ chối bằng `42501`), nhưng **bị bắt bởi test 01 T8** (đột biến #11) |
| Đột biến đề xuất `proposed/` (nới regex avatar) | Bị test 03 bắt |
| `tools/local-pg/local_only_escalation.test.sql` (phiên `authenticator → authenticated`: `SET ROLE postgres` bị từ chối, không tạo được object trong `public`, không đọc `auth.users`/`pg_authid`; trigger đăng ký chạy được khi người kích hoạt không có EXECUTE) | Đạt |
| Chốt chặn: stub (2 kiểu từ chối), runner (5 kiểu từ chối), placeholder tệp cũ | Đạt |
| `check-no-secrets.sh` bản vòng 1 (8 loại + `.md` + `--history`) | **Bị thay thế**: kết quả "đạt" ở vòng 1 không còn giá trị vì bản đó có lỗi F-17. Xem mục 8 cho kết quả của bản mới |
| `backup-and-tag.sh` bản vòng 1 | **Bị thay thế** bởi bản có quét bí mật (mục 8) |
| `preflight_dev.sql` trên 4 trạng thái (baseline / đã có RBAC / DB rỗng / thiếu policy); không có câu lệnh ghi | Đạt (3 trạng thái sai đều báo KHÔNG ĐẠT) |
| Thí nghiệm tấn công ad hoc (upsert, `SET ROLE`, oracle RPC, tạo object, đọc `auth.users`/`pg_authid`, đổi `search_path`, siêu dữ liệu đăng ký độc hại) | Kết quả ở F-06, F-09, mục 3.3 |
| Test 00 trên DB có dữ liệu | Đạt. *Đột biến của test 00 làm ở Phase 0 chưa chạy lại sau khi sửa cho không phụ thuộc dữ liệu.* |

### 5.2 Đã chạy – E2 (Supabase CLI 3.5.0, chỉ trợ giúp/offline)
`--version`; `db push --help`, `migration list --help`, `test db --help`, `link --help`, `projects list --help`; `test db` ở chế độ local (không có Docker → "failed to connect… 127.0.0.1:54322", xác nhận đích mặc định là local). **Không** login/link/đẩy gì.

### 5.3 CHƯA chạy / KHÔNG có bằng chứng
- **Bất kỳ test nào trên Supabase thật (DEV hay production).** Gồm: `01`/`02` trong SQL Editor; `supabase db push`; Advisor; PostgREST/GoTrue/Realtime/Storage; Edge Functions.
- Hành vi thật của: transaction trong SQL Editor khi test dừng giữa chừng; quyền `TEMP` của `authenticated` (test R5 dựng bảng tạm – nếu Supabase đã thu hồi, R5 sẽ báo "không tạo được bảng tạm" ở bước dựng, không phải lỗ hổng); cột bắt buộc của `auth.users` thật (fixture chỉ chèn `id, email, email_confirmed_at, raw_user_meta_data`); đúng ACL mặc định mà project DEV đang có.
- Cấu hình Auth/Dashboard (F-07), `config.toml`, hành vi CLI phiên bản của bạn, Windows/Git Bash, việc `supabase test db` thật sự quét `supabase/tests/`.
- Frontend chạy thật với backend (chưa nối).

### 5.4 Tương thích Supabase – phân loại bằng chứng
| Tính năng dùng | Bằng chứng |
|---|---|
| GRANT theo cột, RLS, `SECURITY DEFINER … set search_path`, `generated always as identity`, `gen_random_uuid()`, `auth.uid()`/`auth.role()` | Chạy trên PG16 thuần; là tính năng chuẩn Postgres/Supabase – **chưa chạy trên Supabase** |
| Trigger trên `auth.users` | Mẫu được Supabase hướng dẫn; **baseline có trigger này đã được bạn triển khai lên DEV** (là dữ kiện bạn cung cấp, mình không kiểm tra) |
| Khác biệt "role thật" (`current_user` = `anon`/`authenticated`/`service_role`/`postgres`) mà trigger mới dùng | Mô hình PostgREST chuẩn; đã mô phỏng `authenticator → authenticated`; **chưa thử PostgREST thật** |
| `REVOKE` chỉ gỡ được quyền do chính người chạy migration cấp | Migration chạy bằng `postgres`, trùng chủ sở hữu đối tượng; mặc định ACL của Supabase do `postgres` cấp – **cần xác nhận bằng preflight/test T8 trên DEV** |
| Advisor có thể hiện: Security Definer View (`reviews_public`); RLS bật không policy (`admin_roles`, nhật ký – có chủ đích); hàm `SECURITY DEFINER` gọi được bởi `authenticated` (`is_admin`, `admin_*` – có chủ đích, tự kiểm quyền); `search_path` mutable (`enforce_review_rules`) | Dự đoán, **chưa chạy Advisor** |

## 6. Việc cần làm sau (backlog, không chặn triển khai DEV)
F-06 (duyệt/đưa vào đề xuất `proposed/`), F-08/F-09/F-10 (một migration "hardening" gộp: ghim `search_path`, trigger nhật ký mọi đường, cân nhắc gỡ `user_id` khỏi view + chỉnh Frontend), sửa Frontend (nút xoá review; cân nhắc PKCE), thêm checksum migration 2 vào `migrations.sha256` sau khi deploy, thêm test Realtime/Storage khi có.

## 7. Checklist trước khi triển khai Phase 0.1 lên DEV (bắt buộc)
1. **Gộp gói**: giải nén theo thứ tự Phase 0 → 0.1 → 0.2 vào gốc repo. `git status`: chỉ thấy file mới/đã liệt kê trong `PHASE-0.2-FIX-LOG.md`. Xoá `supabase/tests/_stub_supabase_auth.sql` (placeholder) nếu muốn.
2. `sh tools/check-no-secrets.sh --history` → phải in `RESULT: PASS` và thoát mã **0** (mã 1 = FAIL thấy bí mật; mã 2 = LỖI SCANNER, quét không hoàn tất – **cả hai đều dừng**). Rồi `sh tools/tests/verify-phase02-package.sh` → không có `[FAIL]`.
3. **Line endings (Windows)**: sau khi có `.gitattributes`, chạy `git add --renormalize supabase tools` rồi `sha256sum -c supabase/tests/migrations.sha256` (Git Bash) → OK. Nếu sai: tệp `.sql` đang là CRLF – chuyển lại LF.
4. **Backup + tag**: `sh tools/backup-and-tag.sh` (tự quét bí mật cả lịch sử trước, và **dừng** nếu FAIL/lỗi). Lưu ý: `.bundle`/`.git` trong backup chứa toàn bộ lịch sử – cất như tài liệu nhạy cảm, không upload công khai. Ghi lại số dòng `reviews`/`profiles` trên DEV.
5. **Kiểm tra CLI & đích**: `supabase --version`; `supabase db push --help` (xem cờ `--remote`/`--linked`); `supabase projects list` (đối chiếu `<DEV_REF>` **và tên** project; chắc chắn không phải production).
6. **Preflight (chỉ đọc)**: dán `supabase/tests/preflight_dev.sql` vào SQL Editor của DEV → phải `PREFLIGHT ĐẠT`. Không đạt → dừng.
7. `supabase migration list --remote=<DEV_REF>` (hoặc cờ tương đương) → baseline `20261209000000` có trong lịch sử hoặc preflight ghi nhận baseline đã chạy bằng SQL Editor.
8. **Cấu hình Auth của DEV** (F-07): Confirm email bật; Anonymous sign-ins tắt; Redirect URLs chỉ đúng origin; cân nhắc CAPTCHA.
9. `supabase db push --remote=<DEV_REF> --dry-run` → **chỉ** được liệt kê `20261209120000_review_rbac.sql`. Khác đi → dừng.
10. `supabase db push --remote=<DEV_REF>` (xác nhận đúng project khi CLI hỏi).
11. Đếm lại số dòng (phải bằng bước 4); dán `01_review_rbac.test.sql` rồi `02_audit_regression.test.sql` → mỗi tệp in `OK – …`. Lỗi giữa chừng → `rollback;`. **Gửi mình nguyên văn kết quả/lỗi.**
12. Cấp admin đầu tiên (SQL ở `PHASE-0.1.md` mục 5), kiểm tay: thành viên không xoá/duyệt được; admin dùng được `admin_*`; xem Advisor trong Dashboard và đối chiếu danh sách dự đoán ở mục 5.4.
13. Thêm checksum migration 2 vào `supabase/tests/migrations.sha256`; commit.
14. ~~Chưa bật chế độ live của Reviews trên website cho tới khi Frontend xử lý nút "Xóa đánh giá".~~ **Đã xử lý ở Phase 1** (nút đã gỡ; DEMO không còn là mặc định). Chế độ live vẫn cần cấu hình Supabase + kiểm tra với tài khoản thật (NOT VERIFIED).
15. Quyết định về F-06 (đề xuất `proposed/`) – nên làm sau khi bước 11 đạt, đừng gộp vào cùng lần triển khai.

Nếu bất kỳ bước 2, 3, 5, 6, 9, 11 thất bại: **NOT READY** – dừng và báo lại.

## 8. Vòng audit thứ hai (FINAL): sửa scanner, backup, test, line endings

### 8.1 Đã sửa
| ID | Sửa | Tệp |
|---|---|---|
| F-17 | **Một bộ mẫu dùng chung** cho cây làm việc và lịch sử: token (`sb_secret_`, `sbp_`, Anthropic, GitHub, AWS, private key), gán `service_role_key`/`db_password`/`database_password`, URI PostgreSQL có mật khẩu, JWT có payload `service_role` (giải mã trong biến, không in). **Fail-closed**: thiếu `git/grep/base64`, không phải repo git, `git rev-list`/`--count`/`grep`/`ls-files`/`log` lỗi, `rev-list` trả rỗng dù có commit, hoặc quét chưa đủ `N/N` commit ⇒ **ERROR**. **Mã thoát riêng**: `0` PASS, `1` FAIL, `2` ERROR. In `commit:đường-dẫn` + nhãn loại, **không in giá trị** (dùng `git grep -l`). Quét cả mọi nhánh/tag (`rev-list --all`) và `.env` từng được commit. Tôn trọng `.gitignore` (dùng `git grep --untracked --exclude-standard`) nên `.env` cục bộ bị ignore không chặn backup | `tools/check-no-secrets.sh` |
| F-18 | Quét **cây + toàn bộ lịch sử** trước mọi thao tác; FAIL hoặc ERROR ⇒ dừng **trước khi** tạo tag/backup/bundle; cảnh báo rõ rằng `.bundle` và `.git` trong `.tar.gz` chứa toàn bộ lịch sử và **không** phải bản sạch secrets; không rewrite/xoá commit; giữ nguyên cơ chế cũ (tag trước, backup sau, tự gỡ tag nếu backup lỗi, loại `.env*` và `supabase/.temp`) | `tools/backup-and-tag.sh` |
| F-19 | Bộ test cô lập (repo git tạm, secret giả ghép lúc chạy, không đụng repo chính): `tools/tests/test-check-no-secrets.sh`, `tools/tests/test-backup-and-tag.sh` | mới |
| F-20 | `tools/tests/test-line-endings.sh` (mô phỏng `core.autocrlf=true` + đối chứng không có `.gitattributes` + `git add --renormalize`), `tools/tests/verify-phase02-package.sh` (kiểm toàn vẹn gói), `supabase/tests/frozen-files.sha256` (khoá 5 tệp DB). `.gitattributes` **giữ nguyên** (đã đúng: `*.sh`, `*.sql`, `*.sha256` ⇒ LF) | mới |

### 8.2 Kết quả test của vòng 2 (E1: Linux, git cục bộ; không cần database trừ khi ghi chú)
| Test | Kết quả |
|---|---|
| `sh -n` + `bash -n` cho 7 script | **PASS** |
| `tools/tests/test-check-no-secrets.sh` (chạy bằng `sh` = dash) | **PASS 52/52** |
| cùng bộ test, scanner chạy bằng `bash` | **PASS 52/52** |
| – Secret trong **cây làm việc** (12 loại: sb_secret, sbp, Anthropic, GitHub ghp + fine-grained, AWS, private key, `SUPABASE_SERVICE_ROLE_KEY=`, `DB_PASSWORD=`, `database_password` JSON, URI postgres có mật khẩu, JWT service_role) | FAIL đúng (mã 1), nêu đúng tệp, không in giá trị |
| – Secret ở **commit cũ đã xoá** khỏi cây (12 loại) | quét cây PASS, `--history` FAIL (mã 1) nêu **commit hash + đường dẫn**, không in giá trị |
| – Secret chỉ ở nhánh/tag khác; JWT anon (chỉ WARN); `.env.example`; `.env` bị ignore; `.env` được theo dõi / từng commit | đúng như thiết kế |
| – Repo sạch; repo chưa có commit; tham số sai | PASS (0) / PASS (0) / ERROR (2) |
| – **Git lỗi ⇒ ERROR (2), không bao giờ PASS**: `rev-list` lỗi; `rev-list` rỗng im lặng; `--count` trả rác; `git grep` lỗi (history); `git grep` lỗi (cây); `git grep` lỗi đúng lúc quét commit; `git log` lỗi; `git ls-files` lỗi; `base64` hỏng; không phải repo git | **11/11 đúng** |
| – Scanner chỉ đọc; repo chính không đổi | **PASS** |
| Đột biến scanner (8 lỗi cố ý: history bỏ qua gán secret; bỏ qua JWT; `rev-list` fail-open; in giá trị; bỏ lỗi `git grep`; ERROR thoát 0; không nhận JWT service_role; quét dở vẫn qua) | **8/8 bị bộ test bắt** |
| `tools/tests/test-backup-and-tag.sh` | **PASS 24/24** (repo sạch tạo tag + tar + bundle + sha256 + cảnh báo; secret trong history/cây/scanner lỗi/thiếu scanner ⇒ dừng, **không** tạo tag/backup/bundle; tag trùng ⇒ dừng; HEAD không đổi) |
| Đột biến backup (bỏ quét; bỏ qua lỗi scanner; bỏ qua FAIL; bỏ cảnh báo) | **4/4 bị bắt** |
| `tools/tests/test-line-endings.sh` | **PASS 26/26**, 1 **NOT RUN** (Windows thật). Mô phỏng Windows: blob và checkout đều LF; **checksum baseline không đổi** và baseline giống bản gốc từng byte; đối chứng không có `.gitattributes` ⇒ CRLF + checksum sai (xác nhận nguy cơ có thật); `--renormalize` chuẩn hoá được |
| `supabase/tests/run-local-tests.sh` (11 bước, PostgreSQL 16.16 + stub) | **TẤT CẢ ĐẠT** (cả 5 tệp DB đóng băng khớp checksum) |
| `git diff --check` trên toàn bộ tệp của package | **PASS** (không lỗi khoảng trắng) |
| `tools/tests/verify-phase02-package.sh` trên repo thật (bản gốc của bạn + package) | **0 FAIL**; Frontend/dữ liệu/build không đổi; `proposed/` không lọt vào `migrations/` |

### 8.3 NOT RUN (không được coi là PASS)
- **Git Bash / Windows thật** (scripts, `.gitattributes`, checksum trên máy Windows của bạn).
- **Bất kỳ test nào trên Supabase thật** (preflight, `01`/`02` trong SQL Editor, `db push`, Advisor).
- `supabase/config.toml` (không có trong repo được audit) – đặc biệt `[db.migrations] schema_paths`; việc CLI thật sự bỏ qua `supabase/proposed/` (dựa trên tài liệu CLI).
- `run-local-tests.sh` chạy bằng `bash` (đã chạy bằng `sh`); đột biến của test `00` sau khi sửa cho độc lập dữ liệu.

### 8.4 Rủi ro còn tồn tại
1. **Quét bí mật là heuristic theo mẫu đã biết**: PASS không có nghĩa tuyệt đối sạch (bí mật dạng lạ, đã mã hoá/base64, nằm trong ảnh/nhị phân, hoặc trong `_assets/` bị loại có chủ đích). Nếu từng lộ khoá thật, hãy **thu hồi/xoay khoá** thay vì chỉ dựa vào quét.
2. `.bundle` và `.git` trong backup chứa toàn bộ lịch sử – dù quét PASS vẫn là dữ liệu nhạy cảm.
3. Quét lịch sử chạy 4 `git grep` cho mỗi commit: repo lớn nhiều commit sẽ chậm.
4. Windows/Git Bash chưa kiểm chứng thật; CLI/Auth/Dashboard chưa kiểm chứng; mọi rủi ro ở mục 3 còn mở (F-06 đề xuất chưa triển khai; F-07 cấu hình Auth; F-08…F-10 LOW).
5. `frozen-files.sha256` khoá cả `schema.sql`: khi chủ ý thêm migration (và cập nhật `schema.sql`) phải cập nhật tệp này trong cùng commit, nếu không runner/verify sẽ FAIL (đúng thiết kế).
