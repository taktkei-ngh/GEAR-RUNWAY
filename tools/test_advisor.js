#!/usr/bin/env node
/* Kiểm thử 20 câu hỏi bắt buộc của trợ lý. Chạy: node tools/test_advisor.js [-v]
   Kiểm: có trả lời, đúng loại sản phẩm, slug có trong catalog, link/ảnh sản phẩm tồn tại, từ khoá chuyên môn, không bịa. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), V = process.argv.includes('-v');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const GEAR = JSON.parse(html.match(/window\.GEAR=(\{.*?\});<\/script>/s)[1]);
let handler = null;
const win = { GEAR, GearAI: { setHandler: f => { handler = f; } } };
const ctx = vm.createContext({ window: win, document: { addEventListener: (n, f) => { if (n === 'gear-ai:reset') win.__reset = f; } }, console, AbortController, setTimeout, clearTimeout });
ctx.window.window = win;
['advisor-data.js', 'advisor-kb.js', 'advisor.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/gear', f), 'utf8'), ctx));
const D = win.GEAR_ADV;
const ask = (p, extra) => handler(Object.assign({ prompt: p, createdAt: '' }, extra || {}));
const slugsOf = r => (r.products || []).map(x => x.slug);
const text = r => [r.title, r.reply, ...(r.sections || []).flatMap(s => [s.h, s.p, ...(s.ul || [])]), ...(r.products || []).flatMap(p => [...p.reasons, ...p.warn]), r.note].join('\n').toLowerCase();
const T = [];
const t = (id, name, steps) => T.push({ id, name, steps });
const cat = (r, c) => slugsOf(r).every(s => D[s].c === c) && slugsOf(r).length > 0;
// steps: [prompt, check(r)=>[ok, msg]]
t(1, 'Valorant có cần Rapid Trigger?', [['Mình chơi Valorant, có cần Rapid Trigger không?', r => [/counter-strafe/.test(text(r)) && /không phải/.test(text(r)) && /quá nhạy/.test(text(r)) && slugsOf(r).some(s => D[s].k.hall)]]]);
t(2, 'Hall Effect khác cơ thường', [['Hall Effect khác bàn phím cơ thường ở điểm nào?', r => [/analog|đo khoảng cách/.test(text(r)) && /không nên đánh đồng/.test(text(r))]]]);
t(3, 'Vừa chơi vừa gõ, chọn switch', [['Mình vừa chơi game vừa gõ văn bản, nên chọn switch nào?', r => [/cấu trúc/.test(text(r)) && /foam/.test(text(r)) && cat(r, 'keyboard')]]]);
t(4, 'Polling 8000Hz', [['Polling rate 8000Hz có thực sự cần thiết?', r => [/scan rate/.test(text(r)) && /không thể kết luận/.test(text(r))]]]);
t(5, '75% vs 65%', [['Bàn phím 75% và 65% khác nhau thế nào?', r => [/hàng f/.test(text(r)) && /65%/.test(text(r))]]]);
t(6, 'IEM nghe bước chân Valorant', [['Mình cần tai nghe nghe bước chân rõ trong Valorant.', r => [/imaging|định vị/.test(text(r)) && cat(r, 'headset') && /chưa có (dữ liệu|đánh giá)|chưa có đánh giá/.test(text(r))]]]);
t(7, 'Dynamic vs Planar', [['Dynamic Driver và Planar khác nhau thế nào?', r => [/không thể kết luận planar luôn/.test(text(r))]]]);
t(8, 'IEM có tốt hơn headset?', [['IEM có tốt hơn headset không?', r => [/không có bên nào tốt hơn tuyệt đối/.test(text(r)) && slugsOf(r).length >= 2]]]);
t(9, 'Tai nhỏ, đeo IEM lâu đau', [['Tai mình nhỏ, đeo IEM lâu hay đau thì nên chọn thế nào?', r => [/eartip/.test(text(r)) && /chưa có kích thước vỏ/.test(text(r)) && slugsOf(r).every(s => D[s].k.iem)]]]);
t(10, 'IEM USB-C cần DAC rời?', [['IEM USB-C có cần DAC rời không?', r => [/dac/.test(text(r)) && /trở kháng cao không đồng nghĩa|trở kháng cao khôn/.test(text(r))]]]);
t(11, 'Headset mic tốt cho Discord', [['Mình cần headset có mic tốt để call Discord.', r => [/mic/.test(text(r)) && cat(r, 'headset') && !slugsOf(r).includes('gk-kunten-pro')]]]);
t(12, 'Bluetooth vs 2.4GHz', [['Bluetooth hay 2.4GHz phù hợp chơi game hơn?', r => [/2\.4ghz/.test(text(r)) && /độ trễ/.test(text(r))]]]);
t(13, 'Open-back vs closed-back', [['Open-back và closed-back khác nhau thế nào?', r => [/rò âm/.test(text(r))]]]);
t(14, 'Control vs speed pad', [['Control pad và speed pad khác nhau ra sao?', r => [/stopping power/.test(text(r)) && /không phải mọi người chơi fps/.test(text(r))]]]);
t(15, 'Valorant DPI thấp chọn size pad', [['Mình chơi Valorant, DPI thấp, nên chọn kích thước lót chuột nào?', r => [/cm\/360/.test(text(r)) && /sens/.test(text(r)) && /chưa có kích thước/.test(text(r))]],
  ['DPI 800, sens 0.4', r => [/41cm/.test(text(r))]]]);
t(16, 'Mousepad mềm vs cứng', [['Mousepad mềm và cứng ảnh hưởng thế nào?', r => [/lún/.test(text(r)) && /chưa ghi độ lún/.test(text(r))]]]);
t(17, 'Build 2 triệu Valorant', [['Mình có 2 triệu, muốn build chuột, bàn phím và tai nghe để chơi Valorant.', r => {
  const p = r.products || [], cats = p.map(x => D[x.slug].c).sort().join();
  const lo = p.reduce((a, x) => a + D[x.slug].p[0], 0), hi = p.reduce((a, x) => a + D[x.slug].p[1], 0);
  return [cats === 'headset,keyboard,mouse' && lo <= 2e6 && /tổng ước tính/.test(text(r)) && /phương án thay thế/.test(text(r)), `tổng ${lo}-${hi}`];
}]]);
t(18, 'Đã có chuột, nâng cấp phím + tai nghe', [['Mình đã có chuột rồi, muốn nâng cấp bàn phím và tai nghe.', r => [!slugsOf(r).some(s => D[s].c === 'mouse') && slugsOf(r).some(s => D[s].c === 'keyboard') && slugsOf(r).some(s => D[s].c === 'headset') && /bao nhiêu/.test(text(r))]]]);
t(19, 'Game + làm việc, đa dụng', [['Mình vừa chơi game vừa làm việc, cần gear đa dụng.', r => [slugsOf(r).length >= 2 && /bao nhiêu/.test(text(r))]],
  ['khoảng 3 triệu', r => [slugsOf(r).length >= 2 && /tổng ước tính/.test(text(r))]]]);
t(20, 'So sánh 2 sản phẩm', [['So sánh ATK X1 và MCHOSE A7 V2 Pro, con nào hợp mình hơn?', r => [r.compare && r.compare.cols.length === 2 && /dữ liệu|hợp hơn/.test(text(r))]],
  ['Mình chơi Valorant, tay 18cm, claw grip, ngân sách 500k.', r => [cat(r, 'mouse') && /hump/.test(text(r))]],
  ['Con nào có điểm tựa lòng bàn tay nhiều hơn?', r => [/chưa có vị trí đỉnh hump/.test(text(r)) && slugsOf(r).length >= 2]],
  ['Thế còn tai nghe?', r => [/bao nhiêu cho tai nghe/.test(text(r)) && !slugsOf(r).length]],
  ['khoảng 1 triệu', r => [cat(r, 'headset') && /valorant/.test(text(r))]]]);
let fail = 0;
const checkAssets = r => {
  const errs = [];
  slugsOf(r).forEach(s => {
    const p = GEAR.products[s]; if (!p) return errs.push('thiếu GEAR.products ' + s);
    if (!D[s]) errs.push('slug không có trong catalog ' + s);
    if (!fs.existsSync(path.join(ROOT, p.url))) errs.push('link hỏng ' + p.url);
    if (!fs.existsSync(path.join(ROOT, decodeURIComponent(p.img)))) errs.push('ảnh hỏng ' + p.img);
  });
  return errs;
};
(async () => {
  for (const c of T) {
    if (win.__reset) win.__reset();
    for (const [p, chk] of c.steps) {
      const r = await ask(p); const [ok, msg] = chk(r); const errs = checkAssets(r);
      const good = ok && !errs.length; if (!good) fail++;
      console.log((good ? 'PASS ' : 'FAIL ') + c.id + '. ' + c.name + ' | "' + p.slice(0, 50) + '"' + (msg ? ' ' + msg : '') + (errs.length ? ' ' + errs.join('; ') : ''));
      if (V || !good) console.log('   → ' + (r.title || '') + ' | ' + String(r.reply).replace(/\n+/g, ' ¶ ').slice(0, 300) + '\n   sp: ' + slugsOf(r).join(', '));
    }
  }
  console.log(fail ? '\n' + fail + ' bước lỗi' : '\nTất cả đạt');
  process.exit(fail ? 1 : 0);
})();
