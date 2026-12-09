/* FAQ: tìm kiếm, lọc theo danh mục, accordion, mở thẳng từ #q-<số> hoặc #cat-<id>. Không phụ thuộc thư viện. */
(function () {
  var root = document.querySelector('[data-faq]'); if (!root) return;
  var input = root.querySelector('[data-faq-input]'), clear = root.querySelector('[data-faq-clear]'), count = root.querySelector('[data-faq-count]'),
    chips = [].slice.call(root.querySelectorAll('[data-chip]')), cats = [].slice.call(root.querySelectorAll('[data-cat-sec]')),
    qs = [].slice.call(root.querySelectorAll('.sp-q')), empty = root.querySelector('[data-faq-empty]'), toggle = root.querySelector('[data-faq-toggle]');
  var cat = 'all', query = '';
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase(); }
  qs.forEach(function (d) { d._t = norm(d.textContent); });
  function apply(first) {
    var toks = norm(query).split(/\s+/).filter(Boolean), shown = 0;
    qs.forEach(function (d) {
      var ok = (cat === 'all' || d.dataset.cat === cat) && toks.every(function (t) { return d._t.indexOf(t) >= 0; });
      d.hidden = !ok; if (ok) shown++;
    });
    cats.forEach(function (s) { s.hidden = !s.querySelector('.sp-q:not([hidden])'); });
    chips.forEach(function (c) { c.setAttribute('aria-pressed', c.dataset.chip === cat ? 'true' : 'false'); });
    clear.hidden = !query;
    empty.hidden = shown > 0;
    count.textContent = toks.length || cat !== 'all' ? (shown ? 'Hiển thị ' + shown + ' câu hỏi' + (toks.length ? ' cho “' + query.trim() + '”' : '') : '') : qs.length + ' câu hỏi trong ' + cats.length + ' danh mục';
    var open = qs.some(function (d) { return d.open && !d.hidden; });
    toggle.textContent = open ? 'Thu gọn tất cả' : 'Mở tất cả';
  }
  function setCat(c, push) { cat = c; apply(); if (push && history.replaceState) history.replaceState(null, '', c === 'all' ? location.pathname + location.search : '#cat-' + c); }
  chips.forEach(function (c) { c.addEventListener('click', function () { setCat(c.dataset.chip, true); var sec = c.dataset.chip === 'all' ? null : root.querySelector('#cat-' + c.dataset.chip); if (sec) sec.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }); });
  input.addEventListener('input', function () { query = input.value; apply(); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Escape') { input.value = ''; query = ''; apply(); } });
  clear.addEventListener('click', function () { input.value = ''; query = ''; apply(); input.focus(); });
  root.querySelectorAll('[data-faq-reset]').forEach(function (b) { b.addEventListener('click', function () { input.value = ''; query = ''; cat = 'all'; apply(); input.focus(); }); });
  toggle.addEventListener('click', function () {
    var anyOpen = qs.some(function (d) { return d.open && !d.hidden; });
    qs.forEach(function (d) { if (!d.hidden) d.open = !anyOpen; }); apply();
  });
  qs.forEach(function (d) { d.addEventListener('toggle', function () { apply(); }); });
  function fromHash() {
    var h = location.hash, m;
    if ((m = /^#q-(\d+)$/.exec(h))) { var d = document.getElementById('q-' + m[1]); if (d) { cat = 'all'; query = ''; input.value = ''; apply(); d.open = true; d.scrollIntoView({ block: 'start' }); } }
    else if ((m = /^#cat-([\w-]+)$/.exec(h)) && chips.some(function (c) { return c.dataset.chip === m[1]; })) { cat = m[1]; apply(); }
  }
  addEventListener('hashchange', fromHash);
  apply(); fromHash();
})();
