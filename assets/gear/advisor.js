/* GEAR RUNWAY - trợ lý tư vấn gaming gear (chuột · bàn phím · tai nghe/IEM · lót chuột).
   Chạy ngay trên trình duyệt, gồm 3 lớp dữ liệu:
   1) advisor-data.js: thông số sản phẩm THẬT lấy từ data/catalog.json (nguồn: hãng/cửa hàng công bố, chưa kiểm chứng độc lập).
   2) advisor-kb.js: kiến thức nền chuyên môn (switch, Hall Effect, driver, DAC, mousepad...), sinh từ data/knowledge.json.
   3) advisor.js (file này): hiểu câu hỏi tự nhiên, nhớ ngữ cảnh, giải thích, so sánh, build cả bộ theo ngân sách.
   Nguyên tắc: không bịa thông số/giá; thiếu dữ liệu thì nói "chưa có"; suy luận luôn gắn nhãn (suy luận).
   Tuỳ chọn: window.GEAR_AI_ENDPOINT = 'https://...' (tools/ai-proxy-worker.js) để AI thật viết lời tư vấn; lỗi/timeout thì tự dùng bộ nội bộ. */
(function () {
  'use strict';
  var D = window.GEAR_ADV, KB = window.GEAR_KB || { concepts: [], labels: {} }, G = window.GEAR || {}, GP = G.products || {};
  if (!D || !window.GearAI) return;
  var ENDPOINT = window.GEAR_AI_ENDPOINT || '';
  var CATS = { mouse: 'chuột', keyboard: 'bàn phím', headset: 'tai nghe', mousepad: 'lót chuột' };
  var NOTE = 'Thông số sản phẩm lấy từ catalog (Manufacturer information: do hãng/cửa hàng công bố, chưa kiểm chứng độc lập). Phần giải thích khái niệm là kiến thức nền; mục ghi «suy luận» không phải thông số. Tất cả sản phẩm là hàng Like New: hãy nhắn shop để xác nhận giá, tình trạng và xem ảnh thực tế trước khi đặt.';
  var FLAGS = ['fps', 'moba', 'mmo', 'work', 'light', 'pro', 'wireless', 'rgb', 'ergo', 'sym', 'mini', 'cheap', 'iem', 'over', 'hot',
    'typing', 'quiet', 'voice', 'long', 'pos', 'small', 'music', 'claw', 'palm', 'fingertip', 'hall', 'rt', 'build'];

  /* ---------- tiện ích ---------- */
  function norm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd'); }
  function money(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; }
  function has(t, re) { return re.test(t); }
  function K(slug) { return (D[slug] && D[slug].k) || {}; }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  function clone(c) { var o = {}; Object.keys(c).forEach(function (k) { o[k] = (c[k] && typeof c[k] === 'object') ? JSON.parse(JSON.stringify(c[k])) : c[k]; }); return o; }
  function priceTxt(slug) { var d = D[slug]; return d.pd || 'Liên hệ'; }
  function up(n) { return Math.ceil(n / 1000) * 1000; }
  function rangeTxt(lo, hi) { hi = up(hi); return lo === hi ? money(lo) : money(lo) + ' – ' + money(hi); }
  function unkText(slug, keys) {
    var u = K(slug).unk || [], L = KB.labels || {}, out = [];
    keys.forEach(function (k) { if (u.indexOf(k) >= 0 && L[k]) out.push(L[k]); });
    return out;
  }

  /* ngân sách trong câu: "1 triệu", "1tr5", "500k", "2.000.000", "2 củ" */
  function budgetFrom(t) {
    var m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:trieu|tr|m|cu)\b\s*(\d)?/); if (m) { var v = parseFloat(m[1].replace(',', '.')) * 1e6; if (m[2] && /^\d+$/.test(m[1])) v += +m[2] * 1e5; return v; }
    m = t.match(/(\d{2,4})\s*(?:k|nghin|ngan)\b/); if (m) return +m[1] * 1e3;
    m = t.match(/\b(\d{1,3}(?:\.\d{3}){1,2})\b/); if (m) return +m[1].replace(/\./g, '');
    return null;
  }

  /* ---------- nhận diện sản phẩm được nhắc tên ---------- */
  var ALIAS = [
    ['ek75-pro', /ek ?75 ?pro/], ['ek75', /ek ?75/], ['mchose-a7-ultra', /a7 ?ultra/], ['mchose-a7-v2-pro', /a7 ?v2|a7 ?pro|\ba7\b/],
    ['razer-v3-pro', /razer|v3 ?pro/], ['logitech-spl-2', /superlight|spl ?2|\bspl\b|gpx|pro x ?superlight/], ['atk-mercury-m1', /mercury/],
    ['atk-x1', /\bx1\b/], ['vxe-r1', /\br1\b|vxe/], ['atk-a9', /\ba9\b|dragonfly/], ['win60', /win ?60/], ['mad-68r', /mad ?68|madlions/],
    ['aula-f75', /\bf75\b/], ['air-68', /ace ?68|air ?68/], ['chosen-pad', /artemis|god ?chosen|\bchosen\b/], ['leobog-hi75c-pro', /hi ?75|leobog/],
    ['aula-s75-pro', /\bs75\b/], ['gk-kunten-pro', /kunten/], ['simgot-eg280', /eg ?280/], ['misheng-gemini', /gemini|misheng/], ['simgot-ew300', /ew ?300/]
  ];
  function findProducts(t) {
    var s = t, out = [];
    ALIAS.forEach(function (a) { if (D[a[0]] && a[1].test(s)) { out.push(a[0]); s = s.replace(a[1], ' '); } });
    var order = {}; out.forEach(function (k) { order[k] = t.search(ALIAS.filter(function (a) { return a[0] === k; })[0][1]); });
    return out.sort(function (x, y) { return order[x] - order[y]; });
  }

  /* ---------- hiểu câu hỏi ---------- */
  function ownedFrom(t) {
    var names = { mouse: 'chuot', keyboard: 'ban phim|phim co', headset: 'tai nghe|headset|iem', mousepad: 'lot chuot|mousepad' }, o = {};
    Object.keys(names).forEach(function (cat) {
      var n = names[cat];
      if (new RegExp('(?:da co|co san|dang dung|dang xai|giu|da mua)\\s+(?:con\\s+|cai\\s+)?(?:' + n + ')').test(t) ||
        new RegExp('(?:' + n + ')\\s*(?:\\w+\\s+){0,3}?(?:da co roi|co roi|on roi|dung tot roi|giu nguyen|khong can doi)').test(t)) o[cat] = true;
    });
    return o;
  }

  function understand(req) {
    var raw = req.prompt || '', t = norm(raw), c = {}, want = [];
    var nd = req.need || '', st = (req.style || []).join(' | '), sh = req.mouseShape || '';
    var tm = t.replace(/lot chuot|mouse ?pad/g, ' ');
    if (has(tm, /chuot|mouse/)) want.push('mouse');
    if (has(t, /ban phim|keyboard|phim co|\bphim\b/)) want.push('keyboard');
    if (has(t, /tai nghe|headphone|earphone|\biem\b|in-?ear|nhet tai|chup tai|headset/)) want.push('headset');
    if (has(t, /lot chuot|mousepad|mouse ?pad|\bpad\b/)) want.push('mousepad');
    if (sh && !want.length) want.push('mouse');
    c.owned = ownedFrom(t);
    if (!want.length && has(t, /\bclaw\b|\bpalm\b|fingertip|cap vuot|tay\s*\d{2}\s*cm/)) want.push('mouse');
    c.explicit = want.length > 0;
    c.want = want.length ? want : ['mouse', 'keyboard', 'headset'];
    var gm = t.match(/valorant|cs2|csgo|counter.?strike|pubg|apex|overwatch|lien minh|\blol\b|dota|lien quan/);
    if (gm) c.game = gm[0].replace(/counter.?strike|csgo/, 'cs2').replace('lien minh', 'lol');
    c.fps = nd === 'FPS' || has(t, /\bfps\b|valorant|cs2|csgo|counter|apex|pubg|overwatch|ban sung/);
    c.moba = nd === 'MOBA' || has(t, /\bmoba\b|\blol\b|lien minh|dota|lien quan/);
    c.mmo = nd === 'MMORPG' || has(t, /mmo|rpg/);
    c.work = nd === 'Gaming & Work' || has(t, /lam viec|van phong|\bwork\b|hoc tap|code|lap trinh|da dung|da nang|vua choi game vua lam|vua lam/);
    c.light = has(t, /\bnhe\b|sieu nhe|lightweight|\blight\b/) || /thi đấu/i.test(st) || c.fps;
    c.pro = /thi đấu/i.test(st) || has(t, /thi dau|pro\b|esport/);
    c.wireless = has(t, /khong day|wireless|bluetooth|2\.4/);
    c.rgb = /RGB/.test(st) || has(t, /\brgb\b|den led|ca tinh/);
    c.ergo = /Công thái học/.test(st) || sh === 'Công thái học' || has(t, /cong thai hoc|ergo/);
    c.sym = sh === 'Đối xứng' || has(t, /doi xung|symmetr/);
    c.mini = sh === 'Mini / nhỏ gọn' || has(t, /mini|nho gon|tay nho|compact/);
    c.cheap = has(t, /gia tot|gia re|\bre\b|tiet kiem|binh dan|sinh vien/);
    c.iem = has(t, /\biem\b|in-?ear|nhet tai/); c.over = has(t, /chup tai|over-?ear|headset/);
    c.hot = has(t, /hot-?swap|thay switch|tuy bien/);
    c.typing = has(t, /go van ban|danh may|go nhieu|van phong|soan thao/);
    c.quiet = has(t, /khong qua on|\bem\b|it on|yen tinh|de chiu/);
    c.voice = has(t, /\bmic\b|micro|discord|voice|\bcall\b|giao tiep|noi chuyen|dam thoai/);
    c.pos = has(t, /buoc chan|tieng chan|footstep|dinh vi|nghe vi tri/);
    c.small = has(t, /tai (minh )?nho|dau tai|nhuc tai|dao tai|moi tai|vua tai/);
    if (c.small && !c.over) c.iem = true;
    c.music = has(t, /nghe nhac|\bmusic\b/);
    c.claw = has(t, /\bclaw\b|cap vuot|vuot/); c.palm = has(t, /\bpalm\b/); c.fingertip = has(t, /fingertip|dau ngon/);
    c.rt = has(t, /rapid trigger|\brt\b/); c.hall = c.rt || has(t, /hall|tu tinh|magnetic/);
    var hm = t.match(/tay\s*(?:dai\s*)?(\d{2}(?:[.,]\d)?)\s*cm|(\d{2}(?:[.,]\d)?)\s*cm\s*(?:tay|ban tay)/);
    if (hm) { var hv = parseFloat((hm[1] || hm[2]).replace(',', '.')); if (hv >= 14 && hv <= 24) c.hand = hv; }
    var hr = t.match(/(\d+)\s*(?:[-–~]\s*(\d+))?\s*(?:tieng|gio)\b/); if (hr && has(t, /deo|choi|dung/) && +(hr[2] || hr[1]) >= 3) c.long = true;
    var dm = t.match(/dpi\s*(?:la\s*)?(\d{3,5})|(\d{3,5})\s*dpi/); if (dm) c.dpi = +(dm[1] || dm[2]);
    var sm = t.match(/sens(?:itivity)?\s*(?:la\s*)?(\d+(?:[.,]\d+)?)/); if (sm) c.sens = parseFloat(sm[1].replace(',', '.'));
    c.budget = req.budgetMax != null ? +req.budgetMax : budgetFrom(t);
    c.t = t; return c;
  }

  /* ---------- chấm điểm sản phẩm theo nhu cầu ---------- */
  function score(slug, c) {
    var d = D[slug], a = d.a, k = d.k || {}, s = 0, why = [], warn = [];
    var add = function (n, r) { s += n; if (r) why.push(r); };
    var wn = function (w) { if (warn.indexOf(w) < 0) warn.push(w); };
    if (d.c === 'mouse') {
      if (c.sym) { if (a.shape === 'sym') add(3, 'Form đối xứng'); else if (!a.shape) wn('chưa có thông tin form chuột'); else { add(-2); wn('không phải form đối xứng'); } }
      if (c.ergo) { if (a.shape === 'ergo') add(3, 'Form công thái học'); else if (!a.shape) wn('chưa có thông tin form chuột'); else { add(-2); wn('là form đối xứng, cửa hàng chưa có chuột công thái học'); } }
      if (c.mini) { if (a.len && a.len <= 125) add(2, 'Dài ' + a.len + 'mm, gọn tay'); else if (a.len && a.len > 128) add(-1); }
      if (c.claw || c.fingertip) { if (k.len && k.len <= 125.9) add(1.5, 'Dài ' + k.len + 'mm: gọn, thường dễ làm quen với claw/fingertip (suy luận)'); }
      if (c.palm) { if (k.len && k.len >= 125) add(1, 'Dài ' + k.len + 'mm: đủ dài cho palm grip (suy luận)'); }
      if (c.claw || c.palm || c.fingertip || c.hand) wn('catalog chưa có vị trí hump nên chưa đánh giá chắc được độ hợp grip/tay');
      if (c.light) { if (a.w && a.w <= 52) add(3, 'Rất nhẹ, khoảng ' + a.w + 'g'); else if (a.w && a.w <= 60) add(2, 'Nhẹ, khoảng ' + a.w + 'g'); else if (!a.w) wn('chưa có thông tin trọng lượng'); }
      if (c.fps || c.pro) { if (a.poll >= 4000) add(2, 'Polling rate tới ' + a.poll + 'Hz'); else if (a.poll) add(0.5, 'Polling rate ' + a.poll + 'Hz'); }
      if (c.work && k.bt) add(1.5, 'Có Bluetooth, tiện dùng nhiều thiết bị');
      if (c.wireless) { if (a.wireless) add(2, 'Có kết nối không dây'); else { add(-2); wn('không có kết nối không dây'); } }
    } else if (d.c === 'keyboard') {
      if (c.hall) { if (k.hall) add(4, 'Switch từ tính (Hall Effect)' + (k.rt ? ', có Rapid Trigger' : '') + ' theo hãng'); else add(-3, null); }
      else if ((c.fps || c.pro) && k.hall) add(3, 'Switch từ tính (Hall Effect) có Rapid Trigger, hợp counter-strafe (theo thông số hãng)');
      if (c.fps || c.pro || c.mini) { if (k.layout && k.layout <= 75) add(2, 'Layout gọn ' + k.layout + '%, nhiều chỗ lướt chuột'); if (a.poll >= 4000) add(1, 'Polling rate tới ' + a.poll + 'Hz'); }
      if (c.mmo || c.work) { if (k.layout >= 75) add(1.5, 'Layout ' + k.layout + '% còn đủ phím chức năng'); if (a.wireless) add(1, 'Có kết nối không dây'); }
      if (c.typing || c.quiet || c.work) {
        if (k.gasket) add(1.5, 'Gasket mount' + (k.foam ? ' + lớp tiêu âm' : '') + ': thường êm, dễ chịu khi gõ (suy luận)');
        else if (k.foam) add(1, 'Có lớp tiêu âm');
        if (k.plate === 'PC') add(0.5, null);
        if (k.hall && (c.typing || c.quiet)) { add(-1); wn('switch từ tính: nên chỉnh actuation sâu hơn và tắt RT khi gõ'); }
        if ((c.typing || c.quiet) && !k.gasket && !k.foam && (K(slug).unk || []).indexOf('foam') >= 0) wn('chưa có thông tin cấu trúc/tiêu âm');
      }
      if (c.rgb) { if (a.rgb) add(2, 'Có đèn RGB'); else add(-1); }
      if (c.hot) { if (a.hotswap) add(2, 'Hỗ trợ thay switch (hot-swap)'); }
      if (c.wireless) { if (a.wireless) add(2, 'Có kết nối không dây'); else { add(-2); wn('không có kết nối không dây'); } }
    } else if (d.c === 'headset') {
      if (c.iem) { if (k.iem) add(3, 'Tai nghe nhét tai (IEM)'); else add(-2); }
      if (c.over) { if (!k.iem) add(3, 'Tai nghe chụp tai'); else add(-2); }
      if (c.wireless) { if (a.wireless) add(2, 'Có kết nối không dây'); else add(-2); }
      if (c.pos || c.fps) { if (k.pos) add(c.pos ? 2 : 1.2, 'Hãng định hướng gaming/định vị âm thanh (thông tin từ hãng, chưa có đánh giá độc lập)'); else if (c.pos) wn('chưa có thông tin về định vị âm thanh'); }
      if (c.voice) {
        if (k.mic === 'yes') add(3, 'Có micro' + (K(slug).lat ? '' : ''));
        else if (k.mic === 'dsp') { add(1, 'Có micro ở phiên bản DSP'); wn('micro chỉ có ở phiên bản DSP'); }
        else { add(-1); wn('catalog chưa ghi thông tin micro'); }
      }
      if (c.long) { if (k.iem) add(0.5, 'Nhỏ gọn, không đè lên đầu khi đeo lâu (suy luận)'); else wn('chưa có trọng lượng và lực kẹp để đánh giá độ thoải mái khi đeo lâu'); }
      if (c.small) { if (k.ergo) add(2, 'Hãng ghi thiết kế công thái học'); if (k.iem) wn('chưa có kích thước vỏ, nên xem ảnh/hỏi shop'); }
      if (c.fps && k.iem) add(0.5, 'Nhỏ gọn, tiện khi chơi lâu');
      if (c.wireless === false && c.fps && k.wl24) add(0, null);
    } else if (d.c === 'mousepad') {
      if (c.fps || c.pro) add(1, 'Bề mặt ' + (k.surface || 'control') + ', hợp người cần kiểm soát/dừng tâm (suy luận, không phải ai cũng cần control)');
      wn('chưa có kích thước, độ dày và base');
    }
    /* tinh chỉnh theo lượt trước */
    if (c.pb && c.pb[d.c]) { if (d.p) { if (d.p[0] >= c.pb[d.c]) add(-100); else add(1.5, 'Rẻ hơn món trước'); } else { add(-3); wn('chưa có giá để so sánh'); } }
    if (c.wb && c.wb[d.c]) { if (a.w) { if (a.w >= c.wb[d.c]) add(-100); else add(2, 'Nhẹ hơn món trước, khoảng ' + a.w + 'g'); } else { add(-3); wn('chưa có trọng lượng để so sánh'); } }
    var nn = norm(d.n); nn.split(/\s+/).forEach(function (w) { if (w.length >= 3 && !/^\d+$/.test(w) && c.t && c.t.indexOf(w) >= 0) add(1.5, null); });
    if (d.p) {
      if (c.budget != null) {
        if (d.p[1] <= c.budget) add(2, 'Giá ' + d.pd + ', trong ngân sách'); else if (d.p[0] <= c.budget) add(0.5, 'Giá ' + d.pd + ', sát ngân sách'); else add(-100);
      }
      if (c.cheap) s += 2 - Math.min(2, d.p[0] / 750000);
    } else { wn('chưa có giá, cần hỏi shop'); if (c.budget != null) add(-3); }
    return { slug: slug, s: s, why: why, warn: warn, p: d.p };
  }

  function pick(c, n0) {
    var out = [], overBudget = false, none = [];
    c.want.forEach(function (cat) {
      if (c.owned && c.owned[cat]) return;
      var sc = Object.keys(D).filter(function (k) { return D[k].c === cat && (c.exclude || []).indexOf(k) < 0; }).map(function (k) { return score(k, c); });
      sc.sort(function (x, y) { return y.s - x.s || ((x.p ? x.p[0] : 9e9) - (y.p ? y.p[0] : 9e9)); });
      var ok = sc.filter(function (x) { return x.s > -5; });
      if (!ok.length && (c.pb || c.wb || (c.exclude && c.exclude.length))) { none.push(cat); return; }
      if (c.budget != null && !ok.length && sc.length) { overBudget = true; ok = sc.slice().sort(function (x, y) { return (x.p ? x.p[0] : 9e9) - (y.p ? y.p[0] : 9e9); }).slice(0, 1); }
      var n = n0 || (c.explicit && c.want.length === 1 ? 3 : 1);
      ok.slice(0, n).forEach(function (x) { out.push(x); });
    });
    return { picks: out, overBudget: overBudget, none: none };
  }
  function ref(x) { return { slug: x.slug, reasons: x.why.slice(0, 4), warn: x.warn.slice(0, 2) }; }

  /* ---------- tóm tắt, bảng so sánh ---------- */
  function summaryText(req, c) {
    var bits = [];
    if (c.explicit) bits.push('tìm ' + c.want.filter(function (x) { return !(c.owned && c.owned[x]); }).map(function (x) { return CATS[x]; }).join(', '));
    if (req.need) bits.push('nhu cầu ' + req.need); else if (c.game) bits.push('chơi ' + c.game.charAt(0).toUpperCase() + c.game.slice(1)); else if (c.fps) bits.push('chơi FPS'); else if (c.moba) bits.push('chơi MOBA'); else if (c.mmo) bits.push('chơi MMO'); else if (c.work) bits.push('vừa chơi vừa làm việc');
    if (c.claw) bits.push('cầm claw'); if (c.palm) bits.push('cầm palm'); if (c.fingertip) bits.push('cầm fingertip'); if (c.hand) bits.push('tay ' + c.hand + 'cm');
    if (c.light) bits.push('ưu tiên nhẹ'); if (c.wireless) bits.push('không dây'); if (c.rgb) bits.push('có RGB'); if (c.hot) bits.push('hot-swap'); if (c.cheap) bits.push('giá tốt');
    if (c.typing) bits.push('gõ văn bản nhiều'); if (c.quiet) bits.push('muốn êm'); if (c.voice) bits.push('cần mic để giao tiếp'); if (c.long) bits.push('đeo lâu mỗi ngày'); if (c.small) bits.push('tai nhỏ/dễ đau');
    var ow = Object.keys(c.owned || {}).filter(function (x) { return c.owned[x]; }); if (ow.length) bits.push('đã có ' + ow.map(function (x) { return CATS[x]; }).join(', '));
    if (c.budget != null) bits.push('ngân sách khoảng ' + money(c.budget));
    return bits.length ? 'Mình hiểu bạn đang ' + bits.join(', ') + '.' : 'Mình chưa thấy nhiều thông tin nên gợi ý các món tiêu biểu trước.';
  }

  var DASH = '—';
  function specRows(items) {
    var cat = D[items[0]].c, rows = [], dash = DASH;
    var add = function (label, fn) { var v = items.map(fn); if (v.some(function (x) { return x !== dash; })) rows.push([label].concat(v)); };
    rows.push(['Giá'].concat(items.map(priceTxt)));
    if (cat === 'mouse') {
      add('Trọng lượng (bản nhẹ nhất)', function (s) { return D[s].a.w ? '~' + D[s].a.w + 'g' : dash; });
      add('Kích thước (D × R × C)', function (s) { var k = K(s); return k.len ? k.len + ' × ' + k.wid + ' × ' + k.hgt + 'mm' : dash; });
      add('Form', function (s) { var h = D[s].a.shape; return h === 'sym' ? 'Đối xứng' : h === 'ergo' ? 'Công thái học' : dash; });
      add('Cảm biến', function (s) { var k = K(s); return k.sensor ? uniq(k.sensor).join(' / ').slice(0, 44) : dash; });
      add('Polling rate', function (s) { return D[s].a.poll ? 'tới ' + D[s].a.poll + 'Hz' : dash; });
      add('Không dây / Bluetooth', function (s) { return D[s].a.wireless ? (K(s).bt ? 'Không dây + Bluetooth' : 'Không dây') : dash; });
      add('Hump / điểm tựa', function () { return 'Chưa có dữ liệu'; });
    } else if (cat === 'keyboard') {
      add('Layout', function (s) { return K(s).layout ? K(s).layout + (K(s).layout === 68 ? ' phím' : '%') : dash; });
      add('Cơ chế switch', function (s) { return K(s).hall ? 'Từ tính (Hall Effect)' : 'Cơ / khác (không ghi từ tính)'; });
      add('Rapid Trigger', function (s) { return K(s).rt ? 'Có' : dash; });
      add('Polling / scan rate', function (s) { var k = K(s); return k.poll || k.scan ? (k.poll ? 'tới ' + k.poll + 'Hz' : '') + (k.poll && k.scan ? ' / ' : '') + (k.scan ? 'scan ' + k.scan : '') : dash; });
      add('Kết nối', function (s) { var k = K(s); return k.wireless ? (k.wl24 ? '2.4GHz' : '') + (k.bt ? (k.wl24 ? ' + ' : '') + 'Bluetooth' : '') + ' + USB' : 'Có dây'; });
      add('Mount / plate / tiêu âm', function (s) { var k = K(s); var b = [k.mount, k.plate, k.foam ? 'có foam' : ''].filter(Boolean); return b.length ? b.join(' · ') : 'Chưa có dữ liệu'; });
      add('Hot-swap', function (s) { return D[s].a.hotswap ? 'Có' : dash; });
    } else if (cat === 'headset') {
      add('Loại', function (s) { return K(s).iem ? 'IEM (nhét tai)' : 'Chụp tai'; });
      add('Driver', function (s) { return K(s).drv || dash; });
      add('Trở kháng / độ nhạy', function (s) { var k = K(s); return k.imp || k.sens ? [k.imp, k.sens].filter(Boolean).join(' · ') : dash; });
      add('Micro', function (s) { var m = K(s).mic; return m === 'yes' ? 'Có' : m === 'dsp' ? 'Chỉ bản DSP' : 'Chưa có dữ liệu'; });
      add('Kết nối', function (s) { var k = K(s); return k.wireless ? '2.4GHz / Bluetooth / có dây' : 'Có dây'; });
      add('Độ trễ', function (s) { return K(s).lat || dash; });
    } else {
      add('Bề mặt', function (s) { return K(s).surface || dash; });
      add('Kích thước / base', function () { return 'Chưa có dữ liệu'; });
    }
    return rows;
  }
  function compareTable(slugs) {
    var items = slugs.filter(function (k) { return D[k]; }).slice(0, 3); if (items.length < 2) return null;
    var cats = uniq(items.map(function (k) { return D[k].c; }));
    if (cats.length > 1) {
      var rows = [['Giá'].concat(items.map(priceTxt)), ['Loại'].concat(items.map(function (k) { return CATS[D[k].c]; }))];
      return { cols: items.map(function (k) { return D[k].n; }), rows: rows };
    }
    return { cols: items.map(function (k) { return D[k].n; }), rows: specRows(items) };
  }

  /* ---------- kiến thức: tìm khái niệm phù hợp ---------- */
  var COMP = false;
  function compile() {
    if (COMP) return; COMP = true;
    KB.concepts.forEach(function (cn) {
      var mk = function (s) { try { return new RegExp(s); } catch (e) { return null; } };
      cn._r = (cn.req || []).map(mk).filter(Boolean); cn._t = (cn.t || []).map(mk).filter(Boolean);
    });
  }
  function findConcepts(t) {
    compile(); var out = [];
    KB.concepts.forEach(function (cn, i) {
      if (cn._r.length !== (cn.req || []).length || !cn._r.every(function (r) { return r.test(t); })) return;
      var sc = 0; cn._t.forEach(function (r) { if (r.test(t)) sc++; });
      if (sc < (cn.min || 0)) return;
      out.push({ cn: cn, s: sc * 10 - i * 0.01 });
    });
    out.sort(function (x, y) { return y.s - x.s; });
    return out.map(function (x) { return x.cn; });
  }
  var Q_RE = /\?|\bla gi\b|khac (nhau|gi|o diem)|nhu the nao|the nao|\bra sao\b|co can|co nen|co that|thuc su|co phai|tai sao|vi sao|tot hon|hay hon|nen chon|nen dung|co tac dung|co huu ich|duoc khong|co phu hop|giai thich|nen mua|\bkhac\b/;
  function isQuestion(t) { return Q_RE.test(t); }

  /* cm/360 từ DPI + sens (Valorant hệ số 0.07, CS2 0.022) */
  function cm360(c) {
    if (!c.dpi || !c.sens) return null;
    var yaw = c.game === 'cs2' ? 0.022 : 0.07;
    return 360 / (c.dpi * c.sens * yaw) * 2.54;
  }

  /* câu cá nhân hoá theo hồ sơ khách */
  function personal(cn, c) {
    var out = [], g = c.game ? c.game.charAt(0).toUpperCase() + c.game.slice(1) : '';
    var he = Object.keys(D).filter(function (k) { return D[k].c === 'keyboard' && K(k).hall && D[k].p; });
    if (cn.id === 'kb-rapid-trigger') {
      if (c.game === 'valorant' || c.game === 'cs2') out.push('Bạn chơi ' + g + ': counter-strafe là chỗ RT giúp rõ nhất, nhưng thứ tự ưu tiên vẫn là sens, crosshair placement rồi mới tới RT (suy luận chung).');
      else if (c.fps) out.push('Bạn chơi FPS: RT hữu ích khi bạn hay counter-strafe; nếu chủ yếu chơi thể loại khác thì lợi ích nhỏ hơn.');
      if (c.typing) out.push('Bạn cũng gõ nhiều: nên có profile riêng tắt RT khi gõ.');
      if (he.length) { var lo = Math.min.apply(null, he.map(function (k) { return D[k].p[0]; })); out.push('Trong catalog có ' + he.length + ' bàn phím từ tính; mức giá thấp nhất hiện khoảng ' + money(lo) + ' (dạng khoảng giá, cần xác nhận với shop).'); }
    }
    if (cn.id === 'kb-hall-need' || cn.id === 'kb-hall-vs-mech') {
      if (c.budget != null) out.push('Ngân sách bạn nêu: khoảng ' + money(c.budget) + (c.want.length > 1 || !c.explicit ? ' (nếu đây là ngân sách cho cả bộ thì bàn phím chỉ nên chiếm một phần)' : ' cho bàn phím') + '.');
      if (c.game === 'valorant' || c.game === 'cs2') out.push('Bạn chơi ' + g + ': đây là nhóm game hưởng lợi nhiều nhất từ Rapid Trigger, nhưng người mới vẫn nên coi RT là phần thêm, không phải nền tảng.');
    }
    if (cn.id === 'kb-polling-8k' && c.fps) out.push('Với ' + (g || 'FPS') + ', 1000Hz đã đủ cho phần lớn người chơi; 8000Hz chỉ nên cân nhắc nếu mẫu đó cũng tốt ở các mặt khác và giá không chênh nhiều.');
    if (cn.id === 'pad-size') {
      var v = cm360(c);
      if (v) out.push('Với DPI ' + c.dpi + ' và sens ' + c.sens + ' (' + (c.game === 'cs2' ? 'CS2' : 'Valorant') + '), bạn cần khoảng ' + v.toFixed(0) + 'cm để xoay 360°, tức khoảng ' + (v / 2).toFixed(0) + 'cm cho 180°. Nên chọn bề mặt rộng ít nhất ' + Math.ceil(v / 2 + 8) + 'cm theo chiều ngang (tính toán từ công thức, chưa tính phong cách di chuột của bạn).');
      else out.push('Bạn nói DPI thấp nhưng chưa cho sens in-game, nên mình chưa tính được cm/360. Bạn cho mình DPI và sens (ví dụ 800 DPI, sens 0.4) nhé.');
    }
    if (cn.id === 'hs-mic' && c.long) out.push('Bạn đeo nhiều giờ mỗi ngày: ngoài mic, hãy cân nhắc trọng lượng và lực kẹp; catalog chưa có hai thông số này cho headset chụp tai.');
    if (cn.id === 'iem-footsteps' && c.voice) out.push('Bạn cần cả mic: IEM thường dùng mic nhỏ trên dây, thường kém mic boom của headset (nhận xét chung); xem thêm mục micro.');
    if (cn.id === 'iem-small-ears' && c.long) out.push('Bạn đeo lâu: ưu tiên vỏ gọn và eartip đúng cỡ hơn cả chất âm.');
    return out;
  }

  /* gắn sản phẩm trong catalog vào câu trả lời kiến thức */
  function attachBlock(att, c0) {
    var c = clone(c0), lines = [], lineTitle = '', products = [], warnAll = [];
    var top = function (cat, n, flags) {
      var cc = clone(c); cc.want = [cat]; cc.explicit = true; cc.owned = {}; Object.keys(flags || {}).forEach(function (f) { cc[f] = flags[f]; });
      var r = pick(cc, n); return r.picks;
    };
    var each = function (cat, fn) { Object.keys(D).filter(function (k) { return D[k].c === cat; }).forEach(function (k) { var l = fn(k); if (l) lines.push(l); }); };
    if (att === 'kb-hall') products = top('keyboard', 3, { hall: true }).filter(function (x) { return K(x.slug).hall; }).map(ref);
    else if (att === 'kb-hall-both') {
      var he = top('keyboard', 9, { hall: false, fps: true }), isHe = function (x) { return K(x.slug).hall; };
      var a = he.filter(isHe).slice(0, 2), b = he.filter(function (x) { return !isHe(x) && x.s > -5; }).slice(0, 2);
      products = a.concat(b).map(function (x) { var r = ref(x); r.reasons = [isHe(x) ? 'Nhóm Hall Effect (có RT)' : 'Nhóm bàn phím cơ thông thường (không ghi RT)'].concat(r.reasons).slice(0, 4); return r; });
    }
    else if (att === 'kb-typing') products = top('keyboard', 3, { typing: true, quiet: true, work: true }).map(ref);
    else if (att === 'kb-layout') {
      var groups = {};
      each('keyboard', function (k) { var l = K(k).layout; if (!l) return null; var g = l === 68 ? '68 phím' : l + '%'; (groups[g] = groups[g] || []).push(D[k].n); return null; });
      Object.keys(groups).forEach(function (g) { lines.push(g + ': ' + groups[g].join(', ')); });
      lineTitle = 'Layout của các bàn phím trong catalog';
    }
    else if (att === 'kb-polling') {
      each('keyboard', function (k) { var kk = K(k); return kk.poll || kk.scan ? D[k].n + ': ' + (kk.poll ? 'polling tới ' + kk.poll + 'Hz' : 'polling chưa có dữ liệu') + (kk.scan ? ', scan rate ' + kk.scan : '') + ' (theo hãng)' : null; });
      each('mouse', function (k) { return D[k].a.poll ? D[k].n + ': polling tới ' + D[k].a.poll + 'Hz' + (/tùy receiver/i.test(JSON.stringify(D[k].s)) ? ' (tùy receiver)' : '') : null; });
      lineTitle = 'Polling rate theo thông số trong catalog (chưa có dữ liệu đo độ trễ thực tế)';
    }
    else if (att === 'iem-foot') products = top('headset', 3, { pos: true, fps: true, over: false }).map(function (x) { var r = ref(x); r.warn = (r.warn.indexOf('chưa có đánh giá') < 0 ? ['chưa có đánh giá/đo độc lập về chất âm và imaging'] : []).concat(r.warn).slice(0, 2); return r; });
    else if (att === 'iem-fit') products = top('headset', 3, { small: true, iem: true }).filter(function (x) { return K(x.slug).iem; }).map(ref);
    else if (att === 'iem-all') {
      each('headset', function (k) { var kk = K(k); return kk.iem ? D[k].n + ': ' + (kk.drv || 'chưa ghi cấu hình driver') + (kk.imp ? ', ' + kk.imp : '') + ' (theo hãng)' : null; });
      lineTitle = 'Cấu hình driver của các IEM trong catalog';
    }
    else if (att === 'iem-conn') {
      each('headset', function (k) {
        var kk = K(k), d = D[k], parts = [];
        if (!kk.iem) return null;
        parts.push(kk.detach ? 'chân 2-pin tháo rời' : 'dây liền');
        if (kk.imp) parts.push(kk.imp); if (kk.sens) parts.push('độ nhạy ' + kk.sens); else parts.push('chưa có độ nhạy');
        var sp = d.s.filter(function (r) { return /đầu cắm|kèm theo|kết nối/i.test(r[0]); }).map(function (r) { return r[1]; });
        if (sp.length) parts.push(sp.join('; '));
        if (kk.dac) parts.push('có adapter/dây chuyển kèm theo hãng');
        return d.n + ': ' + parts.join(' · ');
      });
      lineTitle = 'Kết nối của các IEM trong catalog';
    }
    else if (att === 'hs-mix') {
      var i1 = top('headset', 1, { iem: true, fps: true, pos: true }), i2 = top('headset', 1, { over: true });
      products = i1.concat(i2).map(ref);
    }
    else if (att === 'hs-over') products = top('headset', 1, { over: true }).filter(function (x) { return !K(x.slug).iem; }).map(ref);
    else if (att === 'hs-wl') {
      each('headset', function (k) { var kk = K(k); return kk.wireless ? D[k].n + ': ' + [kk.wl24 ? '2.4GHz' : '', kk.bt ? 'Bluetooth' : '', 'USB-C có dây'].filter(Boolean).join(' / ') + (kk.lat ? ', độ trễ ' + kk.lat : ', chưa có độ trễ') : null; });
      lineTitle = 'Headset không dây trong catalog'; if (!lines.length) lines.push('Catalog hiện chỉ có headset có dây và IEM có dây; chưa có mẫu 2.4GHz.');
    }
    else if (att === 'hs-mic') products = top('headset', 3, { voice: true }).map(ref);
    else if (att === 'pad') products = top('mousepad', 1, { fps: true }).map(ref);
    return { products: products, lines: lines, lineTitle: lineTitle };
  }

  /* ---------- gợi ý nút bấm ---------- */
  function chipsFor(c, picks) {
    var ch = [], cats = c.want, has1 = function (cat) { return cats.indexOf(cat) >= 0; };
    if (picks.length >= 2) ch.push({ label: 'So sánh các món này', act: 'compare' });
    if (c.budget == null) ch.push({ label: 'Dưới 500k', act: 'budget:500000' }, { label: '500k – 1 triệu', act: 'budget:1000000' }, { label: 'Trên 1 triệu', act: 'budget:2000000' });
    if (has1('mouse') && !c.wb) ch.push({ label: 'Nhẹ hơn', act: 'lighter' });
    if (!c.pb) ch.push({ label: 'Rẻ hơn', act: 'cheaper' });
    if (!c.wireless && (has1('mouse') || has1('keyboard') || has1('headset'))) ch.push({ label: 'Phải không dây', act: 'wireless' });
    if (has1('keyboard') && !c.rgb) ch.push({ label: 'Có RGB', act: 'rgb' });
    if (has1('keyboard') && !c.hot) ch.push({ label: 'Hot-swap', act: 'hot' });
    if (cats.length === 1) ['mouse', 'keyboard', 'headset'].filter(function (x) { return !has1(x); }).forEach(function (x) { ch.push({ label: 'Thêm ' + CATS[x], act: 'add:' + x }); });
    ch.push({ label: 'Xem thêm lựa chọn khác', act: 'more' });
    return ch.slice(0, 7);
  }
  function conceptChips(cn) { return (cn.chips || []).map(function (x) { return { label: x.l, act: 'q:' + x.q }; }); }

  /* ---------- ngữ cảnh hội thoại ---------- */
  var lastCn = null;
  var mem = null; /* {c: ràng buộc, picks, shown, pending} */
  document.addEventListener('gear-ai:reset', function () { mem = null; lastCn = null; });
  function remember(c, picks, follow, shownAdd) {
    var prev = mem;
    var shown = ((follow && prev) ? prev.shown : []).concat(shownAdd || picks).filter(function (x, i, a) { return a.indexOf(x) === i; });
    mem = { c: clone(c), picks: picks, shown: shown, pending: null }; mem.c.exclude = [];
  }
  function copyFlags(a, b) { FLAGS.forEach(function (k) { if (b[k]) a[k] = true; }); ['game', 'hand', 'dpi', 'sens'].forEach(function (k) { if (a[k] == null && b[k] != null) a[k] = b[k]; }); var o = clone(b.owned || {}); Object.keys(a.owned || {}).forEach(function (k) { o[k] = true; }); a.owned = o; return a; }

  /* ---------- build cả bộ theo ngân sách ---------- */
  function plan(c) {
    var cats = c.want.filter(function (x) { return !(c.owned && c.owned[x]); }), B = c.budget;
    var c2 = clone(c); c2.budget = null; c2.cheap = false; c2.pb = c2.wb = null;
    var cand = {};
    cats.forEach(function (cat) {
      cand[cat] = Object.keys(D).filter(function (k) { return D[k].c === cat && D[k].p && (c.exclude || []).indexOf(k) < 0; }).map(function (k) { return score(k, c2); }).filter(function (x) { return x.s > -5; })
        .sort(function (x, y) { return y.s - x.s; }).slice(0, 8);
    });
    var prioW = function (cat) { return c.prio === cat ? 3 : 1; };
    function search(catList, weightFn) {
      var best = null, maybe = null;
      (function rec(i, ch, lo, hi, val) {
        if (i === catList.length) {
          var o = val - 0.8 * (hi / B), cur = { items: ch.slice(), lo: lo, hi: hi, val: o };
          if (hi <= B) { if (!best || o > best.val) best = cur; } else if (lo <= B) { if (!maybe || o > maybe.val) maybe = cur; }
          return;
        }
        var cat = catList[i];
        (cand[cat] || []).forEach(function (x) { ch.push(x); rec(i + 1, ch, lo + x.p[0], hi + x.p[1], val + Math.max(-3, Math.min(12, x.s)) * weightFn(cat)); ch.pop(); });
      })(0, [], 0, 0, 0);
      return best ? { r: best, certain: true } : maybe ? { r: maybe, certain: false } : null;
    }
    var main = cats.every(function (cat) { return cand[cat].length; }) ? search(cats, prioW) : null;
    var minTot = 0; cats.forEach(function (cat) { if (cand[cat].length) minTot += Math.min.apply(null, cand[cat].map(function (x) { return x.p[0]; })); });
    var alts = [];
    if (main && cats.length > 1) cats.forEach(function (cat) {
      var cur = main.r.items.filter(function (x) { return D[x.slug].c === cat; })[0], others = main.r.hi - cur.p[1];
      var opts = (cand[cat] || []).filter(function (x) { return x.slug !== cur.slug && others + x.p[1] <= B && x.s >= cur.s - 0.01; }).sort(function (x, y) { return y.s - x.s || y.p[1] - x.p[1]; });
      if (opts.length) alts.push({ cat: cat, from: cur, to: opts[0], hi: others + opts[0].p[1], lo: main.r.lo - cur.p[0] + opts[0].p[0] });
    });
    return { cats: cats, main: main, alts: alts, minTot: minTot, cand: cand };
  }

  function buildReply(req, c, ctx) {
    lastCn = null;
    var B = c.budget, text = summaryText(req, c), P = plan(c), sections = [], chips = [], products = [];
    if (!P.cats.length) return { reply: 'Bạn đã có đủ các món bạn nêu rồi. Bạn muốn nâng cấp món nào (chuột, bàn phím, tai nghe hay lót chuột)?', products: [], chips: [{ label: 'Bàn phím', act: 'q:mình muốn nâng cấp bàn phím' }, { label: 'Tai nghe', act: 'q:mình muốn nâng cấp tai nghe' }, { label: 'Lót chuột', act: 'q:mình muốn nâng cấp lót chuột' }] };
    if (!P.main) {
      /* không đủ tiền cho đủ bộ: gợi ý bỏ bớt món / hoặc chưa có dữ liệu giá */
      var nop = P.cats.filter(function (x) { return !P.cand[x].length; });
      var rep = text + '\n\n';
      if (nop.length) rep += 'Mình chưa có đủ sản phẩm có giá và phù hợp trong catalog cho: ' + nop.map(function (x) { return CATS[x]; }).join(', ') + '. ';
      else rep += 'Ngân sách ' + money(B) + ' chưa đủ cho đủ ' + P.cats.length + ' món (mức thấp nhất trong catalog cho cả bộ khoảng ' + money(P.minTot) + '). ';
      var res = pick(Object.assign(clone(c), { want: P.cats.filter(function (x) { return P.cand[x].length; }), budget: B }), 1);
      rep += 'Phương án hợp lý: ưu tiên món ảnh hưởng nhất tới trải nghiệm trước và mua phần còn lại sau, hoặc tăng ngân sách. Dưới đây là món phù hợp nhất cho từng loại trong khả năng ngân sách:';
      var sl = res.picks.map(function (x) { return x.slug; });
      remember(c, sl, ctx.follow);
      return { reply: rep, note: NOTE, products: res.picks.map(ref), chips: P.cats.map(function (x) { return { label: 'Ưu tiên ' + CATS[x], act: 'prio:' + x }; }).concat([{ label: 'Tăng ngân sách lên 2 triệu', act: 'budget:2000000' }]).slice(0, 5), chipsTitle: 'Tinh chỉnh tiếp:' };
    }
    var items = P.main.r.items, lo = P.main.r.lo, hi = P.main.r.hi;
    var rep2 = text + ' Mình xếp một bộ gồm ' + items.length + ' món trong catalog:';
    var tot = 'Tổng ước tính: ' + rangeTxt(lo, hi) + (up(hi) <= B ? ', nằm trong ngân sách ' + money(B) + '.' : ', có thể vượt ' + money(B) + ' nếu giá chốt ở mức cao của khoảng (giá dạng 3xxk là khoảng 300–399k); hãy xác nhận giá với shop.');
    var alloc = items.map(function (x) { var d = D[x.slug]; return CATS[d.c].charAt(0).toUpperCase() + CATS[d.c].slice(1) + ': ' + d.n + ' (' + d.pd + ', khoảng ' + Math.round(x.p[0] / B * 100) + (x.p[0] !== x.p[1] ? '–' + Math.round(x.p[1] / B * 100) : '') + '% ngân sách)'; });
    sections.push({ h: 'Phân bổ ngân sách', ul: alloc.concat([tot]), pos: 'after' });
    var why = [];
    if (c.fps || c.game) why.push('Mình chọn theo độ phù hợp với nhu cầu chứ không chọn món đắt nhất của từng loại: với FPS, chuột nhẹ và có polling cao, bàn phím gọn (ưu tiên có Rapid Trigger nếu vừa ngân sách) và tai nghe nghe rõ chi tiết cùng nhau tạo thành trải nghiệm tốt (suy luận chung, không phải kết luận đo đạc).');
    else if (c.work) why.push('Vì bạn vừa chơi vừa làm việc, mình ưu tiên món linh hoạt: không dây/Bluetooth, layout còn phím chức năng, gõ dễ chịu, mic dùng được (suy luận).');
    else why.push('Mình chưa biết bạn chơi game gì nên chọn theo độ phù hợp chung và giá; hãy cho mình biết game/nhu cầu để chọn sát hơn.');
    if (items.some(function (x) { return x.warn.length; })) why.push('Món nào thiếu dữ liệu (ví dụ chưa có hump, kích thước vỏ IEM, chất âm đo đạc) mình ghi rõ trong thẻ sản phẩm thay vì đoán.');
    sections.push({ h: 'Vì sao phân bổ như vậy', ul: why, pos: 'after' });
    var leftover = B - up(hi), pad = D['chosen-pad'];
    if (hi <= B) {
      var tips = [];
      if (leftover >= 100000) tips.push('Còn dư khoảng ' + money(leftover) + ' (tính theo giá cao nhất của khoảng).');
      if (pad && !(c.owned && c.owned.mousepad) && c.want.indexOf('mousepad') < 0 && leftover >= pad.p[0] && (c.fps || c.game)) tips.push('Nếu muốn thêm lót chuột: ' + pad.n + ' (' + pad.pd + ', bề mặt control). Catalog chưa có kích thước/độ dày của lót này nên cần hỏi shop trước khi quyết định.');
      if (tips.length) sections.push({ h: 'Phần còn lại', ul: tips, pos: 'after' });
    } else rep2 += '\n\nTổng giá cao nhất của khoảng giá có thể vượt ngân sách; nếu giá chốt thấp thì vẫn nằm trong ngân sách.';
    var altLines = P.alts.slice(0, 3).map(function (al) {
      return 'Nếu muốn ưu tiên ' + CATS[al.cat] + ': đổi ' + D[al.from.slug].n + ' sang ' + D[al.to.slug].n + ' (' + D[al.to.slug].pd + (al.to.why[0] ? '; ' + al.to.why[0] : '') + '); tổng khoảng ' + rangeTxt(al.lo, al.hi) + '.';
    });
    if (altLines.length) sections.push({ h: 'Phương án thay thế', ul: altLines, pos: 'after' });
    P.cats.forEach(function (x) { chips.push({ label: 'Ưu tiên ' + CATS[x], act: 'prio:' + x }); });
    chips.push({ label: 'Rẻ hơn', act: 'cheaper' }, { label: 'Xem thêm lựa chọn khác', act: 'more' });
    var o = items.map(function (x) { return x.slug; });
    remember(c, o, ctx.follow);
    return { reply: rep2, sections: sections, note: NOTE, products: items.map(ref), chips: chips.slice(0, 7), chipsTitle: 'Tinh chỉnh tiếp:', title: 'Bộ gear gợi ý' };
  }

  /* ---------- trả lời câu hỏi kiến thức (có thể kèm sản phẩm) ---------- */
  function conceptReply(cns, req, c, mode) {
    lastCn = cns[0].id;
    var cn = cns[0], sec = [], att = attachBlock(cn.attach, c), extra = personal(cn, c);
    var cLoc = clone(c);
    if (mode === 'rec') {
      sec.push({ h: 'Điều cần lưu ý', ul: cn.pts.slice(0, 3) });
      if (cn.tr) sec.push({ h: 'Đánh đổi / lưu ý', p: cn.tr });
    } else {
      sec.push({ h: 'Điểm chính', ul: cn.pts });
      if (cn.tr) sec.push({ h: 'Đánh đổi / lưu ý', p: cn.tr });
    }
    if (extra.length) sec.push({ h: 'Với trường hợp của bạn', ul: extra, tone: 'you' });
    if (att.lines.length) sec.push({ h: att.lineTitle || 'Trong catalog', ul: att.lines, pos: 'after' });
    var slugs = att.products.map(function (x) { return x.slug; });
    if (slugs.length) {
      cLoc.want = uniq(att.products.map(function (x) { return D[x.slug].c; })); cLoc.explicit = true;
      remember(Object.assign(cLoc, { exclude: [] }), slugs, false);
      if (mem) mem.c.want = cLoc.want;
    }
    var chips = conceptChips(cn).concat(cns.slice(1, 3).map(function (x) { return { label: x.title, act: 'q:' + (x.chips && x.chips[0] ? x.chips[0].q : x.title) }; }));
    var lead = mode === 'rec' ? summaryText(req, c) + ' ' + cn.a : cn.a;
    var more = '';
    if (slugs.length) more = '\n\nCác sản phẩm trong catalog liên quan:';
    var res = { title: cn.title, reply: lead + more, sections: sec, products: att.products, chips: chips.slice(0, 6), chipsTitle: 'Hỏi tiếp:', note: NOTE };
    if (slugs.length >= 2 && cn.attach !== 'kb-hall-both') res.chips.unshift({ label: 'So sánh các món này', act: 'compare' });
    if (!slugs.length && !att.lines.length) res.note = 'Đây là kiến thức nền, không phải thông số sản phẩm. ' + NOTE;
    if (!c.explicit && mode !== 'rec' && !slugs.length) res.chips.push({ label: 'Gợi ý sản phẩm hợp tôi', act: 'q:gợi ý giúp mình gear phù hợp' });
    return res;
  }

  /* ---------- so sánh 2 sản phẩm + gợi ý món hợp hơn ---------- */
  function compareReply(slugs, c, req) {
    slugs = slugs.slice(0, 3);
    var tbl = compareTable(slugs), cats = uniq(slugs.map(function (k) { return D[k].c; })), sec = [], rep;
    if (cats.length > 1) {
      rep = 'Hai món này khác loại (' + cats.map(function (x) { return CATS[x]; }).join(' và ') + '), nên không phải lựa chọn thay thế cho nhau: bạn thường cần cả hai. Mình chỉ so được giá; nếu bạn muốn chọn giữa các món cùng loại, hãy cho mình hai tên cùng loại.';
      remember(c, slugs, false);
      return { reply: rep, compare: tbl, products: slugs.map(function (k) { return { slug: k, reasons: [], warn: [] }; }), chips: [], note: NOTE, title: 'So sánh' };
    }
    var sc = slugs.map(function (k) { var cc = clone(c); cc.budget = null; return score(k, cc); });
    var known = c.fps || c.game || c.work || c.claw || c.palm || c.fingertip || c.hand || c.light || c.wireless || c.typing || c.voice || c.pos || c.small;
    var sorted = sc.slice().sort(function (x, y) { return y.s - x.s; });
    var gap = sorted[0].s - sorted[1].s;
    if (known && gap >= 1.5) {
      rep = 'Theo thông tin bạn đã cho (' + summaryText(req, c).replace(/^Mình hiểu bạn đang /, '').replace(/\.$/, '') + '), ' + D[sorted[0].slug].n + ' hợp hơn một chút.';
      sec.push({ h: 'Vì sao nghiêng về ' + D[sorted[0].slug].n, ul: sorted[0].why.slice(0, 4).concat(sorted[0].why.length ? [] : ['Điểm số cao hơn theo tiêu chí bạn nêu (thông số trong catalog).']) });
      sec.push({ h: D[sorted[1].slug].n + ' hợp hơn nếu', ul: sorted[1].why.length ? sorted[1].why.slice(0, 3) : ['Bạn ưu tiên tiêu chí khác ngoài những điều đã nêu (ví dụ giá hoặc thương hiệu).'] });
    } else {
      rep = 'Mình chưa đủ dữ liệu để chọn chắc một món cho bạn' + (known ? ' vì hai món gần như ngang nhau theo tiêu chí đã nêu' : ' vì bạn chưa nói game, kiểu cầm, kích thước tay hoặc ngân sách') + '. Dưới đây là so sánh theo thông số có thật và điều kiện để chọn:';
      sc.forEach(function (x) {
        var d = D[x.slug], ul = [];
        if (d.c === 'mouse' && K(x.slug).len) ul.push('Dài ' + K(x.slug).len + 'mm.');
        if (x.why.length) ul = ul.concat(x.why.slice(0, 2));
        if (x.warn.length) ul.push('Lưu ý: ' + x.warn[0] + '.');
        sec.push({ h: d.n + ' hợp nếu bạn ưu tiên', ul: ul.length ? ul : ['Giá ' + priceTxt(x.slug) + ' và các thông số trong bảng.'] });
      });
      if (!known) rep += '\n\nChỉ cần cho mình một thông tin: bạn chơi game gì và cầm chuột kiểu nào (claw/palm/fingertip), mình sẽ chốt giúp.';
    }
    sec.push({ h: 'Dữ liệu còn thiếu', ul: uniq([].concat.apply([], slugs.map(function (k) { return unkText(k, D[k].c === 'mouse' ? ['hump', 'dims', 'weight'] : D[k].c === 'keyboard' ? ['mount', 'foam', 'feel'] : ['sig', 'imaging', 'mic']).map(function (u) { return D[k].n + ': chưa có ' + u; }); }))).slice(0, 6), pos: 'after' });
    remember(c, slugs, false);
    return { title: 'So sánh', reply: rep, sections: sec, compare: tbl, products: slugs.map(function (k) { return { slug: k, reasons: [], warn: [] }; }), chips: [{ label: 'Cả bộ gear', act: 'q:build cả bộ gear cho mình' }], chipsTitle: 'Tinh chỉnh tiếp:', note: NOTE };
  }

  /* ---------- câu hỏi về các món vừa gợi ý ("con nào ... hơn") ---------- */
  var REF_ATTR = [
    { re: /diem tua|long ban tay|\bhump\b|\bcao\b|thap hon|chieu cao/, name: 'chiều cao thân', get: function (s) { return K(s).hgt || null; }, unit: 'mm', hi: true, hump: true },
    { re: /nhe|\bnang\b|trong luong/, name: 'trọng lượng', get: function (s) { return D[s].a.w || null; }, unit: 'g', hi: false },
    { re: /\bre\b|\bdat\b|gia/, name: 'giá thấp nhất trong khoảng', get: function (s) { return D[s].p ? D[s].p[0] : null; }, unit: 'đ', hi: false, money: true },
    { re: /\bdai\b|\bngan\b/, name: 'chiều dài', get: function (s) { return K(s).len || null; }, unit: 'mm', hi: true },
    { re: /\brong\b|\bhep\b/, name: 'chiều rộng', get: function (s) { return K(s).wid || null; }, unit: 'mm', hi: true },
    { re: /polling/, name: 'polling rate tối đa', get: function (s) { return D[s].a.poll || null; }, unit: 'Hz', hi: true }
  ];
  function refQuestion(t, c) {
    var at = null; REF_ATTR.forEach(function (x) { if (!at && x.re.test(t)) at = x; });
    if (!at || !mem || mem.picks.length < 2) return null;
    var sl = mem.picks.filter(function (s) { return D[s]; });
    var vals = sl.map(function (s) { return { s: s, v: at.get(s) }; });
    var known = vals.filter(function (x) { return x.v != null; });
    var fmt = function (x) { return D[x.s].n + ': ' + (x.v == null ? 'chưa có dữ liệu' : at.money ? money(x.v) : x.v + at.unit); };
    var lines = vals.map(fmt), rep, wantHi = /nhieu hon|cao hon|dai hon|rong hon|lon hon|cao nhat|dai nhat|nhieu|cao/.test(t) || at.hi && !/thap|ngan|hep|it hon/.test(t);
    if (at.name === 'trọng lượng') wantHi = /nang/.test(t); if (at.name.indexOf('giá') === 0) wantHi = /dat/.test(t);
    if (at.hump) {
      rep = 'Catalog chưa có vị trí đỉnh hump hay độ nâng của lưng chuột, nên mình không khẳng định được món nào có điểm tựa lòng bàn tay nhiều hơn. Thông tin duy nhất liên quan là chiều cao thân chuột (đo tổng thể):';
      if (known.length >= 2) {
        var sd = known.slice().sort(function (x, y) { return y.v - x.v; });
        rep += '\n\nSuy luận (không phải thông số): thân cao hơn thường cho cảm giác có chỗ tựa lớn hơn cho lòng bàn tay, nên ' + D[sd[0].s].n + ' (' + sd[0].v + 'mm) có thể nhỉnh hơn ' + D[sd[sd.length - 1].s].n + ' (' + sd[sd.length - 1].v + 'mm). Chênh lệch rất nhỏ và vị trí đỉnh hump còn quan trọng hơn, nên hãy hỏi shop hoặc xem ảnh nghiêng trước khi quyết định.';
      }
    } else if (known.length >= 2) {
      var s2 = known.slice().sort(function (x, y) { return wantHi ? y.v - x.v : x.v - y.v; });
      if (s2[0].v === s2[1].v) rep = 'Theo ' + at.name + ' trong catalog, các món này ngang nhau:';
      else rep = 'Theo ' + at.name + ' trong catalog, ' + D[s2[0].s].n + ' ' + (wantHi ? 'cao/lớn' : 'thấp/nhỏ') + ' hơn:';
    } else rep = 'Catalog chưa đủ dữ liệu về ' + at.name + ' của các món này để so sánh:';
    var ordered = known.length >= 2 ? vals.slice().sort(function (x, y) { return (x.v == null) - (y.v == null) || (wantHi ? y.v - x.v : x.v - y.v); }) : vals;
    return { title: 'Về các món vừa gợi ý', reply: rep, sections: [{ h: at.name.charAt(0).toUpperCase() + at.name.slice(1), ul: lines }], products: ordered.map(function (x) { return { slug: x.s, reasons: [], warn: [] }; }), chips: chipsFor(mem.c, mem.picks).filter(function (x) { return x.act !== 'compare'; }), chipsTitle: 'Tinh chỉnh tiếp:', note: NOTE };
  }

  /* ---------- chuyển nhóm gear ("thế còn tai nghe?") ---------- */
  function catOnly(t) {
    var s = t.replace(/[?.!,]/g, ' ').replace(/\s+/g, ' ').trim(), prev;
    do { prev = s; s = s.replace(/^(?:the|vay|con|roi|va|thi|nua|cho|minh|toi|can|them)\s+/, ''); } while (s !== prev);
    s = s.replace(/\s*(?:thi sao|the nao|thi the nao|sao|nhi|nhe|vay|thi|nua|ra sao)$/, '').replace(/^(?:con\s+)/, '');
    var m = { 'tai nghe': 'headset', iem: 'headset', headset: 'headset', 'ban phim': 'keyboard', chuot: 'mouse', 'lot chuot': 'mousepad', mousepad: 'mousepad' };
    return m[s] || null;
  }

  /* ---------- xử lý chính ---------- */
  function local(req) {
    var c, follow = req.follow || null, extra = '', miss = '';
    if (follow && !mem) follow = null;
    if (follow) {
      c = clone(mem.c); c.exclude = (mem.shown || []).slice();
      var f = follow.split(':'), act = f[0], arg = f[1];
      if (act === 'compare') {
        var tb = compareTable(mem.picks);
        return { reply: tb ? 'Đây là bảng so sánh các món vừa gợi ý, chỉ gồm thông số có trong catalog (dấu — là chưa có thông tin).' : 'Cần ít nhất 2 món để so sánh. Bạn thử thêm loại gear khác hoặc xem thêm lựa chọn nhé.', compare: tb, note: NOTE,
          products: mem.picks.map(function (k) { return { slug: k, reasons: [], warn: [] }; }), chips: chipsFor(mem.c, mem.picks).filter(function (x) { return x.act !== 'compare'; }), chipsTitle: 'Tinh chỉnh tiếp:' };
      }
      c.exclude = [];
      if (act === 'cheaper') { c.pb = c.pb || {}; mem.picks.forEach(function (k) { var d = D[k]; if (d.p) c.pb[d.c] = Math.min(c.pb[d.c] || 9e9, d.p[0]); }); c.cheap = true; extra = 'ưu tiên rẻ hơn món trước'; miss = 'rẻ hơn'; }
      else if (act === 'lighter') { c.wb = c.wb || {}; mem.picks.forEach(function (k) { var d = D[k]; if (d.a.w) c.wb[d.c] = Math.min(c.wb[d.c] || 999, d.a.w); }); c.light = true; extra = 'ưu tiên nhẹ hơn món trước'; miss = 'nhẹ hơn'; }
      else if (act === 'wireless') c.wireless = true;
      else if (act === 'rgb') c.rgb = true;
      else if (act === 'hot') c.hot = true;
      else if (act === 'budget') { c.budget = +arg; c.pb = null; if (mem.pending) { c.want = mem.pending.want; c.explicit = true; } c.bcat = c.want.slice(); }
      else if (act === 'prio') { c.prio = arg; extra = 'ưu tiên ' + (CATS[arg] || arg); if (c.budget == null) c.budget = null; }
      else if (act === 'add') { c.want = c.want.concat(arg).filter(function (x, i, a) { return a.indexOf(x) === i; }); c.explicit = true; }
      else if (act === 'more') { c.exclude = (mem.shown || []).slice(); extra = 'gợi ý các lựa chọn tiếp theo'; miss = 'khác để gợi ý thêm'; }
    } else {
      var raw = req.prompt || '', t = norm(raw);
      /* 1) hỏi về các món vừa gợi ý */
      if (mem && mem.picks.length >= 2 && t.length < 90 && /con nao|cai nao|may con|mau nao|ban nao/.test(t)) { var rq = refQuestion(t, mem.c); if (rq) return rq; }
      /* 2) chuyển nhóm gear, giữ ngữ cảnh */
      var co = mem && t.length < 45 ? catOnly(t) : null;
      if (co) return switchCat(co);
      c = understand(req);
      var named = findProducts(t);
      /* 3) so sánh sản phẩm được nhắc tên */
      if (named.length >= 2 && /so sanh|\bvs\b|\bva\b|\bhay\b|con nao|cai nao|nen chon|khac|hop minh|\bhon\b/.test(t)) {
        var cc = mem && !req.reset ? copyFlags(c, mem.c) : c; return compareReply(named, cc, req);
      }
      if (mem && !req.reset) { var m = mem.c; copyFlags(c, m); if (c.budget == null) { c.budget = m.budget; c.bcat = m.bcat; } if (!c.explicit) { c.want = mem.pending ? mem.pending.want : m.want; c.explicit = m.explicit; } }
      if (c.budget != null && !c.bcat) c.bcat = c.want.slice();
      if (mem && mem.pending && !c.explicit) { c.want = mem.pending.want; c.explicit = true; }
      var cns = findConcepts(t), q = isQuestion(t);
      if (!cns.length && lastCn && (c.dpi || c.sens)) cns = KB.concepts.filter(function (x) { return x.id === lastCn; });
      /* 4) câu hỏi kiến thức / lời nhờ có kèm chủ đề chuyên môn */
      if (cns.length) {
        if (cns[0].cat === 'mousepad' || cns[0].cat === 'iem' || cns[0].cat === 'headset' || cns[0].cat === 'keyboard') {
          var wantCat = { mousepad: 'mousepad', iem: 'headset', headset: 'headset', keyboard: 'keyboard' }[cns[0].cat];
          if (!c.explicit) { c.want = [wantCat]; c.explicit = true; }
        }
        if (cns[0].id === 'iem-footsteps' || cns[0].id === 'iem-games') { if (!c.explicit || c.want.indexOf('headset') < 0) c.want = ['headset']; c.explicit = true; }
        return conceptReply(cns, req, c, q ? 'q' : 'rec');
      }
      /* 5) build cả bộ / gợi ý nhiều món */
      c.build = c.build || has(t, /\bbuild\b|bo gear|ca bo|combo|setup|set up|gear da dung|bo (chuot|phim)/) || (c.explicit && c.want.filter(function (x) { return !(c.owned && c.owned[x]); }).length >= 2);
    }
    var known = c.explicit || req.need || FLAGS.some(function (k) { return c[k]; }) || c.budget != null || Object.keys(c.owned || {}).length;
    if (!known) return { reply: 'Để gợi ý chính xác, bạn cho mình biết thêm: bạn cần loại gear nào (chuột, bàn phím, tai nghe, lót chuột), chơi game gì (FPS, MOBA…) và ngân sách khoảng bao nhiêu nhé. Mình cũng trả lời được các câu hỏi chuyên môn như Rapid Trigger, Hall Effect, IEM, mousepad. Bạn có thể bấm nhanh các lựa chọn bên dưới.',
      products: [], chips: [{ label: 'Chuột cho FPS', act: 'ask:chuột nhẹ cho FPS' }, { label: 'Bàn phím gọn', act: 'ask:bàn phím gọn 65-75%' }, { label: 'Tai nghe nhét tai', act: 'ask:tai nghe nhét tai' }, { label: 'Cả bộ gear', act: 'ask:build cả bộ chuột bàn phím tai nghe' }, { label: 'Rapid Trigger là gì?', act: 'ask:Rapid Trigger thực sự có tác dụng gì' }] };
    var multi = c.want.filter(function (x) { return !(c.owned && c.owned[x]); }).length;
    if (!multi && c.explicit) return { reply: 'Mình thấy bạn đã có các món bạn nêu rồi. Bạn muốn nâng cấp món nào (chuột, bàn phím, tai nghe hay lót chuột)?', products: [], chips: [{ label: 'Bàn phím', act: 'ask:mình muốn nâng cấp bàn phím' }, { label: 'Tai nghe', act: 'ask:mình muốn nâng cấp tai nghe' }, { label: 'Lót chuột', act: 'ask:mình muốn nâng cấp lót chuột' }] };
    if (c.build && multi >= 2 && c.budget != null) return buildReply(req, c, { follow: follow });
    return recommend(req, c, follow, extra, miss, multi);
  }

  function switchCat(cat) {
    var c = clone(mem.c); c.want = [cat]; c.explicit = true; c.build = false; c.pb = c.wb = null; c.exclude = []; c.prio = null;
    var inScope = !c.budget || (c.bcat && c.bcat.indexOf(cat) >= 0);
    if (c.budget != null && !inScope) {
      mem.pending = { want: [cat] };
      var was = (c.bcat || []).map(function (x) { return CATS[x]; }).join(', ');
      return { reply: 'Mình giữ bối cảnh bạn đã nêu' + (c.game ? ' (' + c.game.charAt(0).toUpperCase() + c.game.slice(1) + ')' : '') + '. Một câu cần hỏi để chọn đúng: ngân sách ' + money(c.budget) + ' lúc nãy là cho ' + (was || 'món trước') + ', vậy bạn dành khoảng bao nhiêu cho ' + CATS[cat] + '?',
        products: [], chips: [{ label: 'Dưới 500k', act: 'budget:500000' }, { label: '500k – 1 triệu', act: 'budget:1000000' }, { label: 'Trên 1 triệu', act: 'budget:2000000' }], chipsTitle: 'Chọn nhanh ngân sách:' };
    }
    mem.pending = null;
    return recommend({ prompt: '' }, c, null, '', '', 1);
  }

  function recommend(req, c, follow, extra, miss, multi) {
    lastCn = null;
    var r = pick(c), picks = r.picks, text = summaryText(req, c) + (extra ? ' Lần này mình ' + extra + '.' : '');
    if (!picks.length) {
      if (mem && mem.picks.length && follow) return { reply: 'Mình không còn món nào ' + (miss || 'khớp thêm') + ' trong cửa hàng; các món vừa gợi ý đã là lựa chọn phù hợp nhất theo tiêu chí này. Bạn có thể đổi ngân sách hoặc nhắn shop để được tìm giúp.', products: mem.picks.map(function (k) { return { slug: k, reasons: [], warn: [] }; }), chips: chipsFor(mem.c, mem.picks) };
      return { reply: text + ' Hiện chưa có món nào khớp trong cửa hàng. Bạn nhắn shop để được tìm giúp nhé.', products: [] };
    }
    var tot0 = 0, tot1 = 0, allKnown = true;
    picks.forEach(function (x) { if (x.p) { tot0 += x.p[0]; tot1 += x.p[1]; } else allKnown = false; });
    var reply = text + ' Đây là ' + picks.length + ' gợi ý phù hợp trong cửa hàng:';
    if (r.overBudget) reply += '\n\nChưa có món nào nằm trong ngân sách này; mình để món có giá thấp nhất để bạn tham khảo.';
    if (r.none.length) reply += '\n\nVới ' + r.none.map(function (x) { return CATS[x]; }).join(', ') + ' mình không còn món nào phù hợp hơn.';
    if (picks.length > 1 && c.budget != null && tot0 && multi > 1) reply += '\n\nTổng ước tính khoảng ' + rangeTxt(tot0, Math.ceil(tot1 / 1000) * 1000) + (tot0 > c.budget ? ', cao hơn ngân sách; bạn có thể bỏ bớt một món.' : (allKnown ? ', nằm trong ngân sách.' : ', chưa tính món chưa có giá.'));
    if (picks.length === 1 && c.want.length === 1 && !follow) reply += '\n\n(Cửa hàng hiện chỉ có 1 món phù hợp nhất với tiêu chí này.)';
    if (multi > 1 && c.budget == null) reply += '\n\nĐể chốt đúng bộ, một câu cần hỏi: bạn định chi khoảng bao nhiêu cho cả bộ? (bấm nhanh bên dưới hoặc gõ số tiền)';
    var slugs = picks.map(function (x) { return x.slug; });
    remember(c, slugs, follow);
    return { reply: reply, note: NOTE, chips: chipsFor(c, picks), chipsTitle: 'Tinh chỉnh tiếp:', products: picks.map(ref) };
  }

  /* ---------- AI thật (tuỳ chọn) ---------- */
  function remote(req, base) {
    var ctl = new AbortController(), to = setTimeout(function () { ctl.abort(); }, 12000);
    var catalog = Object.keys(D).map(function (k) { var d = D[k]; return { slug: k, name: d.n, category: d.c, price: d.pd, attrs: d.a, profile: d.k, specs: d.s }; });
    var context = mem ? { previous: mem.picks, constraints: { want: mem.c.want, budget: mem.c.budget, game: mem.c.game } } : null;
    var cns = findConcepts(norm(req.prompt || '')).slice(0, 2).map(function (x) { return { id: x.id, title: x.title, a: x.a, pts: x.pts, tr: x.tr }; });
    return (window.GearNativeFetch || window.fetch)(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request: req, catalog: catalog, context: context, knowledge: cns }), signal: ctl.signal })
      .then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); })
      .then(function (j) {
        clearTimeout(to);
        if (!j || typeof j.reply !== 'string') throw new Error('bad');
        var prods = (j.picks || []).filter(function (p) { return D[p.slug]; }).slice(0, 4).map(function (p) { return { slug: p.slug, reasons: p.reason ? [String(p.reason).slice(0, 160)] : [], warn: [] }; });
        return { reply: j.reply, products: prods.length ? prods : base.products, note: base.note, chips: base.chips, chipsTitle: base.chipsTitle, compare: base.compare, sections: base.sections, title: base.title, ai: true };
      }, function (e) { clearTimeout(to); throw e; });
  }

  window.GearAI.setHandler(function (req) {
    var tt = norm(req.prompt);
    if (mem && !req.follow && String(req.prompt || '').length < 70) {
      var multiPick = mem.picks.length >= 2 && /con nao|cai nao/.test(tt);
      if (!multiPick) {
        if (/\bre hon|gia re hon|re them/.test(tt)) req = Object.assign({}, req, { follow: 'cheaper' });
        else if (/nhe hon/.test(tt)) req = Object.assign({}, req, { follow: 'lighter' });
        else if (/^so sanh|so sanh (cac|may|hai) (mon|con|cai)/.test(tt)) req = Object.assign({}, req, { follow: 'compare' });
        else if (/xem them|cai khac|lua chon khac|con gi khac|con cai nao khac/.test(tt)) req = Object.assign({}, req, { follow: 'more' });
      }
    }
    if (req.follow && /^ask:/.test(req.follow)) { req = Object.assign({}, req, { follow: null, prompt: req.follow.slice(4) }); mem = null; }
    else if (req.follow && /^q:/.test(req.follow)) req = Object.assign({}, req, { follow: null, prompt: req.follow.slice(2) });
    var base = local(req);
    if (!ENDPOINT || base.compare || !base.products.length) return base;
    return remote(req, base).catch(function () { return base; });
  });
})();
