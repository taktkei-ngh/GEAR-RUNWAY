/*!
 * gear.js – Giỏ hàng tĩnh cho bản Runway gaming gear (phương án A1).
 *
 * Website là trang tĩnh (GitHub Pages) nên không có API giỏ hàng của Shopify.
 * File này:
 *   1. Chặn các lệnh fetch tới /cart/add.js, /cart.js, /cart/change.js… mà JS gốc
 *      của theme và các section Runway / Rack / Rail / Orbit gọi, rồi trả lời bằng
 *      giỏ hàng lưu trong trình duyệt (localStorage). Nhờ vậy mọi animation
 *      "thêm vào giỏ" gốc vẫn chạy y nguyên.
 *   2. Vẽ nội dung cart drawer (giữ khung + hiệu ứng trượt của theme).
 *   3. Nút "Đặt hàng" gửi đơn qua hotline / Messenger / điện thoại / Google Form
 *      (cấu hình trong data/catalog.json → store.order).
 *   4. Tìm kiếm nhanh trong ô Search, lọc theo ?q= ở trang Sản phẩm.
 * Nạp ở đầu <head> (build.py tự chèn), trước mọi script của theme.
 */
(function () {
  'use strict';
  var G = window.GEAR || { products: {}, store: {}, root: './' };
  var KEY = 'gear-cart-v1';
  var CONTACT = (G.store && G.store.contact_label) || 'Liên hệ';
  var ROOT = G.root || './';

  /* ------------------------------------------------------------ dữ liệu */
  var VARIANTS = {};
  Object.keys(G.products).forEach(function (slug, pi) {
    var p = G.products[slug];
    p.slug = slug;
    p.pid = p.variants.length ? Math.floor(p.variants[0].id / 1000) * 1000 : pi;
    p.variants.forEach(function (v) { VARIANTS[String(v.id)] = { p: p, v: v }; });
  });

  function money(v) {
    if (v === null || v === undefined || v === '' || v === 0) return CONTACT;
    return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '₫';
  }
  /* giá hiển thị: số chính xác -> định dạng VND; giá khoảng (price = null) -> nguyên văn price_display của chủ shop */
  function shown(o) { return (o && o.price) ? money(o.price) : ((o && o.pd) || CONTACT); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ------------------------------------------------------------ lưu trữ */
  var memory = [];
  function read() {
    try { var raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : []; } catch (e) { return memory.slice(); }
  }
  function write(lines) {
    memory = lines.slice();
    try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch (e) { /* chế độ riêng tư */ }
  }

  function lineObj(l, idx) {
    var hit = VARIANTS[String(l.id)];
    if (!hit) return null;
    var p = hit.p, v = hit.v, price = v.price || 0;
    var single = p.variants.length === 1;
    var own = v.title.indexOf(p.name) === 0; /* tên phiên bản đã chứa tên sản phẩm */
    var shown = own ? v.title : p.name;
    return {
      id: Number(l.id), variant_id: Number(l.id), key: l.id + ':gear', product_id: p.pid,
      quantity: l.quantity, title: single ? p.name : (own ? v.title : p.name + ' - ' + v.title),
      product_title: shown, variant_title: (single || own) ? null : v.title, handle: p.slug,
      url: ROOT + p.url, image: ROOT + p.img, featured_image: { url: ROOT + p.img, alt: p.name },
      pd: v.pd || '', price: price * 100, final_price: price * 100, original_price: price * 100,
      line_price: price * 100 * l.quantity, final_line_price: price * 100 * l.quantity,
      original_line_price: price * 100 * l.quantity, discounted_price: price * 100,
      total_discount: 0, discounts: [], line_level_discount_allocations: [], properties: {},
      requires_shipping: true, product_type: p.cat, vendor: p.brand || '', options_with_values: [],
      variant_options: single ? [] : [v.title], index: idx
    };
  }
  function cartJSON() {
    var lines = read(), items = [];
    lines.forEach(function (l, i) { var o = lineObj(l, i); if (o) items.push(o); });
    var count = items.reduce(function (s, i) { return s + i.quantity; }, 0);
    var total = items.reduce(function (s, i) { return s + i.line_price; }, 0);
    return {
      token: 'gear-static', note: '', attributes: {}, original_total_price: total, total_price: total,
      total_discount: 0, total_weight: 0, item_count: count, items: items, requires_shipping: true,
      currency: 'VND', items_subtotal_price: total, cart_level_discount_applications: []
    };
  }
  /* hiệu ứng thêm vào giỏ: ảnh sản phẩm bay lên biểu tượng giỏ + nảy nhẹ */
  var lastBtn = null;
  document.addEventListener('click', function (e) {
    lastBtn = e.target.closest && e.target.closest('product-form-component button, quick-add-component button, [data-gear-add]');
  }, true);
  function fly(items) {
    try {
      var btn = lastBtn; lastBtn = null;
      var icon = document.querySelector('cart-icon');
      if (icon) { icon.classList.remove('gear-bump'); void icon.offsetWidth; icon.classList.add('gear-bump'); }
      if (!btn || !icon || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var host = btn.closest('product-card, .product-card, product-component, .product-information, main') || document;
      var src = host.querySelector('img[src*="assets/gear"]') || host.querySelector('img');
      var a = (src || btn).getBoundingClientRect(), b = icon.getBoundingClientRect();
      if (!b.width) return;
      var el = document.createElement('img');
      el.className = 'gear-fly'; el.alt = '';
      el.src = src ? src.currentSrc || src.src : '';
      if (!el.src) return;
      el.style.left = (a.left + a.width / 2 - 36) + 'px'; el.style.top = (a.top + a.height / 2 - 36) + 'px';
      document.body.appendChild(el);
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        el.style.transform = 'translate(' + (b.left + b.width / 2 - a.left - a.width / 2) + 'px,' + (b.top + b.height / 2 - a.top - a.height / 2) + 'px) scale(.25)';
        el.style.opacity = '.2';
      }); });
      setTimeout(function () { el.remove(); }, 850);
    } catch (err) { /* hiệu ứng không bắt buộc */ }
  }
  function addItems(items) {
    var lines = read(), added = [];
    items.forEach(function (it) {
      var id = String(it.id), q = Math.max(1, parseInt(it.quantity, 10) || 1);
      if (!VARIANTS[id]) return;
      var ex = lines.filter(function (l) { return String(l.id) === id; })[0];
      if (ex) ex.quantity += q; else lines.push({ id: id, quantity: q });
      added.push(id);
    });
    write(lines);
    if (added.length) fly(added);
    var c = cartJSON();
    return c.items.filter(function (i) { return added.indexOf(String(i.id)) > -1; });
  }
  function setQty(id, q) {
    var lines = read().map(function (l) { if (String(l.id) === String(id)) l.quantity = q; return l; })
      .filter(function (l) { return l.quantity > 0; });
    write(lines);
  }

  /* ------------------------------------------------------------ chặn fetch */
  function jsonRes(obj, status) {
    return Promise.resolve(new Response(JSON.stringify(obj), {
      status: status || 200, headers: { 'Content-Type': 'application/json' }
    }));
  }
  function parseBody(body) {
    var out = { items: [] };
    if (!body) return out;
    try {
      if (typeof body === 'string') {
        if (body.trim().charAt(0) === '{') {
          var j = JSON.parse(body);
          out.items = j.items || (j.id ? [{ id: j.id, quantity: j.quantity }] : []);
          out.id = j.id || j.line; out.quantity = j.quantity; out.updates = j.updates;
          return out;
        }
        body = new URLSearchParams(body);
      }
      if (body instanceof FormData || body instanceof URLSearchParams) {
        var id = body.get('id'), q = body.get('quantity');
        if (id) out.items = [{ id: id, quantity: q || 1 }];
        out.id = id || body.get('line'); out.quantity = q;
      }
    } catch (e) { /* bỏ qua */ }
    return out;
  }

  var nativeFetch = window.fetch.bind(window);
  window.GearNativeFetch = nativeFetch; /* trợ lý AI gọi máy chủ riêng qua fetch gốc, không bị lớp chặn request ngoài bên dưới */
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var u;
    try { u = new URL(url, location.href); } catch (e) { return nativeFetch(input, init); }
    var path = u.pathname;
    var body = init && init.body;

    // mọi request ra ngoài (analytics, checkout, shop.app…) -> bỏ qua, trang tĩnh không cần
    if (u.origin !== location.origin && !/\/(cart|discount)(\/|\.js|$)/.test(path)) return Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    // Section Rendering API của Shopify -> trả khối rỗng hợp lệ
    var sid = u.searchParams.get('section_id') || u.searchParams.get('sections');
    if (sid && !/\/cart/.test(path)) {
      return Promise.resolve(new Response('<div id="shopify-section-' + esc(sid) + '"><div class="' + esc(sid) + '-section"></div></div>',
        { status: 200, headers: { 'Content-Type': 'text/html' } }));
    }
    if (/\/api\/event|\/\.well-known|\/sf_private_access_tokens/.test(path)) return jsonRes({});
    if (/\/cart\/add(\.js)?$/.test(path)) {
      var b = parseBody(body);
      var items = addItems(b.items);
      if (!items.length) return jsonRes({ status: 422, message: 'Không thể thêm vào giỏ', description: 'Sản phẩm không tồn tại' }, 422);
      setTimeout(function () { refresh(true); }, 60);
      var res = items.length === 1 ? Object.assign({}, items[0]) : {};
      res.items = items; res.sections = {};
      return jsonRes(res);
    }
    if (/\/cart\/(change|update)(\.js)?$/.test(path)) {
      var c = parseBody(body);
      if (c.updates) Object.keys(c.updates).forEach(function (k) { setQty(k, c.updates[k]); });
      else if (c.id) {
        var id = String(c.id);
        if (/^\d{1,3}$/.test(id)) { var l = read()[Number(id) - 1]; id = l && l.id; }
        setQty(id, parseInt(c.quantity, 10) || 0);
      }
      setTimeout(function () { refresh(false); }, 30);
      var cj = cartJSON(); cj.sections = {};
      return jsonRes(cj);
    }
    if (/\/cart\/clear(\.js)?$/.test(path)) { write([]); setTimeout(function () { refresh(false); }, 30); return jsonRes(cartJSON()); }
    if (/\/cart(\.js|\.json)?$/.test(path) && !/\.html$/.test(path)) return jsonRes(cartJSON());
    if (/\/discount\//.test(path)) return jsonRes(cartJSON());
    if (/monorail|\/api\/.*graphql|\/\.well-known\/shopify|\/web-pixels|\/checkouts?\//.test(path)) return jsonRes({});
    if (/\/search\/suggest/.test(path)) return Promise.resolve(new Response('', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    if (/\/variants\/\d+/.test(path) || /\/recommendations\/products/.test(path)) return Promise.resolve(new Response('', { status: 200 }));
    return nativeFetch(input, init);
  };

  /* ------------------------------------------------------------ cart drawer */
  function orderText() {
    var c = cartJSON(), store = (G.store && G.store.name) || '';
    var lines = c.items.map(function (i, n) {
      return (n + 1) + '. ' + i.product_title + (i.variant_title ? ' (' + i.variant_title + ')' : '') + ' × ' + i.quantity;
    });
    return 'Xin chào ' + store + ', mình muốn đặt:\n' + lines.join('\n') + '\n\nNhờ shop báo giá và tư vấn giúp mình. Cảm ơn!';
  }
  function orderButtons() {
    var o = (G.store && G.store.order) || {}, html = '';
    var t = encodeURIComponent(orderText());
    if (o.messenger) html += '<a class="button ' + (html ? 'button-secondary ' : '') + 'gear-order__btn" href="https://m.me/' + esc(o.messenger) + '?text=' + t + '" target="_blank" rel="noopener">Nhắn Messenger</a>';
    if (o.form_url) html += '<a class="button ' + (html ? 'button-secondary ' : '') + 'gear-order__btn" data-gear-copy href="' + esc(o.form_url) + '" target="_blank" rel="noopener">Gửi đơn qua form</a>';
    if (o.phone) html += '<a class="button ' + (html ? 'button-secondary ' : '') + 'gear-order__btn" data-gear-copy href="tel:' + esc(String(o.phone).replace(/[^\d+]/g, '')) + '">Gọi hotline ' + esc(o.phone) + '</a>';
    html += '<button type="button" class="button ' + (html ? 'button-secondary ' : '') + 'gear-order__btn" data-gear-copy-only>Sao chép đơn hàng</button>';
    return html;
  }

  function renderDrawer() {
    var comp = document.querySelector('cart-items-component[data-drawer]') || document.querySelector('#cart-drawer cart-items-component');
    if (!comp) return;
    var inner = comp.closest('.cart-drawer__inner');
    var c = cartJSON();
    if (inner) inner.classList.toggle('cart-drawer--empty', c.item_count === 0);
    if (!c.item_count) {
      comp.innerHTML =
        '<div class="cart-drawer__content" aria-label="Giỏ hàng">' +
        '<h2 class="theme-drawer__title h4" id="cart-drawer-heading">Giỏ hàng trống</h2>' +
        '<div class="cart-drawer__items"><div class="cart-items__wrapper cart-items__wrapper--drawer-empty gear-cart-empty">' +
        '<a class="button cart-items__empty-button" href="' + ROOT + 'collections/all/index.html"><span class="button-text">Tiếp tục mua sắm</span></a>' +
        '</div></div></div>';
      return;
    }
    var rows = c.items.map(function (i) {
      return '<li class="gear-line" data-id="' + i.id + '">' +
        '<a class="gear-line__media" href="' + esc(i.url) + '"><img src="' + esc(i.image) + '" alt="' + esc(i.product_title) + '" loading="lazy"></a>' +
        '<div class="gear-line__info">' +
        '<a class="gear-line__title" href="' + esc(i.url) + '">' + esc(i.product_title) + '</a>' +
        (i.variant_title ? '<span class="gear-line__variant">' + esc(i.variant_title) + '</span>' : '') +
        '<span class="gear-line__price">' + esc(i.price > 0 ? money(i.price / 100) : (i.pd || CONTACT)) + '</span>' +
        '<div class="gear-qty" role="group" aria-label="Số lượng">' +
        '<button type="button" data-gear-qty="-1" aria-label="Giảm">−</button>' +
        '<span aria-live="polite">' + i.quantity + '</span>' +
        '<button type="button" data-gear-qty="1" aria-label="Tăng">+</button></div>' +
        '</div>' +
        '<button type="button" class="gear-line__remove" data-gear-remove aria-label="Xoá ' + esc(i.product_title) + '">Xoá</button>' +
        '</li>';
    }).join('');
    var known = c.items.every(function (i) { return i.price > 0; });
    comp.innerHTML =
      '<div class="cart-drawer__content gear-cart" aria-label="Giỏ hàng">' +
      '<h2 class="theme-drawer__title h4" id="cart-drawer-heading">Giỏ hàng <span class="gear-cart__count">' + c.item_count + '</span></h2>' +
      '<ul class="gear-lines" role="list">' + rows + '</ul>' +
      '<div class="gear-cart__summary">' +
      '<div class="gear-cart__total"><span>Tạm tính</span><strong>' + (known ? esc(money(c.total_price / 100)) : esc(CONTACT)) + '</strong></div>' +
      '<p class="gear-cart__note">Giá và phí giao hàng sẽ được cửa hàng xác nhận khi bạn gửi đơn.</p>' +
      '<div class="gear-order">' + orderButtons() + '</div>' +
      '<p class="gear-cart__msg" role="status" aria-live="polite"></p>' +
      '</div></div>';
  }

  function bubble(animate) {
    var n = cartJSON().item_count;
    document.querySelectorAll('cart-icon').forEach(function (ic) {
      if (typeof ic.renderCartBubble === 'function') { try { ic.renderCartBubble(n, animate); return; } catch (e) { /* tiếp */ } }
      var b = ic.querySelector('.cart-bubble'), cnt = ic.querySelector('.cart-bubble__text-count');
      if (b) b.classList.toggle('visually-hidden', n === 0);
      if (cnt) { cnt.classList.toggle('hidden', n === 0); cnt.textContent = n; }
    });
    try { sessionStorage.setItem('cart-count', JSON.stringify({ value: String(n), timestamp: Date.now() })); } catch (e) { /* bỏ qua */ }
  }

  function openDrawer() {
    var d = document.getElementById('cart-drawer');
    if (d && typeof d.open === 'function' && !d.hasAttribute('open')) { try { d.open(); } catch (e) { /* bỏ qua */ } }
  }

  var openTimer, lastClick = null;
  document.addEventListener('pointerdown', function (e) { lastClick = e.target; }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') lastClick = e.target; }, true);
  function refresh(open) {
    renderDrawer();
    bubble(!!open);
    /* Runway / Rack / Rail / Orbit tự quyết định có mở drawer hay không (giữ hành vi gốc).
       Chỉ trang sản phẩm và nút trên thẻ sản phẩm mới mở drawer ở đây. */
    var src = lastClick && lastClick.closest ? lastClick : null;
    if (open && src && src.closest('product-form-component, sticky-add-to-cart, quick-add-component')) {
      clearTimeout(openTimer); openTimer = setTimeout(openDrawer, 180);
    }
  }

  function flash(msg) {
    var m = document.querySelector('.gear-cart__msg');
    if (m) { m.textContent = msg; setTimeout(function () { m.textContent = ''; }, 3500); }
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* bỏ qua */ }
    ta.remove(); return Promise.resolve();
  }

  /* ------------------------------------------------------------ sự kiện */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    // giỏ hàng trong drawer
    var line = t.closest('.gear-line');
    if (line) {
      var id = line.getAttribute('data-id');
      var cur = (read().filter(function (l) { return String(l.id) === id; })[0] || {}).quantity || 0;
      if (t.closest('[data-gear-qty]')) { e.stopImmediatePropagation(); setQty(id, cur + Number(t.closest('[data-gear-qty]').getAttribute('data-gear-qty'))); refresh(false); return; }
      if (t.closest('[data-gear-remove]')) { e.stopImmediatePropagation(); setQty(id, 0); refresh(false); return; }
    }
    if (t.closest('[data-gear-copy-only]')) {
      copy(orderText()).then(function () { flash('Đã sao chép đơn hàng. Dán vào tin nhắn gửi cửa hàng.'); });
      return;
    }
    if (t.closest('[data-gear-copy]')) { copy(orderText()); flash('Đã sao chép đơn hàng – dán vào khung chat.'); }

    // nút "Thêm vào giỏ" trên thẻ sản phẩm (thay cho quick-add của Shopify)
    var qa = t.closest('quick-add-component[data-gear-slug] button');
    if (qa) {
      e.preventDefault(); e.stopImmediatePropagation();
      var comp = qa.closest('quick-add-component');
      var p = G.products[comp.getAttribute('data-gear-slug')];
      if (p.variants.length > 1) { location.href = ROOT + p.url; return; }
      window.fetch(ROOT + 'cart/add.js', { method: 'POST', body: JSON.stringify({ items: [{ id: p.variants[0].id, quantity: 1 }] }) });
      qa.classList.add('gear-added');
      setTimeout(function () { qa.classList.remove('gear-added'); }, 1400);
      return;
    }

    var top = t.closest('[data-gear-top]');
    if (top) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }

    // link tới trang giỏ / thanh toán của Shopify -> mở drawer
    var a = t.closest('a[href]');
    if (a) {
      var href = a.getAttribute('href') || '';
      if (/\/cart\/?$|\/checkout|myshopify\.com\/cart/.test(href)) { e.preventDefault(); refresh(false); openDrawer(); }
    }
  }, true);

  // phiên bản trên trang sản phẩm (chỉ khi có >1 phiên bản)
  document.addEventListener('change', function (e) {
    var vp = e.target.closest && e.target.closest('variant-picker[data-gear]');
    if (!vp) return;
    e.stopImmediatePropagation();
    var id = e.target.getAttribute('data-variant-id');
    var hit = VARIANTS[id];
    if (!hit) return;
    document.querySelectorAll('form.shopify-product-form input[name="id"]').forEach(function (i) { i.value = id; });
    var st = document.querySelector('sticky-add-to-cart');
    if (st) {
      st.setAttribute('data-current-variant-id', id);
      var vt = st.querySelector('.sticky-add-to-cart__variant'); if (vt) vt.textContent = hit.v.title;
    }
    document.querySelectorAll('product-price bdi').forEach(function (b) { b.textContent = shown(hit.v); });
  }, true);

  /* ------------------------------------------------------------ tìm kiếm */
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }
  function matches(q) {
    var nq = norm(q).trim();
    if (!nq) return [];
    return Object.keys(G.products).map(function (k) { return G.products[k]; }).filter(function (p) {
      var cat = (G.categories || []).filter(function (c) { return c.slug === p.cat; })[0] || {};
      return norm([p.name, p.brand, cat.name, cat.title].join(' ')).indexOf(nq) > -1;
    });
  }
  document.addEventListener('input', function (e) {
    var inp = e.target;
    if (!inp || inp.id !== 'cmdk-input') return;
    e.stopImmediatePropagation();
    var box = document.querySelector('[ref="predictiveSearchResults"]') || document.getElementById('predictive-search-results');
    if (!box) return;
    var res = matches(inp.value);
    var reset = document.querySelector('.predictive-search__reset-button');
    if (reset) reset.hidden = !inp.value;
    if (!inp.value.trim()) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="gear-search">' + (res.length
      ? '<p class="gear-search__head">Sản phẩm (' + res.length + ')</p><ul role="list">' + res.map(function (p) {
        return '<li><a href="' + ROOT + p.url + '"><img src="' + ROOT + p.img + '" alt=""><span><strong>' + esc(p.name) + '</strong><em>' + esc(shown(p)) + '</em></span></a></li>';
      }).join('') + '</ul>'
      : '<p class="gear-search__head">Không tìm thấy “' + esc(inp.value) + '”</p>') + '</div>';
  }, true);
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f && f.classList && f.classList.contains('predictive-search-form')) {
      e.preventDefault(); e.stopImmediatePropagation();
      var q = (f.querySelector('input[name="q"]') || {}).value || '';
      location.href = ROOT + 'collections/all/index.html?q=' + encodeURIComponent(q);
    }
  }, true);
  document.addEventListener('click', function (e) {
    var r = e.target.closest && e.target.closest('.predictive-search__reset-button');
    if (!r) return;
    var inp = document.getElementById('cmdk-input');
    if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); }
  }, true);

  // ?q= trên trang danh mục
  function filterCollection() {
    var q = new URLSearchParams(location.search).get('q');
    if (!q) return;
    var hits = matches(q).map(function (p) { return String(p.pid); });
    var grid = document.querySelector('ul.product-grid');
    if (!grid) return;
    var shown = 0;
    grid.querySelectorAll('li.product-grid__item').forEach(function (li) {
      var ok = hits.indexOf(li.getAttribute('data-product-id')) > -1;
      li.hidden = !ok; if (ok) shown++;
    });
    var cnt = document.querySelector('.products-count-wrapper span');
    if (cnt) cnt.textContent = shown + ' kết quả cho “' + q + '”';
  }

  /* ------------------------------------------------------------ khởi động */
  function boot() {
    renderDrawer();
    customElements.whenDefined('cart-icon').then(function () { setTimeout(function () { bubble(false); }, 0); });
    bubble(false);
    filterCollection();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.addEventListener('pageshow', function (e) { if (e.persisted) { renderDrawer(); bubble(false); } });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { renderDrawer(); bubble(false); } });

  window.GearCart = { get: cartJSON, add: addItems, set: setQty, open: function () { refresh(false); openDrawer(); }, clear: function () { write([]); refresh(false); } };
})();

/* GAMING GEAR banner: chạy ngang vô hạn, cuộn trang làm chạy nhanh hơn */
(function () {
  function init() {
    var box = document.querySelector('.gear-banner'); if (!box) return;
    var track = box.querySelector('.gear-banner__track'), group = box.querySelector('.gear-banner__group'); if (!track || !group) return;
    var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var gw = 0, x = 0, boost = 1, lastY = box.getBoundingClientRect().top, last = 0, visible = true;
    function measure() { gw = group.offsetWidth; }
    function tick(ts) {
      var dt = Math.min((ts - last) / 1000 || 0, 0.05); last = ts;
      var top = box.getBoundingClientRect().top, d = Math.abs(top - lastY); lastY = top;
      boost += (Math.min(1 + d / 16, 4) - boost) * 0.1;
      if (visible && gw) { x -= 70 * dt * (reduce ? 0.3 : boost); if (x <= -gw) x += gw; track.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,0)'; }
      requestAnimationFrame(tick);
    }
    measure(); addEventListener('resize', measure);
    [].forEach.call(group.querySelectorAll('img'), function (im) { if (!im.complete) im.addEventListener('load', measure); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(box);
    requestAnimationFrame(tick);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* AI GEAR FINDER: trợ lý tư vấn gear với robot mascot (chuyển thể từ "AI Mascot Input" – 21st.dev sang JS thuần).
   Chưa có API AI: thu thập đầu vào (văn bản + lựa chọn + ngân sách) và dựng payload sẵn sàng.
   Khi có backend: window.GearAI.setHandler(async function (payload) { return { reply: '...' }; });
   Mỗi lần gửi cũng bắn sự kiện 'gear-ai:submit' (detail = payload) trên document. */
(function () {
  var OPT = {
    need: { label: 'Nhu cầu', title: 'Nhu cầu sử dụng', multi: false, items: ['FPS', 'MOBA', 'MMORPG', 'Gaming & Work', 'Đa dụng'] },
    style: { label: 'Phong cách', title: 'Phong cách gear (chọn nhiều)', multi: true, items: ['Tối giản', 'Hiệu năng thi đấu', 'RGB / Cá tính', 'Công thái học'] },
    form: { label: 'Form chuột', title: 'Form chuột', multi: false, items: ['Đối xứng', 'Công thái học', 'Mini / nhỏ gọn', 'Chưa biết, cần tư vấn'] }
  };
  var BUDGET = { min: 300000, max: 10000000, step: 50000, def: 2000000, presets: [500000, 1000000, 2000000, 3000000, 5000000] };
  var CHIPS = [
    { t: 'Tôi chơi FPS, cần gear giá tốt.', set: { need: 'FPS' } },
    { t: 'Tôi muốn tìm chuột gaming nhẹ.' },
    { t: 'Tôi thích gear tối giản.', set: { style: ['Tối giản'] } },
    { t: 'Tôi cần tư vấn một bộ gear trong ngân sách.' }
  ];
  var STEPS = ['Đang đọc yêu cầu của bạn…', 'Đang đối chiếu lựa chọn và ngân sách…', 'Đang chuẩn bị dữ liệu tư vấn…'];
  var CARET = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';

  var handler = null;
  window.GearAI = { setHandler: function (fn) { handler = typeof fn === 'function' ? fn : null; }, lastRequest: null };

  function money(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ'; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function init() {
    var root = document.querySelector('[data-gai]'); if (!root) return;
    var q = function (s) { return root.querySelector(s); };
    var stage = q('[data-gai-stage]'), bot = q('[data-gai-bot]'), form = q('[data-gai-form]'), input = q('[data-gai-input]'),
      choicesBox = q('[data-gai-choices]'), mic = q('[data-gai-mic]'), wave = q('[data-gai-wave]'), send = q('[data-gai-send]'),
      chipsBox = q('[data-gai-chips]'), statusBox = q('[data-gai-status]'), statusT = q('[data-gai-status-t]'), resultBox = q('[data-gai-result]');
    var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var S = { text: '', need: null, style: [], form: null, budget: null };
    var sending = false, listening = false, hasResult = false, run = 0, stepTimer = 0, rec = null, recBase = '', pickers = {}, openKey = null;

    /* ---------- lựa chọn nhanh (popover) ---------- */
    function makePicker(key, label, popBuilder, wide) {
      var wrap = el('div', 'gai-pickwrap'), btn = el('button', 'gai-pick'), pop = el('div', 'gai-pop' + (wide ? ' gai-pop--wide' : ''));
      btn.type = 'button'; btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false');
      var k = el('span', 'gai-pick__k', label), v = el('span', 'gai-pick__v'); btn.appendChild(k); btn.appendChild(v); btn.insertAdjacentHTML('beforeend', CARET);
      pop.hidden = true; pop.setAttribute('role', 'group'); pop.setAttribute('aria-label', label);
      popBuilder(pop);
      btn.addEventListener('click', function () { toggle(key); });
      wrap.appendChild(btn); wrap.appendChild(pop); choicesBox.appendChild(wrap);
      pickers[key] = { btn: btn, val: v, pop: pop };
    }
    function toggle(key) { setOpen(openKey === key ? null : key); }
    function setOpen(key) {
      openKey = key;
      Object.keys(pickers).forEach(function (k) { var o = k === key; pickers[k].pop.hidden = !o; pickers[k].btn.setAttribute('aria-expanded', o ? 'true' : 'false'); });
    }
    function optionPop(key) {
      var cfg = OPT[key];
      return function (pop) {
        var h = el('p', 'gai-pop__h'); h.appendChild(el('span', null, cfg.title)); pop.appendChild(h);
        var box = el('div', 'gai-opts'); pop.appendChild(box);
        cfg.items.forEach(function (it) {
          var b = el('button', 'gai-opt', it); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.dataset.v = it;
          b.addEventListener('click', function () {
            if (cfg.multi) { var i = S[key].indexOf(it); if (i < 0) S[key].push(it); else S[key].splice(i, 1); }
            else { S[key] = S[key] === it ? null : it; setOpen(null); }
            render();
          });
          box.appendChild(b);
        });
      };
    }
    var rng, moneyOut, moneyBox;
    function budgetPop(pop) {
      var h = el('p', 'gai-pop__h'); h.appendChild(el('span', null, 'Ngân sách tối đa'));
      var clr = el('button', null, 'Bỏ chọn'); clr.type = 'button'; clr.addEventListener('click', function () { S.budget = null; render(); }); h.appendChild(clr); pop.appendChild(h);
      moneyBox = el('output', 'gai-money'); moneyBox.setAttribute('for', 'gai-range'); moneyBox.appendChild(el('small', null, 'Tối đa'));
      moneyOut = el('span'); moneyBox.appendChild(moneyOut); pop.appendChild(moneyBox);
      rng = el('input', 'gai-range'); rng.type = 'range'; rng.id = 'gai-range'; rng.min = BUDGET.min; rng.max = BUDGET.max; rng.step = BUDGET.step; rng.value = BUDGET.def;
      rng.setAttribute('aria-label', 'Ngân sách tối đa');
      rng.addEventListener('input', function () { S.budget = +rng.value; render(); });
      pop.appendChild(rng);
      var ends = el('div', 'gai-range__ends'); ends.appendChild(el('span', null, money(BUDGET.min))); ends.appendChild(el('span', null, money(BUDGET.max))); pop.appendChild(ends);
      var box = el('div', 'gai-opts');
      BUDGET.presets.forEach(function (p) {
        var b = el('button', 'gai-opt', money(p)); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.dataset.v = p;
        b.addEventListener('click', function () { S.budget = S.budget === p ? null : p; render(); });
        box.appendChild(b);
      });
      pop.appendChild(box);
    }
    makePicker('need', OPT.need.label, optionPop('need'));
    makePicker('style', OPT.style.label, optionPop('style'));
    makePicker('form', OPT.form.label, optionPop('form'));
    makePicker('budget', 'Ngân sách', budgetPop, true);
    var reset = el('button', 'gai-reset', 'Đặt lại'); reset.type = 'button'; reset.hidden = true;
    reset.addEventListener('click', function () { S.need = S.form = S.budget = null; S.style = []; render(); }); choicesBox.appendChild(reset);

    document.addEventListener('mousedown', function (e) { if (openKey && !choicesBox.contains(e.target)) setOpen(null); });
    root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openKey) { var b = pickers[openKey].btn; setOpen(null); b.focus(); } });

    /* ---------- gợi ý nhanh ---------- */
    CHIPS.forEach(function (c) {
      var b = el('button', 'gai-chip', c.t); b.type = 'button';
      b.addEventListener('click', function () {
        if (sending) return;
        clearResult(); setText(c.t);
        if (c.set) Object.keys(c.set).forEach(function (k) { S[k] = Array.isArray(c.set[k]) ? c.set[k].slice() : c.set[k]; });
        setOpen(null); render(); input.focus();
      });
      chipsBox.appendChild(b);
    });

    /* ---------- robot ---------- */
    var blinkT = 0;
    function blinkLoop() {
      blinkT = setTimeout(function () {
        if (bot.dataset.state !== 'thinking' && bot.dataset.state !== 'happy') { bot.classList.add('is-blink'); setTimeout(function () { bot.classList.remove('is-blink'); }, 140); }
        blinkLoop();
      }, 2800 + Math.random() * 2200);
    }
    if (!reduce) blinkLoop();

    /* ---------- nhập liệu ---------- */
    function fit() { input.style.height = 'auto'; input.style.height = Math.max(54, Math.min(input.scrollHeight, 220)) + 'px'; }
    function setText(t) { input.value = t; S.text = t; fit(); }
    input.addEventListener('input', function () { S.text = input.value; if (hasResult && !sending) clearResult(); fit(); render(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); }
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); if (sending) cancel(); else submit(); });
    send.addEventListener('click', function (e) { if (sending) { e.preventDefault(); cancel(); } });

    /* ---------- giọng nói (Web Speech API thật; trình duyệt không hỗ trợ thì ẩn nút) ---------- */
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      mic.hidden = false;
      mic.addEventListener('click', function () { if (listening) stopListening(); else startListening(); });
    }
    function startListening() {
      if (sending) return;
      try {
        rec = new SR(); rec.lang = 'vi-VN'; rec.continuous = true; rec.interimResults = true;
        recBase = S.text ? S.text.trim() + ' ' : '';
        rec.onresult = function (e) { var t = ''; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; setText(recBase + t); render(); };
        rec.onerror = function (e) { if (e.error === 'no-speech' || e.error === 'aborted') return; stopListening(); };
        rec.onend = function () { if (listening) { try { rec.start(); } catch (_) { stopListening(); } } };
        listening = true; rec.start(); render();
      } catch (_) { stopListening(); }
    }
    function stopListening() {
      listening = false;
      if (rec) { try { rec.stop(); } catch (_) {} rec = null; }
      render();
    }

    /* ---------- hiển thị ---------- */
    function summary() {
      var rows = [];
      if (S.text.trim()) rows.push(['Mô tả', S.text.trim()]);
      if (S.need) rows.push(['Nhu cầu', S.need]);
      if (S.style.length) rows.push(['Phong cách', S.style.join(', ')]);
      if (S.form) rows.push(['Form chuột', S.form]);
      if (S.budget != null) rows.push(['Ngân sách tối đa', money(S.budget)]);
      return rows;
    }
    function hasInput() { return !!(S.text.trim() || S.need || S.style.length || S.form || S.budget != null); }
    function render() {
      var st = sending ? 'thinking' : listening ? 'listening' : (hasResult && resultOk) ? 'happy' : 'reading';
      bot.dataset.state = st;
      bot.style.setProperty('--gai-eye-x', (Math.sin(S.text.length * 0.45) * 6).toFixed(2) + 'px');
      stage.classList.toggle('is-active', S.text.length > 0 || listening || sending || hasResult);
      Object.keys(OPT).forEach(function (k) {
        var p = pickers[k], v = OPT[k].multi ? S[k] : (S[k] ? [S[k]] : []);
        p.val.textContent = v.length > 1 ? v.length + ' mục' : (v[0] || '');
        p.btn.classList.toggle('is-set', v.length > 0);
        [].forEach.call(p.pop.querySelectorAll('.gai-opt'), function (b) { b.setAttribute('aria-pressed', v.indexOf(b.dataset.v) >= 0 ? 'true' : 'false'); });
      });
      var bp = pickers.budget; bp.val.textContent = S.budget != null ? money(S.budget) : ''; bp.btn.classList.toggle('is-set', S.budget != null);
      var shown = S.budget != null ? S.budget : BUDGET.def;
      moneyOut.textContent = S.budget != null ? money(shown) : 'Chưa chọn'; moneyBox.classList.toggle('is-unset', S.budget == null);
      if (document.activeElement !== rng || S.budget == null) rng.value = shown;
      rng.style.setProperty('--gai-fill', ((shown - BUDGET.min) / (BUDGET.max - BUDGET.min) * 100).toFixed(1) + '%');
      [].forEach.call(bp.pop.querySelectorAll('.gai-opt'), function (b) { b.setAttribute('aria-pressed', S.budget === +b.dataset.v ? 'true' : 'false'); });
      reset.hidden = !(S.need || S.style.length || S.form || S.budget != null);
      mic.classList.toggle('is-on', listening); mic.setAttribute('aria-label', listening ? 'Dừng nhập bằng giọng nói' : 'Nhập bằng giọng nói'); wave.hidden = !listening;
      send.disabled = !sending && !hasInput();
      send.classList.toggle('is-busy', sending);
      send.setAttribute('aria-label', sending ? 'Huỷ yêu cầu' : 'Gửi yêu cầu'); send.title = sending ? 'Bấm để huỷ' : 'Gửi yêu cầu';
      input.disabled = sending;
      input.placeholder = listening ? 'Đang nghe… hãy nói tiếp' : sending ? 'Đang phân tích nhu cầu của bạn…' : 'Ví dụ: Tôi chơi Valorant, thích chuột nhẹ, ngân sách khoảng 1 triệu…';
      chipsBox.hidden = sending || hasResult;
      statusBox.hidden = !sending;
    }

    /* ---------- gửi ---------- */
    var resultOk = true;
    function clearResult() { hasResult = false; resultOk = true; resultBox.hidden = true; resultBox.textContent = ''; }
    function payload() {
      return { prompt: S.text.trim(), need: S.need, style: S.style.slice(), mouseShape: S.form, budgetMax: S.budget, currency: 'VND', locale: 'vi-VN', createdAt: new Date().toISOString() };
    }
    function cancel() {
      run++; clearInterval(stepTimer); sending = false; render(); input.focus();
    }
    var lastRows = [];
    function go(data, rows) {
      var my = ++run, i = 0; lastRows = rows;
      sending = true; statusT.textContent = STEPS[0]; render();
      clearInterval(stepTimer); stepTimer = setInterval(function () { i = (i + 1) % STEPS.length; statusT.textContent = STEPS[i]; }, 650);
      window.GearAI.lastRequest = data;
      try { document.dispatchEvent(new CustomEvent('gear-ai:submit', { detail: data })); } catch (_) {}
      var reply = null, failed = false;
      Promise.all([handler ? Promise.resolve().then(function () { return handler(data); }).then(function (r) { reply = r; }, function () { failed = true; }) : Promise.resolve(), delay(handler ? 900 : 1900)]).then(function () {
        if (my !== run) return;
        clearInterval(stepTimer); sending = false;
        showResult(data, rows, reply, failed);
      });
    }
    function submit() {
      if (sending || !hasInput()) return;
      stopListening(); setOpen(null); clearResult();
      go(payload(), summary());
    }
    /* tinh chỉnh tiếp từ nút gợi ý (giữ nguyên yêu cầu gốc, thêm hành động) */
    function follow(act) {
      if (sending) return;
      var base = window.GearAI.lastRequest || payload();
      clearResult(); go(Object.assign({}, base, { follow: act, createdAt: new Date().toISOString() }), lastRows.length ? lastRows : summary());
    }
    /* thẻ sản phẩm gợi ý (dữ liệu lấy từ window.GEAR.products) */
    function picks(list) {
      var G = window.GEAR || {}, P = G.products || {}, phone = G.store && G.store.order && G.store.order.phone;
      /* Resolve links from the actual site root, not G.root: on the homepage
         G.root may contain a nested-page prefix and sends links outside the site. */
      var gearScript = document.querySelector('script[src*="assets/gear/gear.js"]');
      var siteRoot = gearScript ? new URL('../../', gearScript.src) : new URL('./', document.baseURI);
      var productUrl = function (path) { return new URL(path || '', siteRoot).href; };
      var wrap = el('div', 'gai-picks');
      list.forEach(function (it) {
        var p = P[it.slug]; if (!p) return;
        var card = el('article', 'gai-rec'), pic = el('a', 'gai-rec__img'); pic.href = productUrl(p.url); pic.setAttribute('aria-label', p.name);
        var img = document.createElement('img'); img.src = productUrl(p.img); img.alt = p.name; img.loading = 'lazy'; pic.appendChild(img);
        var body = el('div', 'gai-rec__body');
        body.appendChild(el('h5', 'gai-rec__name', p.name)); body.appendChild(el('p', 'gai-rec__price', p.pd ? 'Giá: ' + p.pd : 'Giá: liên hệ'));
        if (it.reasons && it.reasons.length) { var ul = el('ul', 'gai-rec__why'); it.reasons.forEach(function (r) { ul.appendChild(el('li', null, r)); }); body.appendChild(ul); }
        if (it.warn && it.warn.length) body.appendChild(el('p', 'gai-rec__warn', 'Lưu ý: ' + it.warn.join('; ') + '.'));
        var row = el('div', 'gai-rec__btns'), v = el('a', 'gai-btn', 'Xem sản phẩm'); v.href = productUrl(p.url); row.appendChild(v);
        if (phone) { var z = el('a', 'gai-btn gai-btn--solid', 'Gọi hotline'); z.href = 'tel:' + String(phone).replace(/[^\d+]/g, ''); z.setAttribute('data-no-fx', ''); row.appendChild(z); }
        body.appendChild(row); card.appendChild(pic); card.appendChild(body); wrap.appendChild(card);
      });
      return wrap;
    }
    function cmpTable(c) {
      var wrap = el('div', 'gai-cmp-wrap'), t = el('table', 'gai-cmp'), th = el('tr'); th.appendChild(el('th', null, ''));
      c.cols.forEach(function (n) { th.appendChild(el('th', 'gai-cmp__h', n)); }); var hd = el('thead'); hd.appendChild(th); t.appendChild(hd);
      var tb = el('tbody'); c.rows.forEach(function (r) { var tr = el('tr'); r.forEach(function (v, i) { tr.appendChild(el(i ? 'td' : 'th', null, v)); }); tb.appendChild(tr); });
      t.appendChild(tb); wrap.appendChild(t); return wrap;
    }
    function showResult(data, rows, reply, failed) {
      hasResult = true; resultOk = !failed; resultBox.textContent = '';
      var t = el('h4', 'gai-result__t', failed ? 'Chưa gửi được yêu cầu' : (reply && reply.title ? reply.title : (reply && reply.reply ? 'Gợi ý từ trợ lý' : 'Đã ghi nhận yêu cầu của bạn')));
      resultBox.appendChild(t);
      if (reply && typeof reply.reply === 'string') resultBox.appendChild(el('p', 'gai-reply', reply.reply));
      var secs = function (after) {
        if (!reply || !Array.isArray(reply.sections)) return;
        reply.sections.forEach(function (sec) {
          if (!!sec.pos !== after) return;
          var box = el('section', 'gai-sec' + (sec.tone ? ' gai-sec--' + sec.tone : ''));
          if (sec.h) box.appendChild(el('h5', 'gai-sec__h', sec.h));
          if (sec.p) box.appendChild(el('p', 'gai-sec__p', sec.p));
          if (sec.ul && sec.ul.length) { var ul = el('ul', 'gai-sec__ul'); sec.ul.forEach(function (x) { ul.appendChild(el('li', null, x)); }); box.appendChild(ul); }
          resultBox.appendChild(box);
        });
      };
      secs(false);
      if (reply && Array.isArray(reply.products) && reply.products.length) resultBox.appendChild(picks(reply.products));
      secs(true);
      if (reply && reply.compare) resultBox.appendChild(cmpTable(reply.compare));
      if (reply && Array.isArray(reply.chips) && reply.chips.length) {
        var fw = el('div', 'gai-follow'); fw.appendChild(el('p', 'gai-follow__t', reply.chipsTitle || 'Bạn có thể bấm nhanh:'));
        reply.chips.forEach(function (c) { var b = el('button', 'gai-chip gai-chip--follow', c.label); b.type = 'button'; b.addEventListener('click', function () { follow(c.act); }); fw.appendChild(b); });
        resultBox.appendChild(fw);
      }
      if (reply && reply.note) resultBox.appendChild(el('p', 'gai-result__note', reply.note));
      else if (failed) resultBox.appendChild(el('p', 'gai-result__note', 'Có lỗi khi kết nối trợ lý. Bạn thử lại sau hoặc liên hệ cửa hàng để được tư vấn trực tiếp.'));
      else {
        var dl = el('dl', 'gai-sum');
        rows.forEach(function (r) { dl.appendChild(el('dt', null, r[0])); dl.appendChild(el('dd', null, r[1])); });
        resultBox.appendChild(dl);
        resultBox.appendChild(el('p', 'gai-result__note', 'Trợ lý AI chưa được kết nối nên chưa thể tự gợi ý sản phẩm. Bạn có thể gửi yêu cầu này cho cửa hàng để được tư vấn trực tiếp theo đúng nhu cầu.'));
      }
      var btns = el('div', 'gai-result__btns');
      var contact = el('a', 'gai-btn gai-btn--solid', 'Liên hệ cửa hàng →'); contact.href = 'pages/contact/index.html';
      var copy = el('button', 'gai-btn', 'Sao chép yêu cầu'); copy.type = 'button';
      copy.addEventListener('click', function () {
        var txt = 'Yêu cầu tư vấn Gaming Gear\n' + rows.map(function (r) { return '- ' + r[0] + ': ' + r[1]; }).join('\n');
        var done = function () { copy.textContent = 'Đã sao chép ✓'; setTimeout(function () { copy.textContent = 'Sao chép yêu cầu'; }, 1800); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt, done); }); else fallbackCopy(txt, done);
      });
      var again = el('button', 'gai-btn', 'Hỏi lại'); again.type = 'button';
      again.addEventListener('click', function () { try { document.dispatchEvent(new CustomEvent('gear-ai:reset')); } catch (_) {} clearResult(); setText(''); S.need = S.form = S.budget = null; S.style = []; render(); input.focus(); });
      [contact, copy, again].forEach(function (b) { btns.appendChild(b); }); resultBox.appendChild(btns);
      resultBox.hidden = false; setText(''); render();
    }
    function fallbackCopy(txt, done) {
      var ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (_) {} document.body.removeChild(ta);
    }

    render(); fit();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* form liên hệ: mở ứng dụng email với nội dung điền sẵn (site tĩnh, không có máy chủ) */
document.addEventListener('submit', function (e) {
  var f = e.target.closest && e.target.closest('[data-gear-contact]');
  if (!f) return;
  e.preventDefault();
  var d = new FormData(f);
  var body = 'Họ tên: ' + d.get('name') + '\nĐiện thoại: ' + d.get('phone') + '\n\n' + d.get('msg');
  location.href = 'mailto:' + f.getAttribute('data-to') + '?subject=' + encodeURIComponent('Liên hệ từ website – ' + d.get('name')) + '&body=' + encodeURIComponent(body);
});

/* hiện dần các section nội dung khi cuộn tới */
(function () {
  document.documentElement.classList.add('js');
  function init() {
    var els = document.querySelectorAll('[data-gear-reveal]');
    if (!('IntersectionObserver' in window)) { [].forEach.call(els, function (e) { e.classList.add('is-in'); }); return; }
    var io = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('is-in'); io.unobserve(x.target); } }); }, { threshold: 0.12 });
    [].forEach.call(els, function (e) { io.observe(e); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* parallax nhẹ cho bàn phím ở footer (tắt khi giảm chuyển động) */
(function () {
  var run = function () {
    var hero = document.querySelector('[data-gk-hero]'); var kb = document.querySelector('[data-gk-kb]');
    if (!hero || !kb || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var raf = 0, tx = 0, ty = 0;
    function apply() { raf = 0; kb.style.setProperty('--px', tx.toFixed(3)); kb.style.setProperty('--py', ty.toFixed(3)); }
    var f = document.querySelector('.gear-footer');
    f.addEventListener('pointermove', function (e) { var r = f.getBoundingClientRect(); tx = (e.clientX - r.left) / r.width * 2 - 1; ty = (e.clientY - r.top) / r.height * 2 - 1; if (!raf) raf = requestAnimationFrame(apply); }, { passive: true });
    f.addEventListener('pointerleave', function () { tx = ty = 0; if (!raf) raf = requestAnimationFrame(apply); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();

/* độ dày 3D cho bàn phím ở footer: nhân bản ảnh thành các lớp xếp sâu dần */
(function () {
  var run = function () {
    var kb = document.querySelector('[data-gk-kb]'); if (!kb || kb.querySelector('.gk-layer')) return;
    var top = kb.querySelector('img'); if (!top) return;
    top.classList.add('gk-top');
    for (var i = 1; i <= 12; i++) {
      var l = top.cloneNode(false); l.className = 'gk-layer'; l.alt = ''; l.setAttribute('aria-hidden', 'true'); l.removeAttribute('loading');
      l.style.transform = 'translateZ(' + (-i * 1.8) + 'px)'; kb.insertBefore(l, top);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();

/* gallery esports: khoá chiều cao hàng theo trạng thái cao nhất khi từng card nở, để trang không bị giật lên xuống lúc hover */
(function () {
  var run = function () {
    var tr = document.querySelector('.gear-gallery__track'); if (!tr) return;
    var mq = window.matchMedia('(min-width:1280px) and (hover:hover)'), t = 0;
    function lock() {
      tr.style.minHeight = ''; if (!mq.matches) return;
      var cards = [].slice.call(tr.children), max = 0;
      tr.classList.add('is-measuring');
      cards.forEach(function (c) { c.classList.add('is-probe'); max = Math.max(max, tr.offsetHeight); c.classList.remove('is-probe'); });
      tr.classList.remove('is-measuring'); tr.style.minHeight = max + 'px';
    }
    function later() { clearTimeout(t); t = setTimeout(lock, 120); }
    lock(); window.addEventListener('resize', later);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(lock);
    window.addEventListener('load', lock);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();

/* Footer "Tìm kiếm": mở khung tìm kiếm có sẵn của header; không có thì đi tới trang tất cả sản phẩm (href). */
(function () {
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-gear-search]'); if (!a) return;
    var b = document.querySelector('.search-pill-button, [aria-label="Tìm kiếm"]'); if (!b) return;
    e.preventDefault(); b.click();
  });
})();

/* Tài khoản (Supabase Auth): nạp auth.css, auth-config.js, auth.js cạnh file này. Khách không đăng nhập vẫn dùng trang bình thường. */
(function (me) {
  if (!me || !me.src) return;
  var base = me.src.replace(/gear\.js.*$/, ''), v = '?v=20261222-auth2';
  var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = base + 'auth.css' + v; document.head.appendChild(css);
  ['auth-config.js', 'auth.js'].forEach(function (f) {
    var s = document.createElement('script'); s.src = base + f + v; s.async = false; document.head.appendChild(s);
  });
})(document.currentScript);
