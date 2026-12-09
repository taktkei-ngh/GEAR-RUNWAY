# GEAR RUNWAY — Báo cáo audit & cleanup (2026-12-09)

Nguyên tắc: **không đổi giao diện, nội dung, dữ liệu hay logic**. Sao lưu trước khi làm. Chỉ xóa thứ có bằng chứng không được tham chiếu.

## 1. Cấu trúc thư mục

```
runway-gear/
├── index.html                 Trang chủ
├── collections/               Danh mục (all, mouse, keyboard, mousepad, headset, pc, laptop, accessories)
├── products/                  22 trang sản phẩm (aula-hi75c-pro-black = redirect cũ -> leobog-hi75c-pro)
├── pages/                     Setup, Mouse Orbit, Keyboard Rail, Reviews, FAQ, Blog, chính sách, liên hệ...
├── assets/gear/               Code + ảnh của GEAR RUNWAY (gear.js/css, advisor*, reviews, intro, fx, ...)
├── _assets/store-theme/       JS/CSS theme gốc (Shopify Horizon) – runtime, KHÔNG xóa (đã đổi tên từ thư mục mang tên store cũ)
├── _assets/<các host khác>    Shopify CDN/pixels/wallets – runtime của theme
├── _src/                      HTML khuôn gốc mà tools/build.py đọc
├── data/                      catalog.json, knowledge.json, faq.json, blog.md, chính sách
├── tools/                     build.py, build_support.py, build_advisor.py, cutout.py, pack.py, test_advisor.js
├── supabase/schema.sql        Schema database (chuẩn bị cho backend)
├── docs/                      Tài liệu (báo cáo này + docs/template-origin/ = hồ sơ archive gốc)
└── chay-website.sh|.bat       Chạy server local
```

## 2. File đã xóa và lý do

| File | Lý do |
|---|---|
| assets/gear/fonts/MarckScript-Regular.ttf | Font không được @font-face/CSS/JS nào dùng |
| assets/gear/placeholders/*.png (10 file) | Ảnh giữ chỗ cũ do build.py sinh ra; tất cả sản phẩm đã có ảnh thật, không trang nào tham chiếu. build.py tự sinh lại nếu cần |
| assets/gear/pending/ATK.webp, aula.jpg, mad.webp | Bản sao trùng byte-by-byte với ảnh sản phẩm đang dùng |
| CSS chết trong gear.css: `.gear-catgrid`, `.gear-cattile*`, `.gear-cat--a/b/c` (khoảng 20 dòng) | Lưới thẻ danh mục cũ, không có HTML/JS/build nào dùng |

## 3. File đã refactor

- Đổi tên 4 file ảnh có dấu cách (r1-vxe.webp/.jpg, atk-a9.webp x2) và cập nhật toàn bộ tham chiếu → sửa lỗi mất ảnh giỏ hàng.
- `_assets/nike-makknzjs.myshopify.com/` → `_assets/store-theme/` (chỉ đổi đường dẫn thư mục, ~11.000 tham chiếu trong HTML/_src; chuỗi domain cấu hình Shopify giữ nguyên).
- manifest.json, REPORT.txt, validation.json chuyển vào `docs/template-origin/` (hồ sơ nguồn archive, không file nào dùng).
- `assets/gear/gear.css`: xóa khối CSS chết nêu trên.

## 4. Giữ nguyên (KEEP / REVIEW) và lý do

- Toàn bộ giao diện, hero, animation, product cards, AI Advisor, Reviews, Blog, footer, popup, giỏ hàng, tìm kiếm.
- `pages/mouse-orbit`, `pages/scene-rail`: chưa có link ở menu nhưng là trang GEAR RUNWAY hoàn chỉnh → REVIEW, giữ lại.
- `products/aula-hi75c-pro-black`: trang redirect giữ link cũ → giữ.
- `_src/` (khuôn Nike gốc): tools/build.py còn đọc → giữ. Cần refactor sau khi bỏ pipeline build.
- 8 file Shopify runtime không thấy tham chiếu trực tiếp (shop-login loader, login-form, vite-pay css/js, web-pixel worker, wpm): có thể được nạp động → giữ (REVIEW).
- `assets/gear/pending/` còn ảnh HyperX Cloud II (chưa dùng, ảnh duy nhất) → giữ.
- Ảnh trùng ek75 / ek75-pro: chủ shop xác nhận dùng chung ảnh → giữ.
- Không có file LICENSE trong project; chưa xóa thông tin bản quyền nào.
- Chuỗi domain Shopify cũ trong cấu hình/JSON (cart_add_url, shopId...): theme còn đọc → giữ (REVIEW).

## 5. Dependency còn dùng

Runtime: theme Shopify Horizon (JS modules qua importmap), font Inter/Anton/Lora (tự host). Công cụ: Python 3 + BeautifulSoup4 + Pillow (build.py, cutout.py), Node (test_advisor.js). Không có package.json/npm.

## 6. Kiểm tra

- 51 trang: 0 lỗi console, 0 ảnh hỏng, 0 liên kết nội bộ gãy, 0 asset path thiếu; `node --check` gear.js OK.
- So với backup trên 11 trang desktop và 6 trang mobile: danh sách resource tải về giống hệt, ảnh chụp giống từng pixel (khác biệt còn lại chỉ là nhiễu có sẵn: con trỏ động, thứ tự ngẫu nhiên; bản cũ so với chính nó cũng lệch như vậy).
- Còn tồn tại: iframe Google Maps trang liên hệ bị chặn trong môi trường test (không phải lỗi site); `build.py` chưa chạy lại và không nên chạy khi chưa đối chiếu, vì trang chủ hiện tại đã được chỉnh tay/hậu xử lý sau lần build đầu.

## 7. Tổng kết

Dọn 16 file dư + 1 khối CSS chết, sửa lỗi ảnh giỏ hàng, bỏ tên store Nike khỏi đường dẫn thư mục, gom hồ sơ archive vào docs/. Giao diện, nội dung và hành vi giữ nguyên.
