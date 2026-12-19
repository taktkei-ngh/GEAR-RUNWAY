'use strict';
/* Chạy NGUYÊN VĂN assets/gear/reviews.js trong vm với DOM giả + fetch giả. Không mạng, không Supabase, không sửa tệp nguồn. */
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const { Element, TextNode, ImageEl, makeStorage } = require('./dom-stub');
const SRC_PATH = process.env.REVIEWS_JS || path.join(__dirname, '..', '..', '..', 'assets', 'gear', 'reviews.js');
const SRC = fs.readFileSync(SRC_PATH, 'utf8');
const flush = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
function el(tag, attrs, children) { const e = new Element(tag); Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v)); (children || []).forEach((c) => e.appendChild(c)); return e; }
function homeRoot() { return el('section', { 'data-gear-reviews-home': '' }, [el('span', { 'data-gr-avg': '' }), el('span', { 'data-gr-stars': '' }), el('span', { 'data-gr-count': '' }), el('div', { 'data-gr-rows': '' }), el('button', { 'data-gr-write': '' })]); }
function pageRoot() { return el('section', { 'data-gear-reviews-page': '' }, [el('span', { 'data-gr-avg': '' }), el('span', { 'data-gr-stars': '' }), el('span', { 'data-gr-count': '' }), el('div', { 'data-gr-dist': '' }), el('div', { 'data-gr-grid': '' }), el('button', { 'data-gr-more': '' }), el('p', { 'data-gr-result': '' }), el('input', { 'data-gr-q': '' }), el('select', { 'data-gr-sort': '' }), el('button', { 'data-gr-write': '' })]); }
/* opts: host, search, hash, cfg, page ('home'|'page'), storage (object), fetch (req)=>Promise<{status,json}|throws> */
async function load(opts) {
  opts = opts || {}; const calls = [], logs = { error: [], warn: [] };
  const location = { hostname: opts.host || 'www.example-shop.vn', search: opts.search || '', hash: opts.hash || '', pathname: '/index.html', origin: 'https://' + (opts.host || 'www.example-shop.vn'), href: '' };
  const storage = makeStorage(opts.storage);
  const document = { readyState: 'complete', body: new Element('body'), createElement: (t) => new Element(t), createTextNode: (t) => new TextNode(t), addEventListener() {} };
  document.querySelector = (s) => document.body.querySelector(s); document.querySelectorAll = (s) => document.body.querySelectorAll(s);
  const root = (opts.page === 'page') ? pageRoot() : homeRoot(); document.body.appendChild(root);
  const fakeFetch = (url, init) => {
    init = init || {}; const req = { url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined, signal: init.signal };
    calls.push(req);
    const h = opts.fetch || (() => ({ status: 200, json: [] }));
    return new Promise((resolve, reject) => {
      if (req.signal) req.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
      Promise.resolve().then(() => h(req)).then((res) => { if (res === 'HANG') return; resolve({ ok: res.status >= 200 && res.status < 300, status: res.status, text: () => Promise.resolve(res.json === undefined ? '' : JSON.stringify(res.json)) }); }, reject);
    });
  };
  const sandbox = {
    document, location, localStorage: storage, fetch: fakeFetch, URLSearchParams, AbortController, atob, btoa, console: { error: (...a) => logs.error.push(a.join(' ')), warn: (...a) => logs.warn.push(a.join(' ')), log() {} },
    setTimeout: (...a) => globalThis.setTimeout(...a), clearTimeout: (...a) => globalThis.clearTimeout(...a), addEventListener() {}, Image: ImageEl, confirm: () => true,
    history: { replaceState(_s, _t, url) { const u = String(url); const i = u.indexOf('#'); location.hash = i >= 0 ? u.slice(i) : ''; } },
  };
  sandbox.window = sandbox; sandbox.GEAR = opts.cfg !== undefined ? { reviews: opts.cfg } : undefined;
  vm.createContext(sandbox); new vm.Script(SRC, { filename: 'reviews.js' }).runInContext(sandbox);
  await flush();
  const dialog = () => document.body.querySelector('.gr-dialog__body');
  const texts = (node) => node.querySelectorAll('button').map((b) => b.textContent);
  return { sandbox, document, root, calls, logs, storage, flush, dialog, texts, location,
    text: () => root.textContent, toasts: () => document.body.querySelectorAll('.gr-toast').map((t) => t.textContent),
    clickWrite: async () => { root.querySelectorAll('[data-gr-write]').forEach((b) => b.onclick && b.onclick()); await flush(); } };
}
module.exports = { load, flush, SRC, SRC_PATH };
