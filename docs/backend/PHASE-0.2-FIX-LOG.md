# Phase 0.2 – Nhật ký sửa lỗi (FIX LOG)

> **Trạng thái triển khai (cập nhật Phase 1, 2026-12-11).** Theo thông tin **chủ dự án cung cấp** (không phải do Claude tự xác minh): baseline và migration RBAC `20261209120000_review_rbac` **đã được áp dụng lên Supabase DEV**; `supabase migration list --remote` từng cho thấy local/remote khớp; `supabase db push --dry-run --remote` từng báo "up to date". Claude **không** kết nối Supabase trong các phase này nên **không tự xác nhận được điều đó**, và chưa có bằng chứng test trên Supabase thật nào do Claude chạy (xem mục NOT VERIFIED trong `PHASE-1-REPORT.md`). Các đoạn bên dưới mô tả lúc "chưa triển khai" (hướng dẫn, checklist, kết luận READY) là **lịch sử** – đừng chạy lại như thể chưa áp dụng.

> Tài liệu có 2 vòng. **Vòng 1** (mục 1–6) là đợt audit đầu. **Vòng 2 – FINAL** (mục 7, cuối tệp) sửa các lỗi bạn phát hiện ở bản vòng 1 (scanner history, backup, test, line endings); nếu hai phần mâu thuẫn thì **mục 7 là bản đúng**.

Nguyên tắc: **không sửa** migration baseline, migration RBAC, rollback, `schema.sql`, Frontend, `build.py`, dữ liệu. Chỉ sửa công cụ kiểm thử, script, tài liệu, cấu hình repo. Thay đổi DB duy nhất được chuẩn bị là **đề xuất** nằm ngoài `migrations/` (không bao giờ được CLI áp dụng).

## 1. Chứng minh "không phá vỡ migration đã triển khai"
| Tệp | Trạng thái |
|---|---|
| `supabase/migrations/20261209000000_baseline_reviews.sql` | **Không đổi**; sha256 = sha256 của `schema.sql` gốc trong `git HEAD`; runner bước 1 kiểm `tests/migrations.sha256` |
| `supabase/migrations/20261209120000_review_rbac.sql` | **Không đổi** so với gói Phase 0.1 |
| `supabase/rollbacks/*.down.sql` (2 tệp) | **Không đổi** |
| `supabase/schema.sql` | **Không đổi** so với gói Phase 0.1 (runner bước 5 vẫn chứng minh ≡ migrations) |
| Mọi tệp Frontend/HTML/JS/CSS/ảnh, `data/catalog.json`, `tools/build*.py` | **Không đổi** (so sánh SHA-256 với bản gốc bạn gửi) |

## 2. Các sửa đã thực hiện
| ID | Sửa | Tệp | Bằng chứng |
|---|---|---|---|
| F-01 | Test 00/01 không còn giả định DB rỗng: mọi số đếm so với số đo ngay trước đó; lệnh dựng fixture chỉ chạm dòng fixture (`where user_id in …`); thêm hướng dẫn `rollback;` và câu lệnh dọn fixture | `supabase/tests/00_baseline_rls.test.sql`, `01_review_rbac.test.sql` | Bản cũ FAIL trên DB có 1 review thật; bản mới đạt trên DB trống **và** DB có dữ liệu + admin thật + nhật ký, hash dữ liệu không đổi sau test; 14/14 đột biến vẫn bị bắt (chạy trên DB có dữ liệu) |
| F-02 | Chuyển stub ra khỏi đường dẫn test của CLI, thêm 2 chốt chặn (role Supabase; tên DB phải chứa `scratch`); tệp cũ thành placeholder chỉ báo lỗi | `tools/local-pg/stub_supabase_auth.sql` (mới), `supabase/tests/_stub_supabase_auth.sql` (thay nội dung) | Thử: từ chối khi DB tên khác, từ chối khi có role `supabase_admin`, placeholder báo lỗi khi bị chạy |
| F-02 | Test chỉ-Postgres-thuần tách riêng (cần `SET SESSION AUTHORIZATION`) | `tools/local-pg/local_only_escalation.test.sql` (mới) | Đạt; chứng minh trigger đăng ký chạy khi người chèn không có EXECUTE |
| F-03 | Chốt chặn runner dựa trên truy vấn DB thật + kiểm URL | `supabase/tests/run-local-tests.sh` | 5 tình huống từ chối đã thử |
| F-03/F-D | Runner mở rộng: test trên DB có dữ liệu, rollback lần 2, rollback sai thứ tự phải thất bại an toàn, migration nguyên tử, đề xuất `proposed/` | như trên | 11 bước, **TẤT CẢ ĐẠT** |
| F-04 | Hướng dẫn CLI tường minh (`--remote=<DEV_REF>`, kiểm `--version`/`--help`, `migration list`, `--dry-run`) | `supabase/README.md`, `docs/backend/PHASE-0.1.md` | Đối chiếu `--help` của CLI 3.5.0 |
| F-05 | `.gitattributes`: `*.sh`, `*.sql`, `*.sha256` luôn LF | `.gitattributes` (mới) | Chưa thử trên Windows |
| F-11 | **(Bị thay thế ở Vòng 2 – bản này còn lỗi F-17)** Mở rộng quét: `sbp_`, `sk-ant-`, token GitHub, AWS, private key, quét `*.md`, tuỳ chọn `--history`; lỗi công cụ không bị coi là "sạch" | `tools/check-no-secrets.sh` | 8 loại + `.md` bị chặn; chuỗi vô hại qua; `--history` bắt bí mật đã commit rồi xoá |
| F-12 | **(Bổ sung ở Vòng 2 – F-18)** File nén backup loại `.env*` và `supabase/.temp` | `tools/backup-and-tag.sh` | Cài thử 3 tệp → không có trong file nén |
| F-13 | `supabase/.gitignore` (`.temp`, `.branches`, `.env*`) | `supabase/.gitignore` (mới) | `git check-ignore` trước đó: `.temp` không bị chặn |
| F-14 | Hướng dẫn xử lý khi test dừng giữa chừng + preflight chỉ đọc cho DEV | `supabase/tests/preflight_dev.sql` (mới), README, header test | Preflight thử trên 4 trạng thái; 0 câu lệnh ghi |
| F-15 | Sửa tài liệu lỗi thời | `docs/backend/PHASE-0.md`, `PHASE-0.1.md` | – |
| – | Bộ test hồi quy từ audit (upsert, oracle RPC, bảng nhạy cảm, hàm trigger, đổi `search_path`/bảng tạm) | `supabase/tests/02_audit_regression.test.sql` (mới) | Đạt; 5/6 đột biến bị bắt (đột biến còn lại bị test 01 T8 bắt) |

## 3. Đề xuất DB (CHƯA triển khai, không nằm trong `migrations/`)
- `supabase/proposed/20261210000000_profile_input_hardening.sql` + `.down.sql` + `03_profile_input_hardening.test.sql` + `README.md` – sửa F-06. Đã test trên E1: áp dụng ×2, test 03 đạt, 01/02 vẫn đạt, dữ liệu hiện có không đổi, rollback về đúng trạng thái trước (so `pg_dump`), 1 đột biến bị bắt. **Chưa chạy trên Supabase thật.** Muốn dùng: làm theo `proposed/README.md`, tách khỏi lần triển khai Phase 0.1.

## 4. Không sửa (có lý do)
| ID | Lý do |
|---|---|
| F-07 | Cấu hình Dashboard – mình không có quyền/không được kết nối; là mục checklist của bạn |
| F-08 | `reviews_public` công khai `user_id` và là view security-definer có chủ đích; đổi cần phối hợp Frontend |
| F-09 | Không khai thác được (bằng chứng R5, E4); sửa cần migration chỉ để làm sạch lint → chưa tạo migration (theo yêu cầu). Gộp vào migration hardening sau, cùng F-10 |
| F-10 | Cần trigger log (migration mới); hiện có quy trình dùng hai hàm `admin_*` |
| Nút "Xóa đánh giá" ở Frontend | Phase 0.2 cấm sửa Frontend; **đã xử lý ở Phase 1** (xem `PHASE-1-REPORT.md`) |

## 5. Danh sách tệp
**Tạo mới:** `.gitattributes` · `supabase/.gitignore` · `supabase/tests/02_audit_regression.test.sql` · `supabase/tests/preflight_dev.sql` · `supabase/proposed/{README.md, 20261210000000_profile_input_hardening.sql, 20261210000000_profile_input_hardening.down.sql, 03_profile_input_hardening.test.sql}` · `tools/local-pg/{stub_supabase_auth.sql, local_only_escalation.test.sql}` · `docs/backend/{PHASE-0.2-AUDIT.md, PHASE-0.2-FIX-LOG.md}`

**Sửa:** `supabase/tests/{00_baseline_rls.test.sql, 01_review_rbac.test.sql, run-local-tests.sh}` · `supabase/tests/_stub_supabase_auth.sql` (thành placeholder; có thể xoá) · `supabase/README.md` · `tools/{check-no-secrets.sh, backup-and-tag.sh}` · `docs/backend/{PHASE-0.md, PHASE-0.1.md}`

## 6. Cách kiểm tra lại
```sh
sh tools/check-no-secrets.sh --history
createdb gear_scratch && DATABASE_URL=postgresql:///gear_scratch ALLOW_SCRATCH=1 sh supabase/tests/run-local-tests.sh   # cuối cùng phải in: TẤT CẢ ĐẠT
```
Phần còn lại cần Supabase DEV: xem checklist ở `PHASE-0.2-AUDIT.md` mục 7.

## 7. VÒNG 2 – FINAL (sửa lỗi bạn phát hiện ở bản Phase 0.2 vòng 1)

Nguyên tắc giữ nguyên: **không đụng** migration baseline, migration RBAC, rollback, `schema.sql`, Frontend, `build.py`; **không** đưa đề xuất F-06 vào `supabase/migrations/`; không deploy, không `db push`, không cần credentials, không commit/push.

### 7.1 Những lỗi đã sửa
| ID | Lỗi (vòng 1) | Sửa | Tệp |
|---|---|---|---|
| F-17 (HIGH) | `--history` chỉ kiểm một phần mẫu; **fail-open** khi `git rev-list` lỗi (vòng lặp rỗng ⇒ báo sạch); in cả nội dung dòng khớp | Dùng **chung** một bộ mẫu cho cây và lịch sử (token, gán `SERVICE_ROLE_KEY`/`DB_PASSWORD`/`database_password`, URI postgres có mật khẩu, JWT `service_role`, `sb_secret_`, `sbp_`, GitHub, AWS, Anthropic, private key, `.env` từng commit); **fail-closed**; mã thoát `0` PASS / `1` FAIL / `2` LỖI SCANNER; in `commit:đường-dẫn` + nhãn, **không in giá trị**; kiểm đã quét đủ `N/N` commit; quét mọi nhánh/tag | `tools/check-no-secrets.sh` (viết lại) |
| F-18 (MEDIUM) | Backup không quét trước khi tạo tag/bundle; dễ hiểu nhầm loại `.env` là đủ | Quét cây + lịch sử trước mọi thao tác; FAIL/ERROR ⇒ dừng **trước** tag/backup/bundle; cảnh báo rõ bundle/`.git` chứa toàn bộ lịch sử và không phải bản sạch secrets; không rewrite/xoá commit; giữ cơ chế cũ (tag trước-backup sau, tự gỡ tag nếu lỗi, loại `.env*`/`supabase/.temp`) | `tools/backup-and-tag.sh` |
| F-19 (MEDIUM) | Không có test cho scanner | Bộ test trong repo git tạm cô lập, secret giả **ghép lúc chạy** (không có chuỗi bí mật hoàn chỉnh trong tệp test), không đụng repo chính; có ca "commit cũ đã xoá khỏi cây", nhánh/tag khác, 12 loại secret, và 11 ca git/base64 lỗi phải ra mã 2; có đột biến | `tools/tests/test-check-no-secrets.sh` (mới) |
| F-18/19 | Không có test cho backup | 24 ca: sạch, secret trong history/cây, scanner lỗi/thiếu, tag trùng, HEAD không đổi; có đột biến | `tools/tests/test-backup-and-tag.sh` (mới) |
| F-20 (MEDIUM) | Line endings chưa được chứng minh | Mô phỏng `core.autocrlf=true` (có/không `.gitattributes`), `git add --renormalize`, checksum baseline không đổi, `check-attr`, repo chính không có CR. `.gitattributes` **giữ nguyên** (đã đúng) | `tools/tests/test-line-endings.sh` (mới) |
| – | Kiểm toàn vẹn gói theo danh sách của bạn (4.1–4.9) | Script gom: `sh -n`/`bash -n`, `.gitattributes`, CR, checksum, 5 tệp DB đóng băng, quét bí mật cả lịch sử, Frontend/dữ liệu/build không đổi, `proposed/` không lọt vào `migrations/`, `git diff --check`, 3 bộ test cô lập; mục không chạy được ghi **NOT RUN** | `tools/tests/verify-phase02-package.sh`, `supabase/tests/frozen-files.sha256` (mới) |
| – | Runner DB | Thêm kiểm `frozen-files.sha256` ở bước 1 | `supabase/tests/run-local-tests.sh` |
| – | Tài liệu | Đính chính kết luận vòng 1 (đã ghi sai "không có HIGH" và "history đạt"); cập nhật hướng dẫn | `docs/backend/PHASE-0.2-AUDIT.md`, `supabase/README.md`, `docs/backend/PHASE-0.1.md` |

**Lỗi mình mắc trong lúc làm vòng 2 và đã sửa:** (1) test scanner lúc đầu dùng bộ đếm tên repo mất trong `$(…)` nên mọi ca dùng chung 1 repo và kết quả PASS bị nhiễm – đã đổi sang `mktemp`, chạy lại, rồi thêm đột biến để chắc test có hiệu lực; (2) file test scanner tự chứa một chuỗi URI mẫu nên chính scanner báo FAIL – `verify-phase02-package.sh` đã bắt được; đã đổi sang ghép lúc chạy.

### 7.2 Danh sách tệp
**Tệp MỚI so với repo gốc của bạn (32):** `.env.example` · `.gitattributes` · `supabase/.gitignore` · `supabase/migrations/20261209000000_baseline_reviews.sql` · `supabase/migrations/20261209120000_review_rbac.sql` · `supabase/rollbacks/*.down.sql` (2) · `supabase/proposed/*` (4) · `supabase/tests/{00_baseline_rls.test.sql, 01_review_rbac.test.sql, 02_audit_regression.test.sql, _stub_supabase_auth.sql (placeholder), frozen-files.sha256, migrations.sha256, preflight_dev.sql, run-local-tests.sh}` · `supabase/README.md` · `tools/{backup-and-tag.sh, check-no-secrets.sh}` · `tools/local-pg/*` (2) · `tools/tests/*` (4) · `docs/backend/{PHASE-0.md, PHASE-0.1.md, PHASE-0.2-AUDIT.md, PHASE-0.2-FIX-LOG.md}`.
**Tệp có sẵn của bạn bị SỬA (1):** `supabase/schema.sql` (thành bản tổng hợp trạng thái hiện tại – từ Phase 0.1; bản gốc nằm nguyên văn trong `supabase/migrations/20261209000000_baseline_reviews.sql`).

**So với gói Phase 0.2 vòng 1 – MỚI ở vòng 2 (5):** `supabase/tests/frozen-files.sha256`, `tools/tests/test-backup-and-tag.sh`, `tools/tests/test-check-no-secrets.sh`, `tools/tests/test-line-endings.sh`, `tools/tests/verify-phase02-package.sh`.
**SỬA ở vòng 2 (6):** `tools/check-no-secrets.sh`, `tools/backup-and-tag.sh`, `supabase/tests/run-local-tests.sh`, `supabase/README.md`, `docs/backend/PHASE-0.1.md`, `docs/backend/PHASE-0.2-AUDIT.md` (và `PHASE-0.2-FIX-LOG.md` – tài liệu này).
**GIỮ NGUYÊN ở vòng 2 (byte-by-byte so với bản đã giao trước đó):** 2 migration · 2 rollback · `supabase/schema.sql` · `00`/`01`/`02`/`preflight_dev`/`migrations.sha256` · toàn bộ `supabase/proposed/*` · `tools/local-pg/*` · `.gitattributes` · `.env.example` · `supabase/.gitignore` · `supabase/tests/_stub_supabase_auth.sql` · `docs/backend/PHASE-0.md`.
**KHÔNG thuộc package, giữ nguyên:** toàn bộ Frontend (HTML/JS/CSS/ảnh/`assets/`), `data/catalog.json`, `tools/build*.py`, `tools/pack.py`, `.github/`, `_assets/`, `_src/` (đã chứng minh bằng so SHA-256 với bản gốc và `git diff HEAD`). Hai thay đổi CRLF có sẵn của bạn (`.gitignore`, `chay-website.bat`) không do package và không bị đụng.

### 7.3 Kết quả test (chi tiết ở `PHASE-0.2-AUDIT.md` mục 8)
| Test | Kết quả |
|---|---|
| `sh -n` và `bash -n` cho 7 script | **PASS** |
| `test-check-no-secrets.sh` (scanner chạy bằng `sh`/dash) | **PASS 52/52** |
| `test-check-no-secrets.sh` (scanner chạy bằng `bash`) | **PASS 52/52** |
| Đột biến scanner | **8/8 bị bắt** |
| `test-backup-and-tag.sh` + 4 đột biến | **PASS 24/24**, **4/4 bị bắt** |
| `test-line-endings.sh` | **PASS 26/26** (+1 NOT RUN: Windows thật) |
| `run-local-tests.sh` (PostgreSQL 16.16 scratch + stub, 11 bước) | **PASS – "TẤT CẢ ĐẠT"** |
| `git diff --check` trên tệp của package | **PASS** |
| Checksum baseline (`migrations.sha256`) và 5 tệp đóng băng (`frozen-files.sha256`) | **PASS** |
| `check-no-secrets.sh --history` trên repo thật + package | **PASS** (mã 0, 2/2 commit) |
| `verify-phase02-package.sh` trên repo của bạn + package | **0 FAIL** |
| **FAIL** | **Không có test nào FAIL ở bản cuối** (đã FAIL trong lúc làm và được sửa: xem 7.1) |
| **NOT RUN** | Git Bash/Windows thật · mọi test trên Supabase thật (preflight, `01`/`02` trong SQL Editor, `db push`, Advisor) · `supabase/config.toml` (không có trong repo audit) · xác nhận CLI bỏ qua `supabase/proposed/` · `run-local-tests.sh` bằng `bash` · đột biến của test `00` sau khi sửa cho độc lập dữ liệu |

### 7.4 Rủi ro còn tồn tại
Xem `PHASE-0.2-AUDIT.md` mục 8.4 (quét bí mật là heuristic; bundle/`.git` trong backup chứa toàn bộ lịch sử; quét lịch sử chậm với repo lớn; Windows/CLI/Auth chưa kiểm; F-06/F-07/F-08–F-10 còn mở).

### 7.5 Sẵn sàng tích hợp vào Git chưa?
**READY FOR GIT INTEGRATION – CÓ ĐIỀU KIỆN:** không còn lỗi bắt buộc chưa xử lý và mọi test chạy được đều PASS, **nhưng bước Git Bash/Windows là NOT RUN** nên bạn phải chạy `sh tools/tests/verify-phase02-package.sh` và `sh tools/tests/test-line-endings.sh` trong Git Bash **trước khi commit**. Có `[FAIL]` ⇒ chưa sẵn sàng. Mình không commit, không push, không deploy.
