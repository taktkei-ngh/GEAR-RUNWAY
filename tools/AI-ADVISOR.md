# Trợ lý tư vấn (AI GEAR FINDER)

**Hiện tại (không cần cài gì):** `assets/gear/advisor.js` đối chiếu yêu cầu của khách (ô nhập, Nhu cầu, Phong cách, Form chuột, Ngân sách) với thông số có thật trong `data/catalog.json`, rồi hiện thẻ sản phẩm gợi ý kèm lý do. Không bịa thông số hay giá; món thiếu dữ liệu thì ghi "chưa có thông tin".

**Hội thoại:** trợ lý nhớ yêu cầu trong phiên. Sau mỗi gợi ý có nút tinh chỉnh (So sánh, Nhẹ hơn, Rẻ hơn, Phải không dây, Có RGB, Hot-swap, Dưới 500k…, Thêm bàn phím/tai nghe, Xem thêm lựa chọn). Khách cũng có thể gõ tiếp như "rẻ hơn", "nhẹ hơn", "so sánh", "có cái nào không dây không". Nút "Hỏi lại" xoá ngữ cảnh.

**Khi sửa catalog.json (thêm sản phẩm, đổi thông số/giá):** chạy `python3 tools/build_advisor.py` để cập nhật `assets/gear/advisor-data.js`. Sau đó tăng mã `?v=` ở các link file để trình duyệt tải bản mới.

**Nối AI thật (tuỳ chọn):**
1. Triển khai `tools/ai-proxy-worker.js` (Cloudflare Worker); đặt secret `ANTHROPIC_API_KEY` trên máy chủ, biến `ALLOWED_ORIGIN` = tên miền của bạn. Khoá API tuyệt đối không đặt trong website.
2. Trong `index.html`, thêm trước thẻ script `advisor.js`: `<script>window.GEAR_AI_ENDPOINT='https://ten-worker.workers.dev'</script>`
3. Lỗi hoặc quá 12 giây thì website tự dùng bộ gợi ý nội bộ. Worker chỉ cho AI chọn sản phẩm có trong catalog.


## Bộ tư vấn chuyên môn đa danh mục (mở rộng)

Trợ lý giờ gồm 3 lớp dữ liệu, mỗi lớp có vai trò riêng, không trộn lẫn:

| File | Nguồn | Nội dung |
|---|---|---|
| `assets/gear/advisor-data.js` | sinh từ `data/catalog.json` | Thông số + hồ sơ kỹ thuật `k` từng sản phẩm (Hall Effect, RT, layout, mount, foam, driver, trở kháng, micro...), kèm danh sách `unk` = dữ liệu CHƯA CÓ |
| `assets/gear/advisor-kb.js` | sinh từ `data/knowledge.json` | 27 chủ đề kiến thức nền: switch, Hall Effect, Rapid Trigger, polling/scan rate, layout, cấu trúc phím, driver IEM, chất âm, imaging, fit, DAC/trở kháng, headset, mic, Bluetooth vs 2.4GHz, mousepad (bề mặt, độ lún, kích thước + công thức cm/360), phân bổ ngân sách |
| `assets/gear/advisor.js` | code | Hiểu câu tự nhiên, nhớ ngữ cảnh, giải thích, so sánh, build cả bộ |

**Trạng thái nguồn dữ liệu** (xem `source_status` trong `data/knowledge.json`): Verified specification · Manufacturer information · Independent review · Community feedback · AI inference · Unknown. Hiện toàn bộ thông số sản phẩm ở mức *Manufacturer information* (catalog); chưa có dữ liệu *Verified/Independent review/Community*. Suy luận luôn gắn nhãn «(suy luận)» và không được trình bày như thông số.

**Thêm/sửa kiến thức:** sửa `data/knowledge.json` (mỗi khái niệm có `req`, `t`, `min`, `a`, `pts`, `tr`, `attach`, `chips`) rồi `python3 tools/build_advisor.py`.
**Thêm sản phẩm:** sửa `data/catalog.json`, chạy lại `build_advisor.py`. Thêm tên gọi tắt vào bảng `ALIAS` trong `advisor.js` nếu muốn khách gõ tên ngắn để so sánh.
**Thêm thông số mới cho hồ sơ kỹ thuật** (ví dụ hump, kích thước vỏ IEM, kích thước lót chuột): thêm dòng vào `specs` của sản phẩm trong catalog rồi mở rộng `build_profile()` trong `build_advisor.py`; mục đó sẽ tự rời khỏi danh sách `unk`.

**Kiểm thử:** `node tools/test_advisor.js` (thêm `-v` để xem nội dung) chạy 20 câu hỏi bắt buộc + hội thoại nhiều lượt; kiểm slug có trong catalog, link và ảnh sản phẩm tồn tại, từ khoá chuyên môn, tổng tiền của bộ gear.

**Hành vi chính:** câu hỏi kiến thức → giải thích + đánh đổi + sản phẩm liên quan trong catalog; lời nhờ tư vấn → chấm điểm theo nhu cầu (game, grip, tay, ngân sách, gõ/êm, mic, đeo lâu, tai nhỏ...); nhiều món + ngân sách → phân bổ, kiểm tổng tiền theo cả cận dưới/trên của khoảng giá, phương án thay thế, không đề xuất lại món khách đã có; nhắc 2 tên sản phẩm → bảng so sánh + món hợp hơn (hoặc điều kiện để chọn nếu thiếu dữ liệu); «Thế còn tai nghe?» giữ bối cảnh và chỉ hỏi lại ngân sách khi cần.
