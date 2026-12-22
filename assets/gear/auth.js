/*
 * auth.js – Đăng ký / Đăng nhập / Đăng xuất / Quên mật khẩu cho GEAR RUNWAY bằng SDK chính thức @supabase/supabase-js.
 * Cấu hình: auth-config.js (window.GEAR_AUTH). Độc lập với reviews.js (chưa nối gửi đánh giá).
 * SDK chỉ được tải khi cần (đã có phiên, đang quay về từ email, hoặc khách mở bảng tài khoản).
 * Dữ liệu người dùng chỉ được chèn bằng textContent.
 * Giai đoạn sau dùng: GearAuth.getClient().then(client => …) và sự kiện 'gear-auth:change'.
 */
(function () {
  'use strict';
  if (window.GearAuth) return;
  var CFG = window.GEAR_AUTH || {};
  var STORE_KEY = 'gear-runway-auth';
  var me = document.currentScript;
  var BASE = me && me.src ? me.src.replace(/auth\.js.*$/, '') : 'assets/gear/';

  var client = null, clientPromise = null, user = null, profile = null;
  var ready = false, leaving = false;
  var btn = null, dlg = null, body = null, mode = 'login', recovering = false;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function stored() { try { return !!localStorage.getItem(STORE_KEY); } catch (e) { return false; } }

  /* Chặn nhầm khóa quản trị: sb_secret_… hoặc JWT có role khác "anon". */
  function keyProblem() {
    var k = String(CFG.anonKey || '').trim();
    if (!CFG.url || !k) return 'missing';
    if (/^sb_publishable_/.test(k)) return '';
    if (/^sb_secret_/.test(k)) return 'secret';
    try {
      var p = k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(p)).role === 'anon' ? '' : 'secret';
    } catch (e) { return 'invalid'; }
  }

  /* ---------------- SDK + phiên ---------------- */
  function loadScript(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = function () { s.remove(); fail(new Error('sdk_load')); };
      document.head.appendChild(s);
    });
  }

  function getClient() {
    if (clientPromise) return clientPromise;
    var bad = keyProblem();
    if (bad) {
      if (bad !== 'missing') console.error('[GearAuth] anonKey không hợp lệ hoặc là khóa bí mật. Chỉ dùng khóa publishable/anon.');
      return Promise.reject(new Error('config_' + bad));
    }
    var hadSession = stored();
    var returning = readReturn();
    var sdk = window.supabase && window.supabase.createClient ? Promise.resolve() : loadScript(BASE + 'vendor/supabase.js?v=2.121.0');
    clientPromise = sdk.then(function () {
      client = window.supabase.createClient(CFG.url, String(CFG.anonKey).trim(), {
        /* gear.js thay window.fetch và trả dữ liệu rỗng cho mọi request ra ngoài -> phải dùng fetch gốc */
        global: { fetch: window.GearNativeFetch || window.fetch.bind(window) },
        auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: STORE_KEY }
      });
      client.auth.onAuthStateChange(function (event, session) {
        /* không gọi API Supabase trực tiếp trong callback (tránh khóa chéo) */
        setTimeout(function () { onAuth(event, session); }, 0);
      });
      return client.auth.getSession().then(function (r) {
        var session = r.data && r.data.session;
        ready = true;
        apply(session ? session.user : null);
        if (returning.error) toast('Liên kết trong email không hợp lệ hoặc đã hết hạn. Hãy yêu cầu liên kết mới.', true);
        else if (returning.recovery) {
          if (returning.code && session) startRecovery();
          else if (returning.code) toast('Không dùng được liên kết đặt lại mật khẩu. Hãy mở nó trên đúng trình duyệt đã gửi yêu cầu, hoặc gửi yêu cầu mới.', true);
        }
        else if (returning.code && !session) toast('Nếu bạn vừa xác nhận email, hãy đăng nhập để tiếp tục.');
        else if (returning.code && session) toast('Đã xác nhận email và đăng nhập.');
        else if (hadSession && !session && !stored()) toast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.', true);
        if (returning.code || returning.error || returning.recovery) cleanUrl();
        if (session) verify();
        return client;
      });
    }).catch(function (e) { clientPromise = null; throw e; });
    return clientPromise;
  }

  function readReturn() {
    var q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
    return { code: !!q.get('code'), error: !!(q.get('error_code') || h.get('error_code')), recovery: q.get('gra') === 'recovery' };
  }
  function cleanUrl() {
    var q = new URLSearchParams(location.search);
    ['code', 'gra', 'error', 'error_code', 'error_description'].forEach(function (k) { q.delete(k); });
    var s = q.toString(), hash = /error_code=/.test(location.hash) ? '' : location.hash;
    history.replaceState(history.state, '', location.pathname + (s ? '?' + s : '') + hash);
  }

  /* Hỏi máy chủ để chắc phiên còn hiệu lực (tài khoản bị khóa/xóa, token bị thu hồi). Lỗi mạng thì giữ nguyên. */
  function verify() {
    client.auth.getUser().then(function (r) {
      var s = r.error && r.error.status;
      if (s === 401 || s === 403 || (r.error && r.error.name === 'AuthSessionMissingError')) {
        client.auth.signOut({ scope: 'local' }).then(function () { apply(null); });
      }
    });
  }

  function onAuth(event, session) {
    if (event === 'INITIAL_SESSION') return;
    if (event === 'PASSWORD_RECOVERY' && session) { apply(session.user); startRecovery(); return; }
    if (event === 'SIGNED_OUT') {
      var was = !!user; apply(null);
      if (was && !leaving) toast('Phiên đăng nhập đã kết thúc, vui lòng đăng nhập lại.', true);
      return;
    }
    if (session) apply(session.user);
  }

  function apply(next) {
    var changed = (user && user.id) !== (next && next.id);
    user = next || null;
    if (changed) profile = null;
    if (!user) recovering = false;
    paintButton();
    if (dlg && dlg.open && changed) render();
    if (user && changed) loadProfile();
    if (changed) document.dispatchEvent(new CustomEvent('gear-auth:change', { detail: { signedIn: !!user } }));
  }

  function loadProfile() {
    var id = user.id;
    /* RLS chỉ cho đọc hồ sơ của mình; vẫn lọc theo id vì tài khoản Admin đọc được mọi hồ sơ. Không ghi profiles. */
    client.from('profiles').select('display_name, verified').eq('id', id).maybeSingle().then(function (r) {
      if (!user || user.id !== id || r.error || !r.data) return;
      profile = r.data; paintButton();
      if (dlg && dlg.open && !recovering) render(); /* không xóa mật khẩu đang gõ */
    });
  }

  function displayName() {
    var m = (user && user.user_metadata) || {};
    return String((profile && profile.display_name) || m.full_name || m.name || (user && user.email && user.email.split('@')[0]) || 'Thành viên').slice(0, 60);
  }

  /* ---------------- thông báo lỗi ---------------- */
  function message(e) {
    var c = (e && e.code) || '', m = (e && e.message) || '';
    if (/^config_/.test(m)) return 'Đăng nhập chưa được cấu hình. Vui lòng quay lại sau.';
    if (m === 'sdk_load' || (e && e.name === 'AuthRetryableFetchError') || /fetch/i.test(m)) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
    if (c === 'invalid_credentials' || /invalid login credentials/i.test(m)) return 'Email hoặc mật khẩu không đúng.';
    if (c === 'email_not_confirmed') return 'Email chưa được xác nhận. Hãy mở thư xác nhận trong hộp thư của bạn.';
    if (c === 'user_already_exists' || c === 'email_exists') return 'Không thể tạo tài khoản với email này. Nếu bạn đã có tài khoản, hãy đăng nhập.';
    if (c === 'same_password') return 'Mật khẩu mới phải khác mật khẩu cũ.';
    if (c === 'reauthentication_needed' || c === 'session_not_found') return 'Phiên đã cũ. Hãy yêu cầu liên kết đặt lại mật khẩu mới.';
    if (c === 'weak_password') return 'Mật khẩu quá yếu. Hãy dùng mật khẩu dài hơn, gồm chữ và số.';
    if (c === 'email_address_invalid' || c === 'validation_failed') return 'Địa chỉ email không hợp lệ.';
    if (c === 'email_address_not_authorized') return 'Hệ thống chưa gửi được thư tới địa chỉ này. Vui lòng liên hệ cửa hàng.';
    if (c === 'signup_disabled' || c === 'email_provider_disabled') return 'Cửa hàng đang tạm ngừng nhận đăng ký.';
    if ((e && e.status === 429) || /rate_limit/.test(c)) return 'Bạn thao tác quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.';
    return 'Có lỗi xảy ra, vui lòng thử lại.';
  }

  /* ---------------- giao diện ---------------- */
  function toast(text, bad) {
    var t = el('div', 'gra-toast' + (bad ? ' is-bad' : ''), text); t.setAttribute('role', bad ? 'alert' : 'status');
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 5000);
  }

  var ICON = '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="8" r="3.75"/><path d="M4.75 20c.6-3.7 3.5-5.75 7.25-5.75s6.65 2.05 7.25 5.75" stroke-linecap="round"/></svg>';

  function paintButton() {
    if (!btn) return;
    btn.textContent = '';
    if (user) {
      btn.appendChild(el('span', 'gra-initial', displayName().charAt(0).toUpperCase()));
      btn.setAttribute('aria-label', 'Tài khoản của bạn'); btn.title = 'Tài khoản';
    } else {
      btn.innerHTML = ICON;
      btn.setAttribute('aria-label', 'Đăng nhập hoặc đăng ký'); btn.title = 'Đăng nhập';
    }
    btn.dataset.state = user ? 'in' : 'out';
  }

  function mountButton() {
    var actions = document.querySelector('header-actions');
    if (!actions) return;
    btn = el('button', 'header-actions__action button-unstyled gra-trigger'); btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.onclick = function () { open('login'); };
    actions.insertBefore(btn, actions.querySelector('[data-testid="cart-drawer-trigger"]'));
    paintButton();
  }

  function ensureDialog() {
    if (dlg) return;
    dlg = el('dialog', 'gra-dialog'); dlg.setAttribute('aria-labelledby', 'gra-title');
    var x = el('button', 'gra-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Đóng'); x.onclick = function () { dlg.close(); };
    body = el('div', 'gra-body');
    dlg.appendChild(x); dlg.appendChild(body); document.body.appendChild(dlg);
    var downOutside = false; /* kéo bôi đen chữ ra ngoài khung không làm đóng bảng */
    dlg.addEventListener('pointerdown', function (e) { downOutside = e.target === dlg; });
    dlg.addEventListener('click', function (e) { if (downOutside && e.target === dlg) dlg.close(); });
    dlg.addEventListener('keydown', function (e) { e.stopPropagation(); });
    dlg.addEventListener('close', function () { body.textContent = ''; });
  }

  function open(which) {
    ensureDialog(); mode = which || 'login';
    render();
    if (!dlg.open) dlg.showModal();
    if (!keyProblem()) getClient().catch(function (e) { status(message(e), true); });
  }

  function status(text, bad) {
    var m = body && body.querySelector('.gra-msg'); if (!m) return;
    m.textContent = text || ''; m.classList.toggle('is-bad', !!bad);
  }

  function head(title, sub) {
    body.appendChild(el('p', 'gra-eyebrow', 'GEAR RUNWAY'));
    var h = el('h2', 'gra-title', title); h.id = 'gra-title'; body.appendChild(h);
    if (sub) body.appendChild(el('p', 'gra-sub', sub));
  }

  function field(form, label, type, name, auto, extra) {
    var wrap = el('label', 'gra-field'); wrap.appendChild(el('span', '', label));
    var i = el('input'); i.type = type; i.name = name; i.autocomplete = auto; i.required = true;
    for (var k in extra || {}) i[k] = extra[k];
    wrap.appendChild(i); form.appendChild(wrap); return i;
  }

  function render() {
    if (!body) return;
    body.textContent = '';
    if (user) return recovering ? recoverView() : accountView();
    var bad = keyProblem();
    if (bad) {
      head('Tài khoản đang được thiết lập', 'Chức năng đăng nhập chưa sẵn sàng. Bạn vẫn xem sản phẩm và đánh giá bình thường.');
      return;
    }
    if (stored() && !ready) { head('Tài khoản'); body.appendChild(el('p', 'gra-sub', 'Đang tải…')); return; }
    if (mode === 'forgot') return forgotView();
    authView();
  }

  function startRecovery() {
    if (recovering) return;
    recovering = true; open('recover');
  }

  function submitButton(f, label) {
    var m = el('p', 'gra-msg'); m.setAttribute('aria-live', 'polite');
    var go = el('button', 'gra-btn', label); go.type = 'submit';
    f.appendChild(m); f.appendChild(go); body.appendChild(f);
    return function (on, wait) {
      f.setAttribute('aria-busy', String(on)); go.disabled = on; go.classList.toggle('is-loading', on);
      go.textContent = on ? wait : label;
    };
  }

  function linkButton(label, fn) {
    var b = el('button', 'gra-link', label); b.type = 'button'; b.onclick = fn; return b;
  }

  function forgotView() {
    head('Quên mật khẩu', 'Nhập email đã đăng ký để nhận liên kết đặt lại mật khẩu. Hãy mở liên kết trên chính trình duyệt này.');
    var f = el('form', 'gra-form');
    var email = field(f, 'Email', 'email', 'email', 'email');
    var busy = submitButton(f, 'Gửi liên kết');
    body.appendChild(linkButton('Quay lại đăng nhập', function () { mode = 'login'; render(); }));
    f.onsubmit = function (e) {
      e.preventDefault();
      if (f.getAttribute('aria-busy') === 'true') return;
      status(''); busy(true, 'Đang gửi…');
      getClient().then(function (c) {
        return c.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + location.pathname + '?gra=recovery' });
      }).then(function (r) {
        if (r.error) throw r.error;
        busy(false);
        /* cùng một câu trả lời cho mọi email: không tiết lộ tài khoản có tồn tại hay không */
        status('Nếu email này đã đăng ký, bạn sẽ nhận được thư đặt lại mật khẩu.');
      }).catch(function (er) { busy(false); status(message(er), true); });
    };
    email.focus();
  }

  function recoverView() {
    head('Đặt mật khẩu mới', user.email || '');
    var f = el('form', 'gra-form');
    var pass = field(f, 'Mật khẩu mới (tối thiểu 8 ký tự)', 'password', 'password', 'new-password', { minLength: 8, maxLength: 72 });
    var pass2 = field(f, 'Nhập lại mật khẩu mới', 'password', 'password2', 'new-password', { maxLength: 72 });
    var busy = submitButton(f, 'Lưu mật khẩu');
    f.onsubmit = function (e) {
      e.preventDefault();
      if (f.getAttribute('aria-busy') === 'true') return;
      status('');
      if (pass.value !== pass2.value) return status('Hai mật khẩu chưa khớp.', true);
      busy(true, 'Đang lưu…');
      getClient().then(function (c) {
        return c.auth.updateUser({ password: pass.value }).then(function (r) {
          if (r.error) throw r.error;
          /* thu hồi phiên trên các thiết bị khác; lỗi ở bước này không làm hỏng việc đổi mật khẩu */
          return c.auth.signOut({ scope: 'others' }).catch(function () {});
        });
      }).then(function () {
        recovering = false; busy(false); dlg.close(); toast('Đã đổi mật khẩu.');
      }).catch(function (er) { busy(false); status(message(er), true); });
    };
    pass.focus();
  }

  function authView() {
    var reg = mode === 'register';
    head(reg ? 'Tạo tài khoản' : 'Đăng nhập', 'Không bắt buộc: bạn vẫn xem sản phẩm và đánh giá mà không cần đăng nhập.');

    var tabs = el('div', 'gra-tabs');
    [['login', 'Đăng nhập'], ['register', 'Đăng ký']].forEach(function (t) {
      var b = el('button', 'gra-tab', t[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(mode === t[0]));
      b.onclick = function () {
        if (mode === t[0]) return;
        var old = body.querySelector('input[name=email]'), keep = old ? old.value : '';
        mode = t[0]; render();
        var next = body.querySelector('input[name=email]'); if (next) next.value = keep;
      };
      tabs.appendChild(b);
    });
    body.appendChild(tabs);

    var f = el('form', 'gra-form');
    var name = reg ? field(f, 'Tên hiển thị', 'text', 'name', 'nickname', { maxLength: 60 }) : null;
    var email = field(f, 'Email', 'email', 'email', 'email');
    var pass = field(f, reg ? 'Mật khẩu (tối thiểu 8 ký tự)' : 'Mật khẩu', 'password', 'password', reg ? 'new-password' : 'current-password', reg ? { minLength: 8, maxLength: 72 } : null);
    var pass2 = reg ? field(f, 'Nhập lại mật khẩu', 'password', 'password2', 'new-password', { maxLength: 72 }) : null;
    var m = el('p', 'gra-msg'); m.setAttribute('aria-live', 'polite');
    var go = el('button', 'gra-btn', reg ? 'Tạo tài khoản' : 'Đăng nhập'); go.type = 'submit';
    f.appendChild(m); f.appendChild(go); body.appendChild(f);
    if (!reg) body.appendChild(linkButton('Quên mật khẩu?', function () {
      var keep = email.value; mode = 'forgot'; render();
      var next = body.querySelector('input[name=email]'); if (next) next.value = keep;
    }));

    function busy(on) {
      f.setAttribute('aria-busy', String(on)); go.disabled = on; go.classList.toggle('is-loading', on);
      go.textContent = on ? (reg ? 'Đang tạo tài khoản…' : 'Đang đăng nhập…') : (reg ? 'Tạo tài khoản' : 'Đăng nhập');
    }

    f.onsubmit = function (e) {
      e.preventDefault();
      if (go.disabled) return;
      status('');
      if (reg && !name.value.trim()) return status('Vui lòng nhập tên hiển thị.', true);
      if (reg && pass.value !== pass2.value) return status('Hai mật khẩu chưa khớp.', true);
      busy(true);
      getClient().then(function (c) {
        var mail = email.value.trim();
        if (!reg) return c.auth.signInWithPassword({ email: mail, password: pass.value });
        return c.auth.signUp({
          email: mail, password: pass.value,
          options: { data: { full_name: name.value.trim() }, emailRedirectTo: location.origin + location.pathname }
        });
      }).then(function (r) {
        if (r.error) throw r.error;
        busy(false);
        if (r.data.session) { apply(r.data.session.user); dlg.close(); toast(reg ? 'Tạo tài khoản thành công.' : 'Đăng nhập thành công.'); return; }
        /* Bật xác nhận email: không nói email đã tồn tại hay chưa */
        body.textContent = '';
        head('Kiểm tra email của bạn', 'Nếu email này chưa được đăng ký, bạn sẽ nhận được thư xác nhận. Mở liên kết trong thư rồi đăng nhập.');
        var b = el('button', 'gra-btn', 'Về trang đăng nhập'); b.type = 'button'; b.onclick = function () { mode = 'login'; render(); }; body.appendChild(b);
      }).catch(function (er) {
        busy(false); status(message(er), true);
      });
    };
    email.focus();
    if (reg) name.focus();
  }

  function accountView() {
    head('Tài khoản');
    var card = el('div', 'gra-card');
    card.appendChild(el('span', 'gra-initial gra-initial--lg', displayName().charAt(0).toUpperCase()));
    var info = el('div', 'gra-info');
    info.appendChild(el('strong', '', displayName()));
    info.appendChild(el('span', '', user.email || ''));
    if (profile && profile.verified) info.appendChild(el('em', '', '✓ Email đã xác nhận'));
    card.appendChild(info); body.appendChild(card);
    var m = el('p', 'gra-msg'); m.setAttribute('aria-live', 'polite');
    var out = el('button', 'gra-btn', 'Đăng xuất'); out.type = 'button';
    out.onclick = function () {
      out.disabled = true; out.classList.add('is-loading'); out.textContent = 'Đang đăng xuất…'; leaving = true;
      /* scope local: chỉ đăng xuất trình duyệt này */
      getClient().then(function (c) { return c.auth.signOut({ scope: 'local' }); }).then(function (r) {
        if (r.error && stored()) throw r.error;
        apply(null); dlg.close(); toast('Đã đăng xuất.');
      }).catch(function (e) {
        out.disabled = false; out.classList.remove('is-loading'); out.textContent = 'Đăng xuất'; status(message(e), true);
      }).then(function () { setTimeout(function () { leaving = false; }, 50); });
    };
    body.appendChild(m); body.appendChild(out);
  }

  window.GearAuth = { open: open, getClient: getClient, getUser: function () { return user ? { id: user.id, email: user.email } : null; } };

  function boot() {
    mountButton();
    /* đăng nhập/đăng xuất ở tab khác */
    window.addEventListener('storage', function (e) {
      if (e.key !== STORE_KEY) return;
      if (!e.newValue) { leaving = true; apply(null); setTimeout(function () { leaving = false; }, 50); return; }
      getClient().then(function (c) { return c.auth.getSession(); }).then(function (r) { apply(r.data.session ? r.data.session.user : null); }).catch(function () {});
    });
    var back = readReturn();
    if (!keyProblem() && (stored() || back.code || back.error || back.recovery)) getClient().catch(function (e) { console.warn('[GearAuth]', e.message); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
