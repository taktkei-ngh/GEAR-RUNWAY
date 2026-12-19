'use strict';
/* DOM tối thiểu (không phụ thuộc gói ngoài) đủ để chạy NGUYÊN VĂN assets/gear/reviews.js trong Node.
 * Hỗ trợ: tạo/nối/xoá phần tử, textContent, class, thuộc tính, bộ chọn [attr] .class tag và danh sách phân tách bằng dấu phẩy. */
class TextNode {
  constructor(t) { this.nodeType = 3; this.data = String(t); this.parentNode = null; }
  get textContent() { return this.data; } set textContent(v) { this.data = String(v); }
  cloneNode() { return new TextNode(this.data); }
}
function matches(el, part) {
  part = part.trim(); if (!part) return false;
  const m = part.match(/^\[([\w-]+)\]$/); if (m) return Object.prototype.hasOwnProperty.call(el.attrs, m[1]);
  if (part[0] === '.') return el._cls.has(part.slice(1));
  return el.tagName === part.toUpperCase();
}
class Element {
  constructor(tag) {
    this.nodeType = 1; this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.parentNode = null; this.attrs = {}; this._cls = new Set();
    this.style = { _p: {}, setProperty(k, v) { this._p[k] = v; } }; this.listeners = {}; this.hidden = false; this.open = false; this.value = ''; this.clientWidth = 1200; this.scrollWidth = 100000;
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get className() { return [...this._cls].join(' '); } set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() { const s = this._cls; return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), toggle: (c, f) => { const on = f === undefined ? !s.has(c) : !!f; if (on) s.add(c); else s.delete(c); return on; }, contains: (c) => s.has(c) }; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes.forEach((n) => { n.parentNode = null; }); this.childNodes = []; if (v !== '' && v != null) this.appendChild(new TextNode(v)); }
  appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); return n; }
  append(...ns) { ns.forEach((n) => this.appendChild(typeof n === 'string' ? new TextNode(n) : n)); }
  removeChild(n) { const i = this.childNodes.indexOf(n); if (i >= 0) { this.childNodes.splice(i, 1); n.parentNode = null; } return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  cloneNode(deep) { const c = new Element(this.tagName); c.attrs = { ...this.attrs }; c._cls = new Set(this._cls); if (deep) this.childNodes.forEach((ch) => c.appendChild(ch.cloneNode(true))); return c; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  showModal() { this.open = true; } close() { this.open = false; }
  querySelectorAll(sel) {
    const parts = String(sel).split(','), out = [];
    (function walk(node) { node.childNodes.forEach((ch) => { if (ch.nodeType === 1) { if (parts.some((p) => matches(ch, p))) out.push(ch); walk(ch); } }); })(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
class ImageEl extends Element { constructor() { super('img'); this.src = ''; this.alt = ''; } }
function makeStorage(initial) {
  const m = new Map(Object.entries(initial || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, has: (k) => m.has(k), keys: () => [...m.keys()] };
}
module.exports = { Element, TextNode, ImageEl, makeStorage };
