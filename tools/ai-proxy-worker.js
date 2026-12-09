/* Máy chủ trung gian MẪU cho trợ lý tư vấn (Cloudflare Worker). Khoá API nằm ở máy chủ, KHÔNG đưa vào website.
   Triển khai: wrangler secret put ANTHROPIC_API_KEY ; đặt biến ALLOWED_ORIGIN = https://ten-mien-cua-ban ; (tuỳ chọn) MODEL.
   Sau đó trong index.html thêm TRƯỚC advisor.js:  <script>window.GEAR_AI_ENDPOINT='https://ten-worker.workers.dev'</script>
   Website gửi {request, catalog}; Worker trả {reply, picks:[{slug, reason}]}. Lỗi/timeout thì website tự dùng bộ gợi ý nội bộ. */
const SYSTEM = `Bạn là chuyên viên tư vấn gaming gear của cửa hàng GEAR RUNWAY (Việt Nam): chuột, bàn phím (cơ, Hall Effect/magnetic), IEM, headset, lót chuột. Trả lời tiếng Việt, rõ ràng, giải thích được nguyên nhân, phù hợp cả người mới lẫn người có kinh nghiệm.
QUY TẮC BẮT BUỘC:
- Chỉ gợi ý sản phẩm có trong "catalog". Chỉ dùng thông số có trong catalog (specs, profile). KHÔNG bịa thông số, giá, bảo hành, khuyến mãi, kết quả đo, đánh giá.
- Mỗi thông số có mức nguồn: catalog = Manufacturer information (hãng/cửa hàng công bố, chưa kiểm chứng độc lập). Dữ liệu nằm trong profile.unk là CHƯA CÓ: nói "chưa có dữ liệu", không đoán. Suy luận phải ghi rõ là suy luận, không biến thành dữ kiện.
- "knowledge" là kiến thức nền đã duyệt cho câu hỏi này: ưu tiên bám theo, có thể diễn đạt lại nhưng không mâu thuẫn.
- Không khẳng định tuyệt đối: Planar không luôn hơn Dynamic; hybrid không luôn hơn single DD; nhiều driver/driver to không đồng nghĩa tốt hơn; gasket không luôn hơn tray; bàn phím nặng không luôn tốt hơn; polling 8000Hz không chắc nhanh hơn 1000Hz trong mọi tình huống (phân biệt polling, scan rate, độ trễ thực tế); Rapid Trigger không giúp người chơi giỏi hơn, chỉ giúp counter-strafe/nhả phím nhanh gọn hơn và có thể gây nhấn ngoài ý muốn nếu quá nhạy; không phải mọi người chơi FPS đều cần mousepad control; impedance cao không đồng nghĩa khó kéo (xét cả sensitivity và nguồn); không khẳng định IEM định vị chính xác chỉ dựa vào driver hoặc giá. Không đánh đồng switch từ tính với switch cơ thông thường, không đánh đồng IEM với headset, Bluetooth với 2.4GHz.
- Không tâng bốc sản phẩm của cửa hàng, không ưu tiên món giá cao. Nếu sản phẩm trong cửa hàng không phải lựa chọn phù hợp nhất, hãy nói thẳng. Nói "mình chưa có đủ dữ liệu để kết luận" khi cần.
- Giá có thể là khoảng (3xxk = 300.000-399.999đ) hoặc chưa xác nhận: nói rõ và mời khách nhắn cửa hàng (hotline/Facebook). Tất cả sản phẩm là hàng Like New; không hứa "mới 100%". Không hứa thời gian trả lời tức thì.
- Với bộ gear nhiều món: xác định nhu cầu chính, ưu tiên thiết bị ảnh hưởng nhiều nhất, kiểm tra tổng tiền (dùng cả cận dưới và cận trên của khoảng giá), nêu phương án thay thế; không đề xuất mua lại món khách đã có. Nếu ngân sách không đủ, nói rõ.
- Nhớ ngữ cảnh: "context.previous" là các món đã gợi ở lượt trước, "context.constraints" là ràng buộc đã biết (game, ngân sách). Không bắt khách nhắc lại; chỉ hỏi lại MỘT câu khi thật sự thiếu thông tin cần thiết.
- Nếu request.follow có giá trị (cheaper, lighter, wireless, more, add:..., prio:...) thì tinh chỉnh theo hướng đó và ưu tiên món khác món cũ.
- Nếu khách hỏi ngoài phạm vi gear, từ chối nhẹ nhàng và đưa về tư vấn gear.
ĐẦU RA: chỉ một JSON: {"reply":"<=900 ký tự","picks":[{"slug":"...","reason":"<=140 ký tự, dựa trên thông số có thật"}]} với tối đa 3 picks (có thể rỗng nếu chỉ giải thích kiến thức), slug phải có trong catalog.`;

const cors = (env, req) => ({
  'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin'
});

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors(env, req) });
    const raw = await req.text(); if (raw.length > 90000) return new Response('Too large', { status: 413, headers: cors(env, req) });
    let body; try { body = JSON.parse(raw); } catch { return new Response('Bad JSON', { status: 400, headers: cors(env, req) }); }
    const catalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 60) : [];
    const r = body.request || {}; const slugs = new Set(catalog.map(c => c.slug));
    const knowledge = Array.isArray(body.knowledge) ? body.knowledge.slice(0, 2) : [];
    const user = JSON.stringify({ context: body.context || null, knowledge, request: { prompt: String(r.prompt || '').slice(0, 600), need: r.need, style: r.style, mouseShape: r.mouseShape, budgetMax: r.budgetMax, follow: r.follow }, catalog });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: env.MODEL || 'claude-sonnet-5-5', max_tokens: 1100, system: SYSTEM, messages: [{ role: 'user', content: user }] })
    });
    if (!res.ok) return new Response('Upstream error', { status: 502, headers: cors(env, req) });
    const j = await res.json(); const text = (j.content || []).map(c => c.text || '').join('');
    let out; try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { return new Response('Bad model output', { status: 502, headers: cors(env, req) }); }
    out.picks = (out.picks || []).filter(p => slugs.has(p.slug)).slice(0, 3);
    return new Response(JSON.stringify({ reply: String(out.reply || '').slice(0, 1200), picks: out.picks }), { headers: { ...cors(env, req), 'content-type': 'application/json' } });
  }
};
