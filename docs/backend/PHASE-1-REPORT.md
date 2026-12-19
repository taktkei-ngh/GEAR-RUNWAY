# Phase 1 – Stabilize & Security: báo cáo

Ngày: 2026-12-11 · **Trạng thái: ĐÃ CÀI ĐẶT – CHƯA XÁC MINH (NOT VERIFIED), KHÔNG tuyên bố COMPLETE.** Lý do: một số tiêu chí chỉ chứng minh được trên Supabase DEV / trình duyệt thật / tài khoản member-admin thật (mục 5, 6).

> **Nguồn thông tin về triển khai.** Việc baseline và RBAC đã áp dụng lên DEV, `supabase migration list --remote` khớp và `supabase db push --dry-run --remote` báo up to date là **kết quả do chủ dự án cung cấp** trong yêu cầu Phase 1. Claude **không** kết nối Supabase và **không** tự xác minh remote.
> **Phạm vi môi trường.** Mọi test dưới đây chạy trong sandbox của Claude: Node 22 (không DOM thật) và PostgreSQL 16.16 cục bộ dùng một lần. **Không** có trình duyệt thật, **không** có Supabase, **không** có tài khoản thật.

## A. Files changed
Phân biệt: (1) thay đổi **có từ trước** trong repo bạn gửi: `.gitignore`, `chay-website.bat` (chỉ khác CRLF/LF – không đụng); (2) các gói Phase 0/0.1/0.2 (chưa commit trong bản mình có – untracked + `supabase/schema.sql`); (3) **Phase 1 (bảng dưới)**. Mình không revert/ghi đè (1) và (2).

| Tệp | Loại | Lý do |
|---|---|---|
| `assets/gear/reviews.js` | **sửa (Frontend duy nhất)** | P0.1 + P0.2: gỡ DEMO mặc định; DEMO chỉ localhost + `?reviews-demo=1`; từ chối khoá bí mật; timeout 15s; lỗi API rõ ràng; gỡ DELETE/nút xoá; dọn dữ liệu DEMO còn sót; không báo thành công giả |
| `tools/tests/reviews/{dom-stub.js, harness.js, reviews.test.js}` | mới | 34 test chạy nguyên văn `reviews.js` trong Node (không gói ngoài) |
| `tools/tests/verify-phase02-package.sh` | sửa | `reviews.js` là tệp Frontend duy nhất được phép đổi; thêm `node --check`/`node --test` |
| `supabase/proposed/20261210000000_profile_input_hardening.sql` | sửa (đề xuất) | v2: bỏ ký tự bidi/zero-width/C1, chuẩn hoá khoảng trắng |
| `supabase/proposed/03_profile_input_hardening.test.sql` | sửa | 31 assertion, 19 tài khoản giả (trong transaction, ROLLBACK) |
| `supabase/proposed/README.md` | sửa | trạng thái v2 + quyết định cần chủ dự án |
| `supabase/tests/02_audit_regression.test.sql` | sửa | thêm R8: nhật ký kiểm duyệt và snapshot xoá chính xác (P0.4) |
| `supabase/README.md` | sửa | trạng thái triển khai (nguồn: chủ dự án), mục đích 2 tệp checksum, mục Reviews Frontend |
| `docs/backend/PHASE-0.1.md`, `PHASE-0.2-AUDIT.md`, `PHASE-0.2-FIX-LOG.md` | sửa | P0.5: bỏ mâu thuẫn (banner trạng thái; đánh dấu phần lịch sử; nút xoá đã xử lý) |
| `docs/backend/PHASE-1-REPORT.md`, `PHASE-1-PROFILE-HARDENING-REVIEW.md` | mới | báo cáo này + đánh giá P0.3 |

**Không đổi (đã kiểm bằng `git diff HEAD` và SHA-256 với bản gốc bạn gửi):** `index.html` và mọi trang HTML, `assets/gear/{gear.js, fx.js, fx.css, gear.css, announce.js, advisor*.js}`, `data/catalog.json`, `tools/build*.py`; 2 migration, 2 rollback, `schema.sql`, `migrations.sha256`, `frozen-files.sha256`, test `00`/`01`.

## B. Security fixes
| # | Vấn đề (nguyên nhân gốc trong source) | Xử lý |
|---|---|---|
| P0.1 | `var DEMO = !/[?&]reviews-live=1/.test(location.search)` ⇒ **mọi trang production mặc định ở chế độ DEMO**; 40 review giả (`demoSeed`) hiện như khách thật, không có nhãn; có nút "Đăng nhập thử (DEMO)"; comment đầu tệp nói khác code | `DEMO = IS_DEV && /[?&]reviews-demo=1/`, với `IS_DEV` = host đúng bằng `localhost`/`127.0.0.1`/`[::1]`. Production không thể vào DEMO bằng query, cấu hình hay lỗi API. Review giả gắn nhãn "(DEMO)", cảnh báo console. Chưa cấu hình ⇒ trạng thái rỗng "Chưa có đánh giá nào được hiển thị." + hộp thoại "Tính năng đang được thiết lập". Dọn `gear-demo-reviews-v3` và phiên token `demo` còn trong trình duyệt khách cũ |
| P0.1+ | Cấu hình có thể bị đặt nhầm khoá bí mật | `isSecretKey`: JWT `service_role` hoặc `sb_secret_…` ⇒ coi như chưa cấu hình + `console.error`. URL phải `https://` (cho `http://localhost` chỉ ở dev) |
| P0.2 | `store.remove` gửi `DELETE /rest/v1/reviews?user_id=eq…` (RBAC không cho) + nút "Xóa đánh giá" | Gỡ cả hai; **không** cấp lại quyền DELETE; thêm ghi chú "Cần gỡ đánh giá? Vui lòng liên hệ cửa hàng." (không quảng cáo chức năng xoá). Ghi duy nhất của thành viên: `POST …/reviews?on_conflict=user_id` với `rating/title/content` |
| P0.2 | Lỗi API hiển thị thô; không timeout; có thể báo thành công khi server không trả hàng nào | `humanize()`: 401/`PGRST301`/JWT hết hạn ⇒ xoá phiên + yêu cầu đăng nhập lại; 403/`42501` ⇒ không có quyền; 400 `rate_limited` ⇒ đợi 30 giây; `23514`/400 ⇒ nội dung chưa hợp lệ; 429; 5xx; mất kết nối/timeout ⇒ "chưa được gửi". Timeout 15s (AbortController). 2xx nhưng không có hàng trả về ⇒ **không** báo thành công. Lỗi OAuth/xác thực token ⇒ thông báo (trước đây im lặng) |
| P0.2 | Admin moderation | **Không có giao diện admin trong repo** (đã tìm toàn bộ `assets/gear`). Giao diện thành viên không có đường ghi nào khác ngoài upsert. Moderation hiện chỉ khả thi bằng RPC `admin_set_review_status`/`admin_delete_review` (SQL Editor hoặc một dashboard tương lai) – **chưa có UI để "dùng RPC"**; xem mục F |

## C. Tests
Lệnh chạy từ gốc repo. Môi trường: **E-Node** = Node 22, DOM giả; **E-PG** = PostgreSQL 16.16 cục bộ + stub Supabase Auth.

| Test | Lệnh | Kết quả |
|---|---|---|
| Cú pháp JS | `node --check assets/gear/reviews.js` và 3 tệp test | **PASS** |
| Reviews (7 kịch bản bắt buộc + RBAC + lỗi API + tĩnh) – E-Node | `node --test tools/tests/reviews/reviews.test.js` | **PASS 34/34** |
| – cùng bộ test chạy với `reviews.js` **gốc** (trước Phase 1) | `REVIEWS_JS=<bản gốc> node --test …` | **31 FAIL / 3 PASS** (chứng minh test bắt đúng lỗi) |
| – đột biến `reviews.js` mới (DEMO mặc định, query bật DEMO, host lỏng, cho khoá bí mật, bỏ dọn DEMO, bỏ timeout, thành công giả, DELETE quay lại, không xoá phiên khi 401, rơi về DEMO khi lỗi, gửi `status`, mất thông báo 403, bỏ nhãn DEMO, im lặng lỗi OAuth, nút xoá quay lại) | 15 phiên bản đột biến | **15/15 bị bắt** |
| RBAC/moderation – E-PG | `run-local-tests.sh` bước 3–4 (01: 124 assertion; 02: 55 assertion gồm R8 mới) | **PASS**, cả trên DB sạch lẫn DB có dữ liệu + admin + nhật ký; dữ liệu không đổi (hash) |
| – đột biến RPC cho R8 (ghi sai `previous_status`; snapshot lộ `user_id`; xoá không snapshot; xoá không ghi log) | | **4/4 bị bắt** (đột biến thứ 5 "ghi log khi lỗi" **không quan sát được** vì `RAISE` rollback cùng transaction – đã ghi nhận, không tính) |
| Đề xuất profile v2 – E-PG | `run-local-tests.sh` bước 11 + 10 đột biến | **PASS**, **10/10 bị bắt**; rollback về đúng trạng thái trước |
| Toàn bộ pipeline DB – E-PG | `DATABASE_URL=… ALLOW_SCRATCH=1 sh supabase/tests/run-local-tests.sh` | **PASS – "TẤT CẢ ĐẠT"** (11 bước) |
| Secret scanner | `sh tools/check-no-secrets.sh --history` | **PASS** (exit 0, 2/2 commit) |
| Test scanner / backup / line endings | `sh tools/tests/test-*.sh` | **PASS 52/52 · 24/24 · 26/26** |
| `git diff --check` trên tệp của package | trong `verify-phase02-package.sh` | **PASS** |
| Checksum | `sha256sum -c tests/migrations.sha256` và `tests/frozen-files.sha256` | **PASS** |
| Bảo toàn Frontend | `git diff HEAD` + SHA-256 | **PASS** (chỉ `reviews.js` khác) |
| Tổng hợp | `sh tools/tests/verify-phase02-package.sh` | **21 PASS, 0 FAIL, 4 NOT RUN** |
| **NOT RUN** | Git Bash/Windows thật · `supabase/config.toml` · xác nhận CLI bỏ qua `supabase/proposed/` | – |
| **NOT VERIFIED** | Trình duyệt thật (bố cục Reviews, nút, toast); Supabase DEV thật (REST/PostgREST, `42501`/`401`/`403` thật, RLS qua HTTP); tài khoản member/admin thật; hành vi cache của GitHub Pages; Advisor | – |

**Phân loại bằng chứng RBAC (theo yêu cầu P0.4):** *test nguồn/tĩnh* = có (reviews.js không có DELETE/PATCH/PUT/`service_role`/`reviews-live`); *test PostgreSQL cục bộ* = có (bảng dưới); *test Supabase DEV thật* = **NOT RUN**; *test trình duyệt với member/admin thật* = **NOT RUN**. Vì vậy **không** tuyên bố RBAC "đã xác minh thực tế" trên Supabase.

| Yêu cầu P0.4 | Test PostgreSQL cục bộ phủ |
|---|---|
| Member không tự cấp admin | `01` T3 (insert/update/delete `admin_roles`), T6, T7c (kể cả khi GRANT bị nới); `02` R5 |
| Không đổi `status` | `01` T3 "TỰ DUYỆT", T7b; `02` R1 (upsert `DO UPDATE SET status`) |
| Không đổi `is_demo` | `01` T3, T7b; `02` R1 |
| Không sửa review người khác | `01` T3; `02` R2 (subquery/`UPDATE…FROM`/`FOR UPDATE`) |
| Không DELETE trực tiếp | `01` T3 (`42501`), T7a (RLS chặn khi GRANT bị nới), T8; `02` R2 |
| Không giả mạo `service_role` | `01` T6 (claim `role=service_role`, `is_admin` giả, metadata giả) |
| Admin moderation chỉ qua RPC | `01` T5 (admin `UPDATE`/`DELETE` trực tiếp ⇒ `42501`); `02` R8 (admin không sửa/xoá nhật ký) |
| Nhật ký ghi chính xác | `01` T5; **`02` R8 mới**: chuỗi hành động đúng thứ tự, `previous_status`, `admin_id`, `author_id`, lần thất bại không để dòng log |
| Snapshot khi xoá phù hợp | **`02` R8 mới**: đúng 4 khoá (`rating,title,content,created_at`), đúng giá trị, không có email/user_id/tên/ảnh |

## D. Database
- **Không có migration nào được áp dụng, không tạo migration chính thức, không chạy SQL ghi lên Supabase** (Claude không kết nối Supabase).
- SQL chỉ chạy trên **PostgreSQL cục bộ dùng một lần** (`gr_scratch`, có guard từ chối Supabase) để test; toàn bộ test nằm trong transaction hoặc DB bị dựng lại.
- 2 migration đã triển khai, 2 rollback, `schema.sql`: **byte-by-byte không đổi** (`frozen-files.sha256` PASS). `migrations.sha256` **không sửa**; dòng checksum cho migration RBAC **chưa thêm** (chờ bạn xác nhận; thêm dòng mới không đổi dòng cũ).
- Đề xuất profile vẫn ở `supabase/proposed/` (không vào `migrations/`).

## E. Preserved files
Trang chủ (`index.html`), hero, suspended keyboard hero, animation (`fx.js`, `fx.css`, `gear.js`, `gear.css`), catalog (`data/catalog.json`), AI Advisor (`advisor*.js`), mọi trang HTML, theme/asset khác: **không đổi** (SHA-256 trùng bản gốc; `git diff HEAD` chỉ có `reviews.js`). Không chạy `build.py`. **Lưu ý hiển thị:** vì HTML đang nhúng cấu hình Supabase **rỗng**, khu vực Reviews trên trang chủ sẽ hiện trạng thái rỗng thay vì 40 review giả (đây là hành vi mong muốn của P0.1, nhưng là thay đổi nhìn thấy được; bố cục dùng nhánh "rỗng" có sẵn của chính `reviews.js`, chưa kiểm bằng mắt trong trình duyệt thật).

## F. Remaining blockers / việc cần chủ dự án quyết định hoặc xác minh
1. **Cấu hình Supabase cho Frontend**: HTML nhúng `window.GEAR.reviews` từ `data/catalog.json → store.reviews.{supabase_url, anon_key}` (hiện rỗng) qua `build.py`. Mình **không được chạy build** nên chưa thể bật chế độ live; bạn cần chọn cách đưa **anon key** vào (build hoặc sửa HTML có kiểm soát). HTML hiện lệch generator (2 trang dùng `?v=20261209-default40`, 48 trang `?v=20261208m`).
2. **Cache**: các trang gọi `reviews.js?v=…` với chuỗi `v` **không đổi**, nên trình duyệt/CDN có thể giữ bản cũ (còn DEMO) một thời gian. Cần bump `?v=` khi đưa lên (qua build/sửa HTML của bạn).
3. **Xác minh trên Supabase DEV + trình duyệt thật** với tài khoản member và admin thật: gửi/sửa review, thử `DELETE` bằng REST (phải bị `403`/`42501`), token hết hạn, mất mạng, hai RPC admin, nhật ký kiểm duyệt. (NOT VERIFIED.)
4. **Chưa có giao diện admin** để dùng `admin_set_review_status`/`admin_delete_review`; hiện chỉ gọi bằng SQL/RPC.
5. **Quyết định cho đề xuất hồ sơ** (host avatar, chính sách tên giả thương hiệu, làm sạch hồ sơ cũ, đồng bộ…): xem `PHASE-1-PROFILE-HARDENING-REVIEW.md` mục 6.
6. Thêm dòng checksum migration RBAC vào `migrations.sha256` khi bạn xác nhận.
7. Còn mở từ Phase 0.2: Windows/Git Bash (NOT RUN), cấu hình Auth DEV (Confirm email, Anonymous sign-ins, Redirect URLs), `supabase/config.toml`, F-08…F-10.
8. Chưa xác minh bố cục Reviews bằng mắt trong trình duyệt thật ở trạng thái rỗng/lỗi.

## Tiêu chí chấp nhận (mục 10 của yêu cầu)
| # | Tiêu chí | Trạng thái |
|---|---|---|
| 1 | Production không hiển thị review DEMO | **Đạt ở mức nguồn + mô phỏng Node**; NOT VERIFIED trong trình duyệt/production thật (cache, cấu hình HTML) |
| 2 | Không nút đăng nhập DEMO trên production | Như trên |
| 3 | Frontend Reviews tương thích RBAC | Đạt ở mức nguồn + mô phỏng; NOT VERIFIED với Supabase DEV thật |
| 4 | Thành viên không xoá được review bằng REST | Đạt ở mức PostgreSQL cục bộ (quyền + RLS) và frontend không có đường xoá; **NOT VERIFIED qua REST thật** |
| 5 | Admin moderation dùng RPC hiện có | RPC có và được test ở PostgreSQL; **không có UI admin** ⇒ chưa thể chứng minh luồng UI; NOT VERIFIED trên Supabase |
| 6 | Lỗi API được xử lý đúng | Đạt (34 test mô phỏng; 401/403/42501/429/5xx/timeout/mất mạng/2xx rỗng) |
| 7 | Profile hardening có đánh giá, test, rollback | Đạt (review + 31 assertion + 10/10 đột biến + rollback về đúng trạng thái); **chưa duyệt/chưa triển khai** |
| 8 | Migration và checksum frozen không đổi | Đạt (PASS) |
| 9 | Tài liệu không mâu thuẫn | Đạt, kèm lưu ý: các sự kiện triển khai là **lời chủ dự án**, không do Claude xác minh |
| 10 | Regression test liên quan chạy thành công | Đạt trong E-Node/E-PG |
**Kết luận: Phase 1 = IMPLEMENTED, NOT VERIFIED (chưa COMPLETE)** do tiêu chí 1–5 cần xác minh trên Supabase DEV/trình duyệt/tài khoản thật.

## G. Git status
Xem phần cuối của câu trả lời (không commit, không push). Phase 1 thay đổi tệp đã theo dõi duy nhất: `assets/gear/reviews.js`.
