#!/usr/bin/env python3
"""
build.py – Chuyển bản lưu trữ Runway (Shopify tĩnh) thành cửa hàng gaming gear.

Cách chạy (từ thư mục gốc repo):
    python3 tools/build.py

Đầu vào:
    _src/**/index.html        Bản HTML gốc của Runway (KHÔNG sửa tay, dùng làm khuôn)
    data/catalog.json         Dữ liệu cửa hàng, sản phẩm, setup
    assets/gear/products/<slug>/*.webp|png|jpg|avif   Ảnh sản phẩm (01 = ảnh chính)
    assets/gear/setups/*      (tuỳ chọn) ảnh setup dọc 9:16 cho Runway

Đầu ra (ghi đè):
    index.html, pages/runway, pages/mouse-orbit, pages/scene-rail,
    products/<slug>/, collections/all, collections/<danh-muc>/

Nguyên tắc: chỉ thay NỘI DUNG (chữ, ảnh, link, JSON dữ liệu). Không đụng class,
CSS, keyframes hay JS của theme, nên toàn bộ animation/hover/responsive giữ nguyên.
"""
import copy
import datetime
import json
import os
import re
import shutil
import sys
from html import escape
from pathlib import Path

from bs4 import BeautifulSoup, Comment, NavigableString

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "_src"
GEAR = ROOT / "assets" / "gear"
IMG_EXT = (".webp", ".png", ".jpg", ".jpeg", ".avif")

CAT = json.loads((ROOT / "data" / "catalog.json").read_text(encoding="utf-8"))
STORE = CAT["store"]
CONTACT = STORE.get("contact_label") or "Liên hệ"
PRODUCTS = CAT["products"]
P = {p["slug"]: p for p in PRODUCTS}
CATS = CAT["categories"]
C = {c["slug"]: c for c in CATS}
SEC = CAT["sections"]

WARN = []


def warn(msg):
    WARN.append(msg)


# ---------------------------------------------------------------- dữ liệu phụ
def fmt_price(v, display=None):
    """Giá VND hoặc 'Liên hệ'. Không bao giờ tự sinh giá.
    display (price_display) là chuỗi giá do chủ shop cung cấp, ví dụ '3xxk' hoặc '1tr5xx': nếu có thì hiện nguyên văn."""
    if display:
        return str(display)
    if v in (None, "", 0):
        return CONTACT
    try:
        return f"{int(v):,}".replace(",", ".") + "₫"
    except (TypeError, ValueError):
        return str(v)


for i, p in enumerate(PRODUCTS):
    p["pid"] = 9100000000000 + i * 1000
    vs = p.get("variants") or []
    if not vs:
        vs = [{"title": "Mặc định"}]
        p["_default_only"] = True
    p["_variants"] = []
    for j, v in enumerate(vs):
        own = "price" in v or "price_display" in v  # phiên bản có giá riêng thì không thừa hưởng giá sản phẩm
        vprice = v.get("price") if own else p.get("price")
        vdisp = v.get("price_display") if own else p.get("price_display")
        p["_variants"].append({
            "id": p["pid"] + j + 1,
            "title": v.get("title") or "Mặc định",
            "price": vprice,
            "price_display": vdisp or "",
            "price_text": fmt_price(vprice, vdisp),
        })
    p["price_text"] = fmt_price(p.get("price"), p.get("price_display"))
    if p["category"] not in C:
        sys.exit(f"Sản phẩm {p['slug']}: danh mục '{p['category']}' không có trong categories")


# ---------------------------------------------------------------- ảnh
def _placeholder(slug, label, size=(1200, 1200), sub=""):
    """Ảnh giữ chỗ thống nhất (khối xám nhạt + biểu tượng theo danh mục) – chỉ dùng khi chưa có ảnh thật."""
    from PIL import Image, ImageDraw, ImageFont
    out = GEAR / "placeholders" / f"{slug}.png"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    W, H = size
    S = 2
    im = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    m = int(W * S * 0.06)
    # nền: gradient dọc rất nhẹ trong khối bo góc
    grad = Image.new("RGBA", (W * S, H * S))
    gd = ImageDraw.Draw(grad)
    for y in range(H * S):
        t = y / (H * S)
        c = int(246 - 14 * t)
        gd.line([(0, y), (W * S, y)], fill=(c, c, c, 255))
    mask = Image.new("L", (W * S, H * S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([m, m, W * S - m, H * S - m], radius=int(W * S * 0.05), fill=255)
    im.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(im)
    ink = (150, 150, 150, 255)
    lw = int(W * S * 0.008)
    cx, cy = W * S // 2, int(H * S * 0.42)
    cat = P[slug]["category"]
    u = W * S * 0.11
    if cat == "mouse":
        d.rounded_rectangle([cx - u * 0.9, cy - u * 1.5, cx + u * 0.9, cy + u * 1.5], radius=int(u * 0.9), outline=ink, width=lw)
        d.line([(cx, cy - u * 1.5), (cx, cy - u * 0.4)], fill=ink, width=lw)
        d.line([(cx - u * 0.9, cy - u * 0.4), (cx + u * 0.9, cy - u * 0.4)], fill=ink, width=lw)
    elif cat == "keyboard":
        d.rounded_rectangle([cx - u * 2.1, cy - u * 0.95, cx + u * 2.1, cy + u * 0.95], radius=int(u * 0.25), outline=ink, width=lw)
        for r in range(3):
            for c in range(7 if r < 2 else 1):
                kw = u * 0.42
                if r == 2:
                    x0, x1 = cx - u * 1.2, cx + u * 1.2
                else:
                    x0 = cx - u * 1.7 + c * u * 0.5
                    x1 = x0 + kw
                y0 = cy - u * 0.65 + r * u * 0.5
                d.rounded_rectangle([x0, y0, x1, y0 + u * 0.36], radius=int(u * 0.08), outline=ink, width=max(1, lw // 2))
    elif cat == "mousepad":
        d.rounded_rectangle([cx - u * 2.2, cy - u * 1.2, cx + u * 2.2, cy + u * 1.2], radius=int(u * 0.3), outline=ink, width=lw)
        d.ellipse([cx - u * 0.35, cy - u * 0.5, cx + u * 0.35, cy + u * 0.5], outline=ink, width=max(1, lw // 2))
    else:
        d.rounded_rectangle([cx - u * 1.6, cy - u * 1.1, cx + u * 1.6, cy + u * 1.1], radius=int(u * 0.2), outline=ink, width=lw)

    def font(sz, bold=True):
        for f in ("/usr/share/fonts/opentype/inter/Inter-SemiBold.otf" if bold else "/usr/share/fonts/opentype/inter/Inter-Regular.otf",
                  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
            if os.path.exists(f):
                return ImageFont.truetype(f, sz)
        return ImageFont.load_default()

    f1 = font(int(W * S * 0.062))
    tw = d.textlength(label, font=f1)
    while tw > W * S - 4 * m and f1.size > 20:
        f1 = font(f1.size - 4)
        tw = d.textlength(label, font=f1)
    ty = int(H * S * 0.66)
    d.text(((W * S - tw) / 2, ty), label, font=f1, fill=(70, 70, 70, 255))
    f2 = font(int(W * S * 0.028), bold=False)
    s2 = sub or "Ảnh sản phẩm sắp được cập nhật"
    tw2 = d.textlength(s2, font=f2)
    d.text(((W * S - tw2) / 2, ty + f1.size * 1.5), s2, font=f2, fill=(140, 140, 140, 255))
    im = im.resize((W, H), Image.LANCZOS)
    im.save(out, optimize=True)
    return out


def product_images(slug):
    """Ưu tiên ảnh đã tách nền (assets/gear/cutouts/<slug>), sau đó ảnh gốc, cuối cùng mới là ảnh giữ chỗ."""
    for sub in ("cutouts", "products"):
        d = GEAR / sub / slug
        files = sorted(f for f in d.glob("*") if f.suffix.lower() in IMG_EXT) if d.exists() else []
        if files:
            return files, True
    warn(f"Chưa có ảnh: assets/gear/products/{slug}/ (đang dùng ảnh giữ chỗ)")
    return [_placeholder(slug, P[slug]["name"])], False


IMAGES = {}
REAL = {}
for p in PRODUCTS:
    IMAGES[p["slug"]], REAL[p["slug"]] = product_images(p["slug"])


def img_size(path):
    from PIL import Image
    try:
        with Image.open(path) as im:
            return im.size
    except Exception:
        return (1200, 1200)


def setup_image(i, s):
    """Ảnh 9:16 cho từng look của Runway. Ưu tiên ảnh người dùng; nếu không có thì
    ghép tự động 3 ảnh sản phẩm xếp dọc (nền trong suốt để giữ hiệu ứng bóng đổ)."""
    if s.get("image"):
        f = ROOT / s["image"]
        if f.exists():
            return f
        warn(f"Setup '{s['name']}': không thấy file {s['image']}")
    from PIL import Image
    out = GEAR / "setups" / f"auto-{i + 1:02d}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    W, H = 900, 1600
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    n = len(s["products"])
    slot = H // max(n, 1)
    for k, slug in enumerate(s["products"]):
        with Image.open(IMAGES[slug][0]) as im:
            im = im.convert("RGBA")
            im.thumbnail((int(W * 0.92), int(slot * 0.92)))
            x = (W - im.width) // 2
            y = k * slot + (slot - im.height) // 2
            canvas.alpha_composite(im, (x, y))
    canvas.save(out, optimize=True)
    return out


# ---------------------------------------------------------------- đường dẫn
def rel(page, target):
    """Đường dẫn tương đối từ file trang `page` tới `target` (đều tính từ ROOT)."""
    t = Path(target)
    if t.is_absolute():
        t = t.relative_to(ROOT)
    from urllib.parse import quote
    return quote(os.path.relpath(t, Path(page).parent).replace(os.sep, "/"), safe="/._-~")


def purl(page, slug):
    return rel(page, f"products/{slug}/index.html")


def curl(page, cat="all"):
    return rel(page, f"collections/{cat}/index.html")


def iurl(page, slug, n=0):
    imgs = IMAGES[slug]
    return rel(page, imgs[n % len(imgs)])


# ---------------------------------------------------------------- tiện ích DOM
def load(src):
    return BeautifulSoup((SRC / src).read_text(encoding="utf-8"), "html.parser")


def save(soup, out):
    f = ROOT / out
    f.parent.mkdir(parents=True, exist_ok=True)
    html = "<!DOCTYPE html>" + str(soup).replace("<!DOCTYPE html>", "", 1)
    # thống nhất màu chữ: các xám gần-đen rải rác của bản gốc -> đen của theme; xám phụ -> một mức duy nhất
    html = re.sub(r"(?<![-\w])color:\s*#(?:151413|2b2b28|333333|141414|1a1a1a)\b", "color:#000000", html, flags=re.I)
    html = re.sub(r"(?<![-\w])color:\s*#(?:66625c|555555|5a5a5a)\b", "color:#555555", html, flags=re.I)
    html = re.sub(r"(?<![-\w])color:\s*rgba?\(\s*(?:21[ ,]+20[ ,]+19|20[ ,]+20[ ,]+20|43[ ,]+43[ ,]+40|51[ ,]+51[ ,]+51)\s*\)", "color:#000000", html, flags=re.I)
    html = re.sub(r"(?<![-\w])color:\s*rgba?\(\s*102[ ,]+98[ ,]+92\s*\)", "color:#555555", html, flags=re.I)
    html = re.sub(r"#(?:2b2b28|0b0b0b|141414|151413)\b", "#000000", html, flags=re.I)  # mọi biến màu chữ/nút gần-đen của các section -> đen theme
    html = re.sub(r"(--rw-c-text|--rk-[a-z-]*text|--sr-[a-z-]*text|--so-[a-z-]*text):\s*#151413", r"\1: #000000", html)
    html = re.sub(r"(--[a-z-]*-c-muted):\s*#66625c", r"\1: #555555", html)
    f.write_text(html, encoding="utf-8")


def set_text(el, text):
    if el is None:
        return
    el.clear()
    el.append(NavigableString(text))


def set_img(img, url, alt=None, size=None):
    if img is None:
        return
    img["src"] = url
    for a in ("srcset", "data-srcset", "data_max_resolution"):
        if img.has_attr(a):
            if a == "data_max_resolution":
                img[a] = url
            else:
                del img[a]
    if img.has_attr("data-hi"):
        img["data-hi"] = url
    if alt is not None:
        img["alt"] = alt
    if size:
        img["width"], img["height"] = str(size[0]), str(size[1])


def section(soup, key):
    return soup.find(id=re.compile(r"shopify-section-.*__" + re.escape(key) + r"$"))


def section_like(soup, prefix):
    return soup.find(id=re.compile(r"shopify-section-.*__" + re.escape(prefix) + r"_[A-Za-z0-9]+$"))


def resize_children(parent, items, selector_fn):
    """Giữ đúng len(items) phần tử con (clone phần tử đầu làm khuôn)."""
    kids = selector_fn(parent)
    if not kids:
        return []
    tpl = kids[0]
    for k in kids[len(items):]:
        k.decompose()
    kids = selector_fn(parent)
    while len(kids) < len(items):
        clone = copy.copy(tpl)
        kids[-1].insert_after(clone)
        kids = selector_fn(parent)
    return kids


# ---------------------------------------------------------------- dịch chữ giao diện
TR = {
    "Add to cart": "Thêm vào giỏ", "Add to bag": "Thêm vào giỏ", "Added to cart": "Đã thêm vào giỏ",
    "Added to bag": "Đã thêm vào giỏ", "added to bag": "đã thêm vào giỏ", "View cart": "Xem giỏ hàng",
    "View bag": "Xem giỏ hàng", "Sold out": "Hết hàng", "Unavailable": "Không khả dụng",
    "Could not add to cart. Please try again.": "Không thể thêm vào giỏ. Vui lòng thử lại.",
    "Could not add to bag. Please try again.": "Không thể thêm vào giỏ. Vui lòng thử lại.",
    "Select a size": "Chọn phiên bản", "View product page": "Xem trang sản phẩm", "View details": "Xem chi tiết",
    "View full details": "Xem đầy đủ", "View in the shop": "Xem chi tiết", "Close": "Đóng", "Front": "Mặt trước",
    "Back": "Mặt sau", "Drag the wheel": "Kéo vòng xoay", "Shop the Collection": "Xem tất cả sản phẩm",
    "Hover a piece · click to look closer": "Rê chuột lên sản phẩm · bấm để xem gần",
    "Tap a piece to turn it · tap again to look closer": "Chạm để xoay · chạm lần nữa để xem gần",
    "Crafted in heavyweight fleece. Cut oversized. Made to last.": "Gear chọn lọc cho game thủ. Chạm vào sản phẩm để xem chi tiết.",
    "In this look": "Trong setup này", "Previous look": "Setup trước", "Next look": "Setup sau",
    "Drag": "Kéo", "View": "Xem", "Search": "Tìm kiếm", "Cart": "Giỏ hàng", "Your cart is empty": "Giỏ hàng trống",
    "Continue shopping": "Tiếp tục mua sắm", "Skip to content": "Bỏ qua đến nội dung", "Home": "Trang chủ",
    "Skip to product information": "Bỏ qua đến thông tin sản phẩm", "Skip to results list": "Bỏ qua đến danh sách",
    "Choose": "Thêm vào giỏ", "Quantity": "Số lượng", "Buy it now": "Mua ngay", "Clear": "Xoá", "More": "Thêm",
    "Previous slide": "Ảnh trước", "Next slide": "Ảnh sau", "Filter": "Lọc", "Products": "Sản phẩm",
    "You may also like": "Có thể bạn cũng thích", "Related products": "Sản phẩm liên quan",
    "Pause": "Tạm dừng", "Play": "Phát", "Add full look to bag": "Thêm cả bộ vào giỏ",
    "Full look in your bag": "Cả bộ đã ở trong giỏ", "Complete the look": "Trọn bộ setup",
    "Search for:": "Tìm kiếm:", "Search for": "Tìm kiếm", "Log in": "Đăng nhập", "Sign In": "Đăng nhập",
}
TR_ATTRS = ("aria-label", "placeholder", "title", "data-added-label", "data-add", "data-btn-label")


def translate(soup):
    for s in soup.find_all(string=True):
        if isinstance(s, Comment) or s.parent.name in ("script", "style", "template"):
            continue
        t = " ".join(s.split())
        if t in TR:
            s.replace_with(s.replace(s.strip(), TR[t]))
        elif re.fullmatch(r"\$\d[\d,]*(\.\d\d)?", t):
            s.replace_with(s.replace(t, CONTACT))
    for el in soup.find_all(True):
        for a, v in list(el.attrs.items()):
            if not isinstance(v, str):
                continue
            if a in TR_ATTRS or a.startswith("data-t-") or a.startswith("data-msg"):
                if v in TR:
                    el[a] = TR[v]
            if re.fullmatch(r"\$\d[\d,]*(\.\d\d)?", v):
                el[a] = CONTACT


# ---------------------------------------------------------------- phần dùng chung mọi trang
NAV = [
    ("Trang chủ", "index.html"),
    ("Sản phẩm", "collections/all/index.html"),
    ("Chuột", "collections/mouse/index.html"),
    ("Bàn phím", "collections/keyboard/index.html"),
    ("Lót chuột", "collections/mousepad/index.html"),
    ("Setup", "pages/runway/index.html"),
    ("Liên hệ", "pages/contact/index.html"),
]
DROP_SCRIPT_PATTERNS = ("monorail", "trekkie", "web-pixels", "shopify-perf-kit", "exit_interstitial",
                        "shop_events_listener", "portable-wallets", "shopify-chat", "storefront/web-components/account",
                        "wpm/", "consent-tracking", "privacy-banner", "shop.app", "applepay")


def footer(soup, page):
    """Chân trang kiểu Keychron: chữ TRUNGEAR khổng lồ (cam) + bàn phím anime lơ lửng phía trước. Chỉ dùng link/thông tin đã có thật."""
    ft = soup.find("footer")
    if not ft or ft.find(class_="gear-footer"):
        return
    o = STORE.get("order", {})
    ct = STORE.get("contact", {})
    soc = STORE.get("social", {})
    A = lambda href, txt, ext=False: f'<li><a href="{href}"' + (' target="_blank" rel="noopener"' if ext else "") + f'>{escape(txt)}</a></li>'
    c1 = [A(rel(page, "index.html"), "Trang chủ"), A(curl(page), "Sản phẩm"), A(rel(page, "pages/reviews/index.html"), "Đánh giá"), A(rel(page, "pages/contact/index.html"), "Liên hệ")]
    c2 = [A(rel(page, "pages/warranty/index.html"), "Bảo hành"), A(rel(page, "pages/contact/index.html"), "Hỗ trợ & liên hệ")]
    if ct.get("email"):
        c2.append(A("mailto:" + ct["email"], ct["email"]))
    if ct.get("phone"):
        c2.append(A("tel:" + re.sub(r"\D", "", ct["phone"]), "Hotline " + ct["phone"]))
    if o.get("messenger"):
        c2.append(A(o["messenger"], "Messenger", True))
    socials = "".join(A(soc[k], n, True) for k, n in (("instagram", "Instagram"), ("facebook", "Facebook"), ("tiktok", "TikTok"), ("youtube", "YouTube")) if soc.get(k))
    spark = "".join(f'<i class="gk-spark" style="--x:{x}%;--y:{y}%" aria-hidden="true">✳</i>' for x, y in ((20, 14), (40, 14), (60, 14), (80, 14), (20, 58), (60, 58), (80, 58), (40, 92), (80, 92)))
    html = (
        '<div class="gear-footer"><div class="gk-grid" aria-hidden="true"></div>' + spark +
        '<div class="gear-footer__inner">'
        '<div class="gk-hero" data-gk-hero><p class="gk-word" aria-label="TRUNGEAR">TRUNGEAR</p>'
        '<div class="gk-float"><div class="gk-tilt" data-gk-kb>'
        f'<img src="{rel(page, "assets/gear/products/trungear-keyboard.png")}" alt="Bàn phím custom TRUNGEAR" width="712" height="287" loading="lazy" decoding="async">'
        '</div><span class="gk-shadow" aria-hidden="true"></span></div></div>'
        '<div class="gk-links">'
        f'<nav class="gear-footer__col" aria-label="TRUNGEAR"><h2>TRUNGEAR</h2><ul>{"".join(c1)}</ul></nav>'
        f'<nav class="gear-footer__col" aria-label="Hỗ trợ"><h2>Hỗ trợ</h2><ul>{"".join(c2)}</ul></nav>'
        + (f'<nav class="gear-footer__col gk-social" aria-label="Mạng xã hội"><ul>{socials}</ul></nav>' if socials else '') +
        '</div></div>'
        f'<div class="gear-footer__bottom"><span>© 2026 TRUNGEAR</span>'
        '<a href="#" data-gear-top>Lên đầu trang ↑</a></div></div>')
    ft.append(BeautifulSoup(html, "html.parser"))


def common(soup, page, title, desc=""):
    html = soup.find("html")
    html["lang"] = "vi"
    head = soup.find("head")

    # title + meta
    t = soup.find("title")
    set_text(t, f"{title} – {STORE['name']}" if title != STORE["name"] else STORE["name"])
    for m in head.find_all("meta"):
        n = (m.get("property") or m.get("name") or "")
        if n.startswith(("og:", "twitter:")) or n in ("shopify-digital-wallet", "shopify-checkout-api-token"):
            m.decompose()
        elif n == "description":
            m["content"] = desc or f"{STORE['name']} – {STORE['tagline']}"
    for l in soup.find_all("link", href=re.compile(r"^(https?:)?//|shopifycloud/shop-js|shop\.app")):
        l.decompose()
    for sc in soup.find_all("script", src=re.compile(r"checkouts/internal|shopifycloud/shop-js|shop\.app|^(https?:)?//")):
        sc.decompose()
    for l in head.find_all("link", rel=True):
        rels = l.get("rel")
        if "canonical" in rels or "alternate" in rels or ("preconnect" in rels and "shopify" in l.get("href", "")):
            l.decompose()

    # bỏ script theo dõi / thanh toán Shopify (không chạy được trên trang tĩnh)
    for sc in soup.find_all("script"):
        src = sc.get("src", "") + " " + (sc.get("data-source-attribution") or "") + " " + (sc.get("id") or "")
        body = sc.string or ""
        if any(k in src for k in DROP_SCRIPT_PATTERNS) or "trekkie" in body[:4000] or "monorail" in body[:600] \
                or "webPixelsManager" in body[:3000] or "ShopifyAnalytics" in body[:3000] \
                or "handle_abandonment_event" in body or "initShopCartSync" in body or "featureAssets['shop-js']" in body:
            sc.decompose()
    for sc in soup.find_all("script", attrs={"data-shopify-remote-tracking": True}):
        sc.decompose()
    for tag in ("shopify-chat", "shopify-accelerated-checkout", "shopify-accelerated-checkout-cart", "shopify-account"):
        for el in soup.find_all(tag):
            el.decompose()

    # nạp gear.css / gear.js sớm nhất (gear.js chặn API giỏ hàng trước khi theme chạy)
    gear_data = {
        "store": {k: STORE[k] for k in ("name", "contact_label", "order")},
        "root": rel(page, "index.html").rsplit("index.html", 1)[0] or "./",
        "products": {p["slug"]: {
            "name": p["name"], "brand": p.get("brand", ""), "cat": p["category"], "price": p.get("price"), "pd": p.get("price_display") or "",
            "url": "products/" + p["slug"] + "/index.html",
            "img": rel("index.html", IMAGES[p["slug"]][0]),
            "variants": [{"id": v["id"], "title": v["title"], "price": v["price"], "pd": v["price_display"]} for v in p["_variants"]],
        } for p in PRODUCTS},
        "categories": [{"slug": c["slug"], "name": c["name"], "title": c["title_vi"]} for c in CATS],
        "reviews": {"url": STORE.get("reviews", {}).get("supabase_url", ""), "key": STORE.get("reviews", {}).get("anon_key", "")},
    }
    head.insert(0, BeautifulSoup(
        f'<link rel="stylesheet" href="{rel(page, "assets/gear/gear.css")}?v=20261208m">'
        f'<script>window.GEAR={json.dumps(gear_data, ensure_ascii=False)};</script>'
        f'<script src="{rel(page, "assets/gear/gear.js")}?v=20261208m"></script>'
        f'<link rel="stylesheet" href="{rel(page, "assets/gear/fx.css")}?v=20261208m">'
        '<script>try{if(sessionStorage.getItem("fxLeave")&&Date.now()-+sessionStorage.getItem("fxLeave")<4000)document.documentElement.classList.add("fx-arrive")}catch(e){}</script>'
        f'<script defer src="{rel(page, "assets/gear/reviews.js")}?v=20261208m"></script>'
        f'<script defer src="{rel(page, "assets/gear/announce.js")}?v=20261208m"></script>'
        f'<script defer src="{rel(page, "assets/gear/fx.js")}?v=20261208m"></script>', "html.parser"))
    head.insert(0, BeautifulSoup('<meta charset="utf-8">', "html.parser"))
    for extra in head.find_all("meta", charset=True)[1:]:
        extra.decompose()

    # top info bar
    bar = soup.select_one(".top-info-bar__links")
    if bar:
        items = resize_children(bar, STORE["top_links"], lambda e: e.find_all("li", recursive=False))
        for li, txt in zip(items, STORE["top_links"]):
            el = li.find(class_="top-info-bar__link")
            set_text(el, txt)
            if el.name != "a":  # bản gốc dùng <span> nên bấm không có tác dụng -> đổi thành liên kết thật
                el.name = "a"
            el["href"] = rel(page, "pages/warranty/index.html" if txt == "Bảo hành" else "pages/contact/index.html")

    # logo
    for a in soup.select("a.header-logo"):
        a["href"] = rel(page, "index.html")
        st = a.get("style", "")
        st = re.sub(r"--header-logo-image-width:\s*[\d.]+px", "--header-logo-image-width: 190px", st)
        st = re.sub(r"--header-logo-image-width-mobile:\s*[\d.]+px", "--header-logo-image-width-mobile: 132px", st)
        a["style"] = st
        img = a.find("img")
        if img:
            set_img(img, rel(page, STORE["logo"]), alt=f"{STORE['name']} – Trang chủ", size=(190, 36))
            ist = img.get("style", "")
            ist = re.sub(r"--header-logo-image-width:\s*[\d.]+px", "--header-logo-image-width: 190px", ist)
            ist = re.sub(r"--header-logo-image-width-mobile:\s*[\d.]+px", "--header-logo-image-width-mobile: 132px", ist)
            ist = re.sub(r"--header-logo-image-height:\s*[\d.]+px", "--header-logo-image-height: 36px", ist)
            ist = re.sub(r"--header-logo-image-height-mobile:\s*[\d.]+px", "--header-logo-image-height-mobile: 25px", ist)
            img["style"] = ist

    # menu desktop + drawer
    here = Path(page).as_posix()
    for ul_sel in ("overflow-list.overflow-menu", "ul.menu-drawer__menu"):
        for ul in soup.select(ul_sel):
            lis = [li for li in ul.find_all("li", recursive=False) if not li.get("slot")]
            if not lis:
                continue
            tpl = None
            for li in lis:
                if li.find("a") and not li.find("a").get("aria-current"):
                    tpl = li
                    break
            tpl = tpl or lis[0]
            anchor = lis[-1]
            new = []
            for label, target in NAV:
                li = copy.copy(tpl)
                a = li.find("a")
                a["href"] = rel(page, target)
                if a.get("id"):
                    a["id"] = "HeaderDrawer-" + re.sub(r"[^a-z0-9]+", "-", target.split("/")[-2] if "/" in target else "home")
                pcat = P.get(here.split("/")[1], {}).get("category") if here.startswith("products/") else None
                active = (target == here) or (pcat and target == f"collections/{pcat}/index.html")
                if active:
                    a["aria-current"] = "page"
                    if "menu-list__link" in a.get("class", []):
                        a["class"] = a["class"] + ["menu-list__link--active"]
                else:
                    a.attrs.pop("aria-current", None)
                    if "menu-list__link--active" in a.get("class", []):
                        a["class"] = [c for c in a["class"] if c != "menu-list__link--active"]
                span = a.find("span", class_=re.compile("link-title|menu-item-text"))
                set_text(span, label)
                if li.get("style"):
                    li["style"] = re.sub(r"--menu-drawer-animation-index:\s*\d+", f"--menu-drawer-animation-index: {len(new) + 1}", li["style"])
                new.append(li)
            for li in new:
                anchor.insert_before(li)
            for li in lis:
                li.decompose()

    # gợi ý tìm kiếm mặc định của bản gốc (sản phẩm thời trang) + link thanh toán Shopify
    for li in soup.select("li.predictive-search-results__card--product"):
        li.decompose()
    for l in soup.find_all("link", rel=lambda r: r and ("ucp" in r or "buy" in r)):
        l.decompose()
    footer(soup, page)

    # tìm kiếm: form về trang Sản phẩm (gear.js lọc tại chỗ)
    for f in soup.select("form.predictive-search-form, form[action*='/search']"):
        f["action"] = curl(page)

    # giỏ hàng
    for wrap in soup.select("[data-cart-drawer-empty] p"):
        wrap.decompose()
    for a in soup.select(".cart-items__empty-button"):
        a["href"] = curl(page)

    # thương hiệu cũ
    for s in soup.find_all(string=re.compile(r"Nikey|Password: ?1|Nike")):
        if s.parent.name in ("script", "style"):
            continue
        s.replace_with(re.sub(r"Nikey \| Password: ?1|Nikey|Nike", STORE["name"], s))
    for el in soup.find_all(True):
        for a, v in list(el.attrs.items()):
            if isinstance(v, str) and ("Nikey" in v or "Password: 1" in v):
                el[a] = re.sub(r"Nikey \| Password: ?1|Nikey", STORE["name"], v)
    for a in soup.find_all("a", href=re.compile(r"myshopify\.com|customer_authentication")):
        a["href"] = rel(page, "index.html")

    translate(soup)


# ---------------------------------------------------------------- Runway (Try the Setup)
def runway(soup, page):
    sec = section_like(soup, "the_runway")
    if not sec:
        return
    S = CAT["setups"]
    looks = S["items"][:6]
    rw = sec.find("runway-section")
    rw["data-msg-choose"] = "Chọn phiên bản cho: [items]"
    rw["data-msg-error"] = "Không thể thêm vào giỏ. Vui lòng thử lại."
    rw["data-msg-soldout"] = "Hết hàng"
    set_text(sec.select_one(".rw__title"), S["title"])
    set_text(sec.select_one(".rw__sub"), S["subtitle"])
    stage = sec.select_one("[data-rw-stage]")
    if stage:
        stage["aria-label"] = f"{S['title']} — dùng phím mũi tên hoặc vuốt để đổi setup"

    imgs = []
    for i, s in enumerate(looks):
        f = setup_image(i, s)
        w, h = img_size(f)
        imgs.append((rel(page, f), w / h))

    def pins_for(s):
        if s.get("pins"):
            return s["pins"]
        n = len(s["products"])
        return [[50, round((k + 0.5) * 100 / n)] for k in range(n)]

    # nhân vật nền (actors) + nhân vật chính (heroes)
    for sel in ("[data-rw-model]", "[data-rw-hero]"):
        nodes = sec.select(sel)
        for node, s, (url, ar), i in zip(nodes, looks, imgs, range(99)):
            label = f"Setup {i + 1}: {s['name']}"
            for fig in node.select(".rw__figure"):
                fig["style"] = f"--rw-ar: {ar:.4f};"
            set_img(node.find("img"), url, alt=s["name"])
            hit = node.select_one(".rw__hit")
            if hit:
                hit["aria-label"] = label
            if sel == "[data-rw-hero]":
                node["data-name"] = s["name"]
                node["data-label"] = label
                node["data-probe"] = url
                z = node.select_one("[data-rw-zoom]")
                if z:
                    z["aria-label"] = f"Xem setup: {s['name']}"
                pins_box = node.select_one(".rw__pins")
                pins = resize_children(pins_box, s["products"], lambda e: e.select(".rw__pin"))
                for k, (pin, slug, pos) in enumerate(zip(pins, s["products"], pins_for(s))):
                    name = P[slug]["name"]
                    pin["data-rw-pin"] = str(k + 1)
                    pin["data-tip"] = name
                    pin["aria-label"] = f"{k + 1}: {name}"
                    pin["style"] = f"left: {pos[0]}%; top: {pos[1]}%; --pi: {k + 1};"
                    set_text(pin.select_one(".rw__pin-dot"), str(k + 1))

    for tick, s, i in zip(sec.select("[data-rw-tick]"), looks, range(99)):
        tick["aria-label"] = f"Setup {i + 1}: {s['name']}"
        nm = tick.select_one(".rw__tick-name")
        set_text(nm, f"  {s['name']}")

    # panel “Trong setup này”
    for panel, s in zip(sec.select("[data-rw-panel]"), looks):
        set_text(panel.select_one(".rw__mhead-title"), s["name"])
        set_text(panel.select_one(".rw__mhead .rw__label"), f"{len(s['products'])} sản phẩm")
        ul = panel.select_one(".rw__items")
        cards = resize_children(ul, s["products"], lambda e: e.find_all("li", class_="rw__item", recursive=False))
        for k, (li, slug) in enumerate(zip(cards, s["products"])):
            p = P[slug]
            li["data-rw-card"] = str(k + 1)
            li["style"] = f"--i: {k + 1};"
            li["data-title"] = p["name"]
            for a in li.select("a.rw__media, a.rw__name"):
                a["href"] = purl(page, slug)
            set_img(li.select_one(".rw__media img"), iurl(page, slug), alt="")
            set_text(li.select_one(".rw__num"), str(k + 1))
            set_text(li.select_one(".rw__type"), p.get("brand") or C[p["category"]]["name"])
            set_text(li.select_one("a.rw__name"), p["name"])
            pr = li.select_one(".rw__price")
            if pr:
                pr.clear()
                pr.append(BeautifulSoup(f"<span>{escape(p['price_text'])}</span>", "html.parser"))
            add = li.select_one("[data-rw-add]")
            if add:
                add["aria-label"] = f"Thêm vào giỏ: {p['name']}"
                add["data-added-label"] = f"Đã thêm vào giỏ: {p['name']}"
            picker = li.select_one("[data-rw-picker]")
            if len(p["_variants"]) == 1:
                li["data-variant-id"] = str(p["_variants"][0]["id"])
                if picker:
                    if add:
                        add.attrs.pop("aria-controls", None)
                        add.attrs.pop("aria-expanded", None)
                    picker.decompose()
            elif picker:
                set_img(picker.select_one(".rw__picker-thumb img"), iurl(page, slug), alt="")
                set_text(picker.select_one(".rw__picker-title"), p["name"])
                set_text(picker.select_one(".rw__picker-price"), p["price_text"])
                fs = picker.select("fieldset.rw__opt")
                for extra in fs[1:]:
                    extra.decompose()
                f = fs[0]
                set_text(f.select_one(".rw__opt-name"), "Phiên bản")
                box = f.select_one(".rw__opt-values")
                pills = resize_children(box, p["_variants"], lambda e: e.select("label.rw__pill"))
                for n, (lab, v) in enumerate(zip(pills, p["_variants"])):
                    inp = lab.find("input")
                    inp["value"] = v["title"]
                    if n == 0:
                        inp["checked"] = ""
                    else:
                        inp.attrs.pop("checked", None)
                    set_text(lab.select_one(".rw__pill-label"), v["title"])
                sr = picker.select_one("[data-rw-confirm] .rw__sr")
                set_text(sr, f" — {p['name']}")
                js = picker.select_one("script[data-rw-variants]")
                js.string = json.dumps([{"id": v["id"], "a": True, "o": [v["title"]]} for v in p["_variants"]], ensure_ascii=False)
        # trọn bộ
        b = panel.select_one(".rw__bundle")
        if b:
            set_text(b.select_one(".rw__bundle-title"), "Trọn bộ setup")
            set_text(b.select_one(".rw__bundle-note"), f"Thêm cả {len(s['products'])} món · liên hệ để nhận báo giá cả bộ")
            bp = b.select_one(".rw__bundle-price")
            if bp:
                bp.clear()
                bp.append(BeautifulSoup(f"<strong>{escape(CONTACT)}</strong>", "html.parser"))
            set_text(b.select_one(".rw__cta-add"), "Thêm cả bộ vào giỏ")
            set_text(b.select_one(".rw__cta-m"), "Thêm cả bộ vào giỏ")
            set_text(b.select_one(".rw__cta-done"), "Cả bộ đã ở trong giỏ")
        tpl = panel.select_one("template[data-rw-pieces-text]")
        if tpl:
            tpl.string = f"{len(s['products'])} sản phẩm"


# ---------------------------------------------------------------- Rack / Rail (giá treo)
def rail_like(sec, page, slugs, pre):
    """pre = 'rk' (rack_showcase) hoặc 'sr' (scene_rail)."""
    rack = sec.select_one(f"[data-{pre}-rack]")
    items = resize_children(rack, slugs, lambda e: e.find_all(attrs={f"data-{pre}-item": True}, recursive=False))
    for k, (it, slug) in enumerate(zip(items, slugs)):
        p = P[slug]
        it["aria-label"] = p["name"]
        it["data-block-id"] = f"gear_{k}_{slug.replace('-', '_')}"
        it["data-name"] = p["name"]
        it["data-sub"] = p.get("brand") or C[p["category"]]["name"]
        it["data-price"] = p["price_text"]
        it["data-btn-label"] = "Xem chi tiết"
        it["data-btn-url"] = purl(page, slug)
        views = it.select(f".{pre}-view")
        names = ["– góc 1", "– góc 2", "– góc 3"]
        for n, v in enumerate(views):
            img = v.find("img")
            if not img:
                continue
            f = IMAGES[slug][n % len(IMAGES[slug])]
            url = rel(page, f)
            had_src = img.has_attr("src")
            set_img(img, url, alt=f"{p['name']} {names[n % 3]}", size=img_size(f))
            if not had_src:
                del img["src"]
                img["data-hi"] = url
        for face in it.select(f".{pre}-tag-face"):
            set_text(face, p["price_text"].replace(" VND", "₫"))  # nhãn giá hẹp: viết gọn
        js = it.find("script", attrs={f"data-{pre}-json": True})
        if js:
            vs = p["_variants"]
            opts = [] if len(vs) == 1 else [{"name": "Phiên bản", "values": [v["title"] for v in vs]}]
            js.string = json.dumps({"options": opts, "variants": [
                {"id": v["id"], "av": True, "price": v["price_text"], "opts": [] if len(vs) == 1 else [v["title"]]}
                for v in vs]}, ensure_ascii=False)


def rack_showcase(soup, page):
    sec = section_like(soup, "rack_showcase")
    if not sec:
        return
    cap = sec.select_one(".rk-railcap")
    if cap:
        sp = cap.find_all("span")
        set_text(sp[0], SEC["home_hero_caption"][0])
        set_text(cap.select_one(".rk-railcap-dim"), SEC["home_hero_caption"][1])
    rail_like(sec, page, SEC["home_hero_products"], "rk")
    for a in sec.select("a.rk-cta"):
        a["href"] = curl(page)
    opening_upgrade(sec, page)


OPEN_BG = '<div class="gear-open__bg" aria-hidden="true"><span class="gear-open__floor"></span></div>'
OPEN_HERO = (
    '<div class="gear-open__hero"><p class="gear-open__eyebrow">Gear Runway</p>'
    '<h2 class="gear-open__title"><span>Your game.</span><span>Your gear.</span><span>Your <em>Runway.</em></span></h2>'
    '<p class="gear-open__sub">Nâng tầm trải nghiệm gaming với những thiết bị được lựa chọn dành riêng cho bạn.</p>'
    '<!--CTAS--><p class="gear-open__tag" aria-hidden="true">Play smarter.<br/>Setup better.</p></div>'
)


def opening_upgrade(sec, page):
    """Nâng cấp OPENING: nền, headline, CTA, thông tin ngắn quanh dàn bàn phím (không đụng tới rack)."""
    if sec.select_one(".gear-open__hero"):
        return
    sec["class"] = sec.get("class", []) + ["gear-open"]
    wrap = sec.select_one(".rk-wrap")
    ctas = (
        '<div class="gear-open__ctas">'
        '<a class="gear-open__btn gear-open__btn--primary" href="%s"><span>Khám phá sản phẩm</span><i aria-hidden="true">→</i></a>'
        '<a class="gear-open__btn gear-open__btn--ghost" href="%s"><span>Khám phá setup</span></a></div>'
    ) % (curl(page), rel(page, "pages/runway/index.html"))
    wrap.insert_before(BeautifulSoup(OPEN_BG, "html.parser"))
    wrap.insert(0, BeautifulSoup(OPEN_HERO.replace("<!--CTAS-->", ctas), "html.parser"))
    facts = '<div class="gear-open__actions"><ul class="gear-open__facts"><li>Tư vấn trực tiếp</li><li>Xem hàng tại cửa hàng</li><li>Bảo hành rõ ràng</li></ul></div>'
    wrap.select_one(".rk-focus").insert_before(BeautifulSoup(facts, "html.parser"))


def scene_rail(soup, page):
    sec = section_like(soup, "scene_rail")
    if not sec:
        return
    cap = sec.select_one(".sr-railcap")
    if cap:
        set_text(cap.find("span"), SEC["rail_caption"][0])
        set_text(cap.select_one(".sr-railcap-dim"), SEC["rail_caption"][1])
    set_text(sec.select_one(".sr-title-in"), SEC["rail_title"])
    rail_like(sec, page, SEC["rail_products"], "sr")
    for a in sec.select("a[class*='sr-cta']"):
        a["href"] = curl(page)


# ---------------------------------------------------------------- Orbit (vòng xoay)
def orbit(soup, page):
    sec = section_like(soup, "shoe_orbit")
    if not sec:
        return
    so = sec.select_one("[data-so]")
    so["data-size-names"] = "Phiên bản"
    so["data-t-select"] = "Chọn phiên bản"
    stage = sec.select_one("[data-so-stage]")
    slugs = SEC["orbit_products"]
    shoes = resize_children(stage, slugs, lambda e: e.find_all(attrs={"data-so-shoe": True}, recursive=False))
    for k, (b, slug) in enumerate(zip(shoes, slugs)):
        p = P[slug]
        b["data-block-id"] = f"gear_{k}_{slug.replace('-', '_')}"
        b["data-name"] = p["name"]
        b["data-sub"] = p.get("brand") or ""
        b["data-tag"] = ""
        b["data-price"] = p["price_text"]
        b["data-cmp"] = ""
        b["data-url"] = purl(page, slug)
        b["aria-label"] = p["name"]
        f = IMAGES[slug][0]
        img = b.find("img")
        set_img(img, rel(page, f), alt=p["name"], size=img_size(f))
        js = b.find("script", attrs={"data-so-json": True})
        vs = p["_variants"]
        multi = len(vs) > 1
        js.string = json.dumps({
            "url": purl(page, slug), "desc": p.get("description") or "",
            "images": [rel(page, x) for x in IMAGES[slug]],
            "options": ["Phiên bản"] if multi else [],
            "ov": [[v["title"] for v in vs]] if multi else [],
            "variants": [{"id": v["id"], "av": True, "price": v["price_text"], "cmp": "", "img": "",
                          "opts": [v["title"]] if multi else []} for v in vs],
        }, ensure_ascii=False).replace("/", "\\/")
    # chữ cố định trong section (nếu có)
    for el in sec.select("[data-so-mcount]"):
        el.string = el.string or ""


# ---------------------------------------------------------------- thẻ sản phẩm (collection / gợi ý)
CARD_TPL = None


def product_card(page, slug, idx, section_id):
    global CARD_TPL
    if CARD_TPL is None:
        CARD_TPL = load("collections/all/index.html").find("product-card").parent
    li = copy.copy(CARD_TPL)
    p = P[slug]
    pid = str(p["pid"])
    li["class"] = ["product-grid__item", f"product-grid__item--{idx}"]
    li["data-product-id"] = pid
    li["id"] = f"{section_id}-{pid}"
    card = li.find("product-card")
    card["data-product-id"] = pid
    card["id"] = f"product-card-{slug}"
    card["view-event-payload"] = json.dumps({"product": {"id": int(pid), "title": p["name"], "handle": slug, "selectedVariant": None},
                                             "context": "collection", "selectedOptions": []}, ensure_ascii=False)
    for a in li.find_all("a"):
        if a.has_attr("href"):
            a["href"] = purl(page, slug)
        if a.has_attr("aria-label"):
            a["aria-label"] = p["name"]
    for el in li.find_all(attrs={"data-product-id": True}):
        el["data-product-id"] = pid
    imgs = IMAGES[slug]
    ss = li.find("slideshow-component")
    slides = resize_children(li.find("slideshow-slides"), imgs, lambda e: e.find_all("slideshow-slide", recursive=False))
    w, h = 1, 1
    for n, (sl, f) in enumerate(zip(slides, imgs)):
        sl["slide-id"] = f"{pid}{n}"
        sl["aria-hidden"] = "false" if n == 0 else "true"
        sl["style"] = re.sub(r"--slideshow-timeline: --slide-\d+", f"--slideshow-timeline: --slide-{n}", sl["style"])
        pm = sl.find(class_="product-media")
        pm["data-media-id"] = f"{pid}{n}"
        pm["style"] = f"--ratio: 1"
        img = sl.find("img")
        set_img(img, rel(page, f), alt=p["name"], size=img_size(f))
        img["loading"] = "eager" if n == 0 else "lazy"
    if ss is not None:
        ss["data-generic-media-size"] = str(len(imgs))
        ss["style"] = re.sub(r"--slideshow-timeline:[^;]*;", "--slideshow-timeline: " + ", ".join(f"--slide-{n}" for n in range(len(imgs))) + ";", ss["style"])
        if len(imgs) == 1:
            arrows = li.find("slideshow-arrows")
            if arrows:
                arrows.decompose()
    gal = li.select_one(".card-gallery")
    if gal:
        gal["style"] = re.sub(r"--gallery-aspect-ratio:\s*[\d.]+", f"--gallery-aspect-ratio: 1", gal["style"])
    qa = li.find("quick-add-component")
    if qa:
        qa["data-product-title"] = p["name"]
        qa["data-product-options-count"] = str(0 if len(p["_variants"]) == 1 else 1)
        qa["data-gear-slug"] = slug
        qa["data-gear-variant"] = str(p["_variants"][0]["id"])
        btn = qa.find("button")
        if btn:
            for s in btn.find_all(string=True, recursive=False):
                if s.strip():
                    s.replace_with("Thêm vào giỏ" if len(p["_variants"]) == 1 else "Chọn phiên bản")
    set_text(li.select_one(".product-grid-view-zoom-out--details"), p["name"])
    set_text(li.select_one("p[role=heading]"), p["name"])
    set_text(li.select_one("product-price bdi"), p["price_text"])
    return li


# ---------------------------------------------------------------- trang sản phẩm
def product_page(slug):
    page = f"products/{slug}/index.html"
    soup = load("products/tatum-5-orbit/index.html")
    p = P[slug]
    cat = C[p["category"]]
    imgs = IMAGES[slug]
    pid = str(p["pid"])
    # script phân tích/đề xuất của Shopify còn sót tên sản phẩm cũ -> bỏ
    for sc in soup.find_all("script"):
        if sc.get("type") == "importmap":
            continue
        if not sc.get("src") and re.search(r"tatum-5-orbit", sc.get_text() or ""):
            sc.decompose()
    for el in soup.find_all(attrs={"view-event-payload": re.compile("tatum-5-orbit")}):
        el["view-event-payload"] = json.dumps({"product": {"id": int(pid), "title": p["name"], "handle": slug, "selectedVariant": None},
                                               "context": None, "selectedOptions": []}, ensure_ascii=False)
    v0 = p["_variants"][0]
    common(soup, page, p["name"], f"{p['name']} – {cat['title_vi']} tại {STORE['name']}. Giá: {p['price_text']}.")

    # ld+json: chỉ thông tin có thật, không có giá
    for sc in soup.find_all("script", type="application/ld+json"):
        if '"Product"' in (sc.string or "") or "#product" in (sc.string or ""):
            data = {"@context": "https://schema.org/", "@type": "Product", "name": p["name"],
                    "image": [rel("index.html", f) for f in imgs], "category": cat["name"]}
            if p.get("brand"):
                data["brand"] = {"@type": "Brand", "name": p["brand"]}
            if p.get("description"):
                data["description"] = p["description"]
            sc.string = json.dumps(data, ensure_ascii=False)
        else:
            sc.decompose()

    main = section(soup, "main")
    for el in main.find_all(attrs={"data-product-id": True}):
        el["data-product-id"] = pid

    # sticky add to cart
    st = main.find("sticky-add-to-cart")
    if st:
        st["data-current-variant-id"] = str(v0["id"])
        set_img(st.select_one(".sticky-add-to-cart__image-img"), iurl(page, slug), alt=p["name"])
        set_text(st.select_one(".sticky-add-to-cart__title"), p["name"])
        set_text(st.select_one(".sticky-add-to-cart__variant"), "" if p.get("_default_only") else v0["title"])
        set_text(st.select_one(".sticky-add-to-cart__price bdi"), v0["price_text"])

    # gallery: slideshow (mobile), lưới (desktop), hộp zoom
    mg = main.find("media-gallery")
    w, h = img_size(imgs[0])

    def fill(container, finder):
        nodes = resize_children(container, imgs, finder)
        for n, (node, f) in enumerate(zip(nodes, imgs)):
            for pm in node.find_all(class_="product-media"):
                pm["data-media-id"] = f"{pid}{n}"
            for img in node.find_all("img"):
                set_img(img, rel(page, f), alt=f"{p['name']} – ảnh {n + 1}", size=img_size(f))
            if node.get("id"):
                node["id"] = re.sub(r"\d+$", f"{pid}{n}", node["id"])
            if node.name == "slideshow-slide":
                node["aria-hidden"] = "false" if n == 0 else "true"
                if node.has_attr("slide-id"):
                    node["slide-id"] = f"{pid}{n}"
                if node.get("style"):
                    node["style"] = re.sub(r"--slideshow-timeline: --slide-\d+", f"--slideshow-timeline: --slide-{n}", node["style"])
        return nodes

    if mg:
        fill(mg.find("slideshow-slides"), lambda e: e.find_all("slideshow-slide", recursive=False))
        dots = mg.select_one(".slideshow-controls__dots")
        if dots:
            lis = resize_children(dots, imgs, lambda e: e.find_all("li", recursive=False))
            for n, li in enumerate(lis):
                b = li.find("button")
                for s in b.find_all(string=True):
                    if s.strip().isdigit():
                        s.replace_with(str(n + 1))
                if b.get("aria-label"):
                    b["aria-label"] = f"Ảnh {n + 1}"
            if len(imgs) == 1:
                dots.parent.decompose()
        fill(mg.select_one(".media-gallery__grid"), lambda e: e.find_all("li", recursive=False))
        z = mg.find("zoom-dialog")
        if z:
            fill(z.select_one(".dialog-thumbnails-list"), lambda e: e.find_all("button", recursive=False))
            fill(z.select_one(".dialog-zoomed-gallery"), lambda e: e.find_all("li", recursive=False))
        ss = mg.find("slideshow-component")
        if ss and ss.get("style"):
            ss["style"] = re.sub(r"--slideshow-timeline:[^;]*;", "--slideshow-timeline: " + ", ".join(f"--slide-{n}" for n in range(len(imgs))) + ";", ss["style"])

    # tiêu đề, giá
    vt = main.select_one(".view-product-title a")
    if vt:
        set_text(vt, p["name"])
        vt["href"] = "./index.html"
    set_text(main.find("h1"), p["name"])
    for pp in main.find_all("product-price"):
        box = pp.find(attrs={"ref": "priceContainer"}) or pp.find("div")
        if box:
            box.clear()
            box.append(BeautifulSoup(f'<span class="price"><bdi>{escape(v0["price_text"])}</bdi></span>', "html.parser"))
    # dòng hãng / danh mục ngay dưới tiêu đề
    h1 = main.find("h1")
    if h1:
        meta = " · ".join(x for x in (p.get("brand"), cat["title_vi"]) if x)
        h1.insert_after(BeautifulSoup(f'<p class="gear-meta"><a href="{curl(page, cat["slug"])}">{escape(meta)}</a></p>', "html.parser"))

    # Size Advisor (chỉ dành cho thời trang) -> gỡ
    for szr in main.select(".szr"):
        blk = szr.find_parent(class_="shopify-block")
        (blk or szr).decompose()

    # chọn phiên bản
    vp = main.find("variant-picker")
    if vp:
        if len(p["_variants"]) == 1:
            prev = vp.find_previous_sibling(class_="divider")
            vp.decompose()
            if prev:
                prev.decompose()
        else:
            vp["data-product-id"] = pid
            vp["data-product-handle"] = slug
            vp["data-product-url"] = f"/products/{slug}/"
            vp["data-product-title"] = p["name"]
            vp["data-gear"] = "1"
            fs = vp.find_all("fieldset")
            for extra in fs[1:]:
                extra.decompose()
            f = fs[0]
            set_text(f.find("legend"), "Phiên bản")
            labs = resize_children(f, p["_variants"], lambda e: e.find_all("label", class_="variant-option__button-label", recursive=False))
            for n, (lab, v) in enumerate(zip(labs, p["_variants"])):
                inp = lab.find("input")
                inp["value"] = v["title"]
                inp["data-variant-id"] = str(v["id"])
                inp.attrs.pop("data-option-value-id", None)
                inp["aria-label"] = v["title"]
                inp["data-option-name"] = "Phiên bản"
                inp["name"] = f"phien-ban-{slug}"
                if n == 0:
                    inp["checked"] = ""
                else:
                    inp.attrs.pop("checked", None)
                for s in lab.find_all(string=True):
                    if s.strip() and s.parent.name not in ("script", "style"):
                        s.replace_with(v["title"])
                        break
            for sc in vp.find_all("script", type="application/json"):
                sc.string = json.dumps({"id": v0["id"], "title": v0["title"]}, ensure_ascii=False)

    # form thêm vào giỏ
    form = main.select_one("form.shopify-product-form")
    if form:
        form["action"] = "#"
        for inp in form.find_all("input"):
            if inp.get("name") == "id":
                inp["value"] = str(v0["id"])
            elif inp.get("name") == "product-id":
                inp["value"] = pid
    pfc = main.find("product-form-component")
    if pfc:
        pfc["data-product-url"] = "./index.html"
        pfc["data-gear-slug"] = slug

    # accordion: thông số / mô tả / bảo hành
    acc = main.select("accordion-custom")
    specs = p.get("specs") or []
    if specs:
        rows = "".join(
            f'<tr class="gear-specs__group"><th colspan="2">{escape(str(v))}</th></tr>' if k == "##"
            else f"<tr><th>{escape(str(k))}</th><td>{escape(str(v))}</td></tr>"
            for k, v in specs)
        spec_html = f'<table class="gear-specs">{rows}</table>'
    else:
        spec_html = "<p>Thông số đang được cập nhật. Vui lòng liên hệ cửa hàng để được tư vấn.</p>"
    desc_html = "".join(f"<p>{escape(x)}</p>" for x in (p.get("description") or "").split("\n") if x.strip()) \
        or "<p>Mô tả sản phẩm đang được cập nhật.</p>"
    blocks = [("Thông số kỹ thuật", spec_html), ("Mô tả", desc_html),
              ("Bảo hành & giao hàng", "<p>Vui lòng liên hệ cửa hàng để được tư vấn chính sách bảo hành, đổi trả và phí giao hàng.</p>")]
    for a, (title, body) in zip(acc, blocks):
        summ = a.find("summary")
        for s in summ.find_all(string=True):
            if s.strip():
                s.replace_with(title)
                break
        dc = a.select_one(".details-content")
        dc.clear()
        dc.append(BeautifulSoup(f'<div class="rte">{body}</div>', "html.parser"))
    if acc:
        acc[0].find("details")["open"] = ""

    # gợi ý: cùng danh mục trước, sau đó các sản phẩm khác
    rec = section_like(soup, "product_recommendations")
    if rec:
        same = [x["slug"] for x in PRODUCTS if x["category"] == p["category"] and x["slug"] != slug]
        other = [x["slug"] for x in PRODUCTS if x["category"] != p["category"]]
        picks = sorted(same + other, key=lambda x: (not REAL.get(x), x not in same))[:4]
        pr = rec.find("product-recommendations")
        if pr:
            pr["data-product-id"] = pid
            pr["data-recommendations-performed"] = "true"
        grid = rec.select_one(".resource-list")
        if grid and picks:
            for ch in list(grid.children):
                if getattr(ch, "decompose", None):
                    ch.decompose()
            for n, s_ in enumerate(picks):
                card = product_card(page, s_, n, "rec").find("product-card")
                card["id"] = f"product-card-rec-{s_}"
                wrap = BeautifulSoup('<div class="resource-list__item"></div>', "html.parser").div
                wrap.append(card)
                grid.append(wrap)
        elif not picks:
            rec.decompose()

    translate(soup)
    save(soup, page)


# ---------------------------------------------------------------- trang danh mục
def collection_page(cat_slug):
    page = f"collections/{cat_slug}/index.html"
    soup = load("collections/all/index.html")
    if cat_slug == "all":
        title, items = "Tất cả sản phẩm", [p["slug"] for p in PRODUCTS]
    else:
        title, items = C[cat_slug]["title_vi"], [p["slug"] for p in PRODUCTS if p["category"] == cat_slug]
    common(soup, page, title, f"{title} – {STORE['name']}")

    # tiêu đề
    head_sec = section(soup, "section")
    if head_sec:
        for s in head_sec.find_all(string=True):
            if s.strip() == "Products" or s.strip() == "Sản phẩm":
                s.replace_with(title)

    main = section(soup, "main")
    # bộ lọc -> thanh danh mục (giữ khung facets của theme)
    tabs = [("all", "Tất cả")] + [(c["slug"], c.get("short_vi") or c["name"]) for c in CATS]
    links = "".join(
        f'<a class="gear-cat{" is-active" if s == cat_slug else ""}" href="{curl(page, s)}"'
        f'{" aria-current=\"page\"" if s == cat_slug else ""}>{escape(n)}'
        f'<span class="gear-cat__n">{len(PRODUCTS) if s == "all" else sum(1 for p in PRODUCTS if p["category"] == s)}</span></a>'
        for s, n in tabs)
    for wrap in main.select(".facets__filters-wrapper"):
        wrap.clear()
        wrap.append(BeautifulSoup(f'<nav class="gear-cats" aria-label="Danh mục">{links}</nav>', "html.parser"))
    for el in main.select("facet-remove-component, sorting-filter-component, .facets-remove, .facets__drawer-actions"):
        el.decompose()
    for el in main.select(".products-count-wrapper span"):
        set_text(el, f"{len(items)} sản phẩm")
    fc = main.find("facets-form-component")
    for f in main.select("form.facets__form"):
        f["action"] = "#"
        f["onsubmit"] = "return false"
    for el in main.find_all(attrs={"data-results-count": True}):
        el["data-results-count"] = str(len(items))
    for el in main.find_all(attrs={"data-collection-handle": True}):
        el["data-collection-handle"] = cat_slug

    ul = main.select_one("ul.product-grid")
    sid = re.sub(r"^shopify-section-", "", main["id"])
    for li in ul.find_all("li", recursive=False):
        li.decompose()
    if items:
        for n, s in enumerate(items):
            ul.append(product_card(page, s, n, sid))
    else:
        ul.append(BeautifulSoup(
            f'<li class="gear-empty"><p class="gear-empty__title">Sắp ra mắt</p>'
            f'<p>Danh mục {escape(title)} đang được cập nhật. Vui lòng quay lại sau hoặc liên hệ cửa hàng.</p>'
            f'<a class="button" href="{curl(page)}">Xem tất cả sản phẩm</a></li>', "html.parser"))
    # phân trang (nếu có) không cần thiết
    for el in main.select("paginated-list-pagination, .pagination"):
        el.decompose()
    translate(soup)
    save(soup, page)


# ---------------------------------------------------------------- trang chủ & các trang section
MARQUEE_TEXT = "GAMING GEAR"


GEAR_TICKER_HTML = '<section aria-label="GAMING GEAR" class="gear-banner"><div class="gear-banner__track"><div class="gear-banner__group"><img class="gear-banner__img" src="assets/gear/banner/gear-runway-banner.webp" alt="GEAR RUNWAY – Gear up, play better" width="1672" height="941" decoding="async"/><img class="gear-banner__img" src="assets/gear/banner/gear-runway-banner.webp" alt="" width="1672" height="941" decoding="async" aria-hidden="true"/><img class="gear-banner__img" src="assets/gear/banner/gear-runway-banner.webp" alt="" width="1672" height="941" decoding="async" aria-hidden="true"/></div><div class="gear-banner__group"><img class="gear-banner__img" src="assets/gear/banner/gear-runway-banner.webp" alt="" width="1672" height="941" decoding="async" aria-hidden="true"/><img class="gear-banner__img" src="assets/gear/banner/gear-runway-banner.webp" alt="" width="1672" height="941" decoding="async" aria-hidden="true"/><img class="gear-banner__img" src="assets/gear/banner/gear-runway-banner.webp" alt="" width="1672" height="941" decoding="async" aria-hidden="true"/></div></div></section>'


def marquee(soup, text):
    """Dải GAMING GEAR (banner ảnh chạy ngang): markup tĩnh khớp với index.html; chuyển động nằm trong gear.js."""
    hero = section_like(soup, "rack_showcase")
    if not hero or soup.find(class_="gear-banner"):
        return
    hero.insert_after(BeautifulSoup(GEAR_TICKER_HTML, "html.parser"))


INTRO_HEAD = '<link href="assets/gear/intro.css" rel="stylesheet"/><link as="image" href="assets/gear/intro-cat.png" rel="preload"/><script>try{if(!sessionStorage.getItem("gearIntroSeen"))document.documentElement.classList.add("gear-intro-on")}catch(e){document.documentElement.classList.add("gear-intro-on")}</script>'
INTRO_BODY = '<div class="gear-intro" id="gearIntro" role="status" aria-label="Đang tải GAMING RUNWAY">\n<div class="gi-cols" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>\n<span class="gi-meta gi-meta--l" aria-hidden="true">Gear Runway</span><span class="gi-meta gi-meta--r" aria-hidden="true">Gaming Gear</span>\n<div class="gi-stage"><div class="gi-mark"><img alt="GAMING RUNWAY" class="gi-logo" decoding="async" height="779" src="assets/gear/intro-cat.png" width="1400"/><i class="gi-scan" aria-hidden="true"></i></div></div>\n<div class="gi-foot" aria-hidden="true"><span class="gi-count"><b data-gi-n="">000</b><em>%</em></span><span class="gi-line"><i class="gi-fill"></i></span></div>\n<button class="gi-skip" type="button">Bỏ qua</button>\n</div>\n<script defer src="assets/gear/intro.js"></script>'


def intro(soup):
    """Màn hình mở đầu (assets/gear/intro.*): chỉ trang chủ."""
    if soup.find(id="gearIntro"):
        return
    css = soup.find("link", href=re.compile(r"gear\.css$"))
    if css:
        css.insert_after(BeautifulSoup(INTRO_HEAD, "html.parser"))
    body = soup.find("body")
    if body:
        body.insert(0, BeautifulSoup(INTRO_BODY, "html.parser"))


def home():
    page = "index.html"
    soup = load("index.html")
    common(soup, page, STORE["name"], f"{STORE['name']} – {STORE['tagline']}")
    intro(soup)
    rack_showcase(soup, page)
    for a in soup.select("a.rk-cta"):
        set_text(a, "Khám phá toàn bộ gear")
    marquee(soup, MARQUEE_TEXT)
    runway(soup, page)
    orbit(soup, page)
    home_story(soup, page)
    save(soup, page)


def _rm(sec):
    if sec:
        sec.decompose()


def _wrap(html):
    return BeautifulSoup(html, "html.parser")


# ---------------------------------------------------------------- Trust Benefits (dưới Shop by Category)
# Chỉ link tới trang chính sách THỰC SỰ có trong dự án (pages/warranty, pages/contact). Chưa có trang giao hàng / thanh toán => không link.
_TI = 'aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"'
TRUST_ICONS = {
    "ship": f'<svg {_TI}><path d="M2.5 16V7a1 1 0 0 1 1-1H14v10"/><path d="M2.5 16h2.2M9.3 16H14"/><path d="M14 9h4.2l2.8 3.2V16h-1.2M14 16h1.2"/><circle cx="7" cy="16.5" r="2.3"/><circle cx="17.5" cy="16.5" r="2.3"/></svg>',
    "return": f'<svg {_TI}><path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2z"/><path d="M4 7.2l8 4.2 8-4.2M12 11.4V21"/></svg>',
    "secure": f'<svg {_TI}><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5V17"/></svg>',
    "support": f'<svg {_TI}><path d="M3.5 15.5V12a8.5 8.5 0 0 1 17 0v3.5"/><rect x="3.5" y="12.5" width="3.5" height="6" rx="1.2"/><rect x="17" y="12.5" width="3.5" height="6" rx="1.2"/><path d="M20.5 18.5a3 3 0 0 1-3 3h-4"/></svg>',
}
TRUST_ITEMS = [  # (icon, tiêu đề, mô tả, trang chính sách có thật hoặc None)
    ("ship", "Giao hàng toàn cầu", "Vận chuyển quốc tế với thông tin chi phí và thời gian giao hàng minh bạch.", None),
    ("return", "Bảo hành & đổi trả", "Chính sách bảo hành và đổi trả rõ ràng, giúp bạn yên tâm mua sắm.", "pages/warranty/index.html"),
    ("secure", "Thanh toán an toàn", "Bảo vệ thông tin và giao dịch thanh toán của khách hàng.", None),
    ("support", "Hỗ trợ khách hàng", "Luôn sẵn sàng hỗ trợ tư vấn và giải đáp thắc mắc.", "pages/contact/index.html"),
]


def trust_section(page):
    cells = []
    for icon, title, text, href in TRUST_ITEMS:
        tag, attr = ("a", f' href="{rel(page, href)}"') if href else ("div", "")
        cells.append(
            f'<li><{tag} class="gear-trust__item"{attr}><span class="gear-trust__icon" aria-hidden="true">{TRUST_ICONS[icon]}</span>'
            f'<div class="gear-trust__body"><h3 class="gear-trust__title">{escape(title)}</h3><p class="gear-trust__text">{escape(text)}</p></div></{tag}></li>')
    return f"""
<section class="shopify-section gear-sec gear-trust" data-gear-reveal aria-labelledby="gear-trust-title">
<div class="gear-sec__inner">
<h2 class="gear-trust__sr" id="gear-trust-title">Dịch vụ mua hàng</h2>
<ul class="gear-trust__list" role="list">{"".join(cells)}</ul>
</div>
</section>"""


def home_story(soup, page):
    """Tái tổ chức nội dung trang chủ (không đụng tới code hiệu ứng): bỏ các khối lặp sản phẩm / chữ giữ chỗ,
    thêm Brand Statement, Shop by Category, Why GEAR RUNWAY và lời kêu gọi cuối trang."""
    br, wh, cl = SEC["brand"], SEC["why"], SEC["closing"]
    # 1) bỏ khối lặp: Rail 9 sản phẩm, carousel tất cả sản phẩm, 2 khối chữ cũ (được thay bằng Brand Statement / CTA)
    for key in ("scene_rail", "carousel"):
        _rm(section_like(soup, key))
    old_about, old_banner = section(soup, "section_Q8rM7L"), section(soup, "section_ydHMAK")

    # 2) "Một setup, chọn đúng từng món." – tuyên ngôn chữ (không ảnh sản phẩm, không danh mục)
    brand = _wrap('<section aria-labelledby="gear-manifesto-title" class="shopify-section gear-manifesto" data-gm-view=""><svg aria-hidden="true" class="gear-manifesto__reticle" focusable="false" viewBox="0 0 400 400" fill="none" stroke="currentColor"><g class="gm-rot"><circle cx="200" cy="200" r="192" stroke-width="1" stroke-dasharray="1 11.04"></circle><circle cx="200" cy="200" r="150" stroke-width="1"></circle><circle cx="200" cy="200" r="150" class="gm-arc" stroke-width="3" stroke-dasharray="118 825"></circle><circle cx="200" cy="200" r="96" stroke-width="1" stroke-dasharray="3 6"></circle></g><path d="M200 0v70M200 330v70M0 200h70M330 200h70" stroke-width="1"></path><circle cx="200" cy="200" r="5" class="gm-dot" fill="currentColor" stroke="none"></circle></svg>\n<div class="gear-manifesto__inner">\n<p class="gear-manifesto__eyebrow">Gear Runway</p>\n<h2 class="gear-manifesto__title" id="gear-manifesto-title"><span class="gm-ln"><span>Một setup,</span></span><span class="gm-ln"><span>chọn đúng</span></span><span class="gm-ln"><span>từng món<i>.</i></span></span></h2>\n<div class="gear-manifesto__body">\n<p class="gear-manifesto__text" data-gm-words="">GEAR RUNWAY là cửa hàng gaming gear và thiết bị công nghệ: chuột, bàn phím, lót chuột và nhiều hơn nữa. Bạn có thể xem hàng trực tiếp và được tư vấn để chọn đúng món cho cách chơi của mình.</p>\n<a class="gear-link" href="pages/contact/index.html">Liên hệ cửa hàng <span aria-hidden="true">→</span></a>\n</div>\n</div>\n</section>')
    # 3) Shop by Category (FIND YOUR GEAR.) – bố cục editorial bất đối xứng
    SZ = {"mouse": (594, 1000), "keyboard": (1500, 737), "mousepad": (1150, 1011)}
    META = {"mouse": ("01", "Gaming mouse"), "keyboard": ("02", "Mechanical keyboard"), "mousepad": ("03", "Mousepad")}
    tiles = {}
    for cat in ("mouse", "keyboard", "mousepad"):
        c = C[cat]
        n = sum(1 for p in PRODUCTS if p["category"] == cat)
        img = IMAGES[SEC["category_cover"][cat]][0]
        idx, tag = META[cat]
        tiles[cat] = f"""<a class="gear-find__card gear-find--{cat}" href="{curl(page, cat)}">
<span class="gear-find__tag">{tag}</span><span class="gear-find__ghost" aria-hidden="true">{idx}</span>
<img src="{rel(page, f"assets/gear/category/{cat}.webp")}" alt="{escape(c["title_vi"])}" width="{SZ[cat][0]}" height="{SZ[cat][1]}" loading="lazy" decoding="async">
<span class="gear-find__foot"><span class="gear-find__name">{escape(c.get("short_vi") or c["name"])}</span><span class="gear-find__count">{n:02d} sản phẩm</span></span>
<span class="gear-find__go" aria-hidden="true">→</span></a>"""
    all_link = f"""<a class="gear-find__all" href="{curl(page)}"><span class="gear-find__tag">Tất cả sản phẩm</span><span class="gear-find__allfoot"><span class="gear-find__allcount">{len(PRODUCTS):02d} sản phẩm</span><span class="gear-find__allcta">Explore all gear<i aria-hidden="true">→</i></span></span></a>"""
    cats = _wrap(f"""
<section class="shopify-section gear-sec gear-cats-sec gear-find" data-gear-reveal aria-labelledby="gear-find-title">
<div class="gear-sec__inner">
<div class="gear-find__head"><p class="gear-find__eyebrow"><b>02</b> Shop by category</p><h2 class="gear-find__title" id="gear-find-title"><span>Find your</span><span>gear<i>.</i></span></h2><p class="gear-find__lead">Chuột, bàn phím, lót chuột — chọn theo cách bạn chơi.</p></div>
<div class="gear-find__grid">{tiles["mouse"]}{tiles["keyboard"]}{tiles["mousepad"]}{all_link}</div>
</div>
</section>""")
    # 4) Why GEAR RUNWAY (tối)
    items = "".join(f'<li class="gear-why__item"><span class="gear-why__n">{i:02d}</span><h3>{escape(x["t"])}</h3><p>{escape(x["d"])}</p></li>'
                    for i, x in enumerate(wh["items"], 1))
    why = _wrap(f"""
<section class="shopify-section gear-sec gear-why" data-gear-reveal>
  <div class="gear-sec__inner">
    <div class="gear-sec__head"><p class="gear-eyebrow">Về chúng tôi</p><h2 class="gear-h2">{escape(wh["title"])}</h2></div>
    <ol class="gear-why__list">{items}</ol>
    <p class="gear-why__more"><a class="gear-link" href="{rel(page, "pages/warranty/index.html")}">Xem quy định bảo hành <span aria-hidden="true">→</span></a></p>
  </div>
</section>""")
    # 5) CTA cuối trang (đỏ)
    closing = _wrap(f"""
<section class="shopify-section gear-sec gear-gallery" data-gear-reveal="" aria-label="Đối tác esports của ATK GEAR">
<div class="gear-sec__inner">
<div class="gear-gallery__track">
<article class="gear-gallery__card"><div class="gear-gallery__media" style="background-image:url(assets/gear/esports/aspas.jpg)"><img src="assets/gear/esports/aspas.jpg" alt="Aspas x ATK GEAR - VALORANT" width="353" height="470" loading="lazy" decoding="async"/></div><div class="gear-gallery__body"><h3>Aspas</h3><p>Vào tháng 2 năm 2025, ATK GEAR hợp tác với nhà vô địch thế giới VALORANT Aspas với vai trò Đại sứ Thương hiệu Toàn cầu của chúng tôi. Được công nhận rộng rãi là một trong những tuyển thủ VALORANT hàng đầu thế giới, Aspas đã đạt nhiều lần bục vinh danh quốc tế và liên tiếp giành danh hiệu MVP VCT Americas. Anh tích cực tham gia tinh chỉnh và thử nghiệm bàn phím ATK, cung cấp phản hồi chuyên nghiệp từ cấp độ thi đấu cao nhất.</p></div></article>
<article class="gear-gallery__card"><div class="gear-gallery__media" style="background-image:url(assets/gear/esports/chronicle.jpg)"><img src="assets/gear/esports/chronicle.jpg" alt="Chronicle x ATK GEAR - VALORANT" width="353" height="470" loading="lazy" decoding="async"/></div><div class="gear-gallery__body"><h3>Chronicle</h3><p>Vào tháng 2 năm 2026, ATK GEAR hợp tác với nhà vô địch thế giới VALORANT Chronicle, bổ nhiệm anh làm Đại sứ Thương hiệu Toàn cầu cho chuột gaming ATK. Là một trong những tuyển thủ thành công nhất trong lịch sử VALORANT, Chronicle đã giành nhiều danh hiệu VCT quốc tế và xây dựng danh tiếng nhờ sự ổn định xuất sắc, tính linh hoạt và hiệu suất ở đẳng cấp vô địch. Niềm tin từ các tuyển thủ chuyên nghiệp hàng đầu là sự chứng thực mạnh mẽ nhất cho sản phẩm ATK GEAR.</p></div></article>
<article class="gear-gallery__card"><div class="gear-gallery__media" style="background-image:url(assets/gear/esports/leviatan.jpg)"><img src="assets/gear/esports/leviatan.jpg" alt="Leviatán Esports x ATK GEAR - VALORANT" width="353" height="470" loading="lazy" decoding="async"/></div><div class="gear-gallery__body"><h3>Leviatán Esports</h3><p>Vào tháng 5 năm 2024, ATK GEAR đã thiết lập quan hệ đối tác chiến lược với Leviatán Esports, một trong những đội hàng đầu VALORANT quốc tế. Với chức vô địch VCT Americas Stage 2 và vị trí top 3 tại VALORANT Champions Seoul 2024, Leviatán đã khẳng định vị thế trong nhóm tinh hoa thế giới. Được thúc đẩy bởi tham vọng vô địch và hiệu suất thi đấu đỉnh cao, Leviatán phản ánh cùng tinh thần theo đuổi độ chính xác và sự xuất sắc mà ATK GEAR chia sẻ.</p></div></article>
<article class="gear-gallery__card"><div class="gear-gallery__media" style="background-image:url(assets/gear/esports/bbl.jpg)"><img src="assets/gear/esports/bbl.jpg" alt="BBL Esports x ATK GEAR - VALORANT" width="353" height="470" loading="lazy" decoding="async"/></div><div class="gear-gallery__body"><h3>BBL Esports</h3><p>Vào tháng 2 năm 2026, ATK GEAR chính thức thiết lập quan hệ đối tác chiến lược với đội VALORANT của BBL Esports. Từ vị thế đội bị đánh giá thấp vươn lên nhà vô địch VCT EMEA Kickoff 2026, BBL nhanh chóng khẳng định mình là một trong những đội tuyển hấp dẫn nhất của VALORANT quốc tế. Với lối chơi không sợ hãi, hỏa lực bùng nổ và sự phối hợp đồng đội mạnh mẽ, BBL thể hiện tinh thần cạnh tranh và tham vọng không ngừng mà ATK GEAR cùng chia sẻ. Cùng nhau, ATK GEAR và BBL tiếp tục hướng đến những cột mốc mới trên đấu trường toàn cầu.</p></div></article>
<article class="gear-gallery__card"><div class="gear-gallery__media" style="background-image:url(assets/gear/esports/pcific.jpg)"><img src="assets/gear/esports/pcific.jpg" alt="PCIFIC Esports x ATK GEAR - VALORANT" width="353" height="470" loading="lazy" decoding="async"/></div><div class="gear-gallery__body"><h3>PCIFIC Esports</h3><p>Vào tháng 1 năm 2026, ATK GEAR đã thiết lập quan hệ đối tác chiến lược với đội VALORANT của PCIFIC Esports. Dưới sự dẫn dắt của nhà vô địch thế giới cNed, PCIFIC bước vào kỷ nguyên mới tại VCT EMEA với đội hình được tái xây dựng, thúc đẩy bởi tham vọng, hỏa lực và tài năng đang lên. Kết hợp kinh nghiệm kỳ cựu với thế hệ tuyển thủ mới, PCIFIC đại diện cho tinh thần không ngừng theo đuổi tăng trưởng và sự xuất sắc mà ATK GEAR chia sẻ. Cùng nhau, ATK GEAR và PCIFIC tiếp tục hướng đến những chiến thắng mới trên đấu trường quốc tế.</p></div></article>
</div>
</div>
</section>""")
    trust = _wrap(trust_section(page))  # ngay dưới Shop by Category
    mq = soup.find(class_="gear-marquee")
    anchor = mq
    for node in (brand, cats, trust):
        anchor.insert_after(node); anchor = anchor.find_next_sibling()
    # Orbit = Featured Products: tiêu đề/ CTA xem tất cả ngay sau
    orb = section_like(soup, "shoe_orbit")
    if orb:
        feat = _wrap(f'<div class="gear-featfoot"><a class="gear-btn gear-btn--dark" href="{curl(page)}">Xem tất cả sản phẩm</a></div>')
        orb.insert_after(feat)
    run = section_like(soup, "the_runway")
    if run and orb:  # thứ tự: Category -> Featured (Orbit) -> Setup (Runway)
        orb.find_next_sibling().insert_after(run.extract())
        orb.find_next_sibling().insert_after  # (giữ nguyên nội dung các section)
    tail = run if run else (orb.find_next_sibling() if orb else None)
    (tail or run or soup.find("main")).insert_after(why)
    why_el = tail.find_next_sibling() if tail else None
    (why_el or soup.find("main")).insert_after(closing)
    soup.find(class_="gear-closing").find_parent("div", class_="shopify-section") and None
    cl_sec = soup.find(class_="gear-closing")
    host = cl_sec if cl_sec.name == "section" and cl_sec.parent else cl_sec
    host.insert_after(reviews_home(page))
    if old_about:
        old_about.decompose()
    if old_banner:
        old_banner.decompose()


def car_cards(car, page):
    cards = car.select("[data-carousel-card]")
    if not cards:
        return
    slugs = sorted((p["slug"] for p in PRODUCTS), key=lambda x: not REAL.get(x))  # có ảnh thật lên trước
    parent = cards[0].parent
    kids = resize_children(parent, slugs, lambda e: e.find_all(attrs={"data-carousel-card": True}, recursive=False))
    for el, slug in zip(kids, slugs):
        p = P[slug]
        for img in el.find_all("img"):
            set_img(img, iurl(page, slug), alt=p["name"], size=img_size(IMAGES[slug][0]))
        for a in el.find_all("a"):
            a["href"] = purl(page, slug)
        texts = [s for s in el.find_all(string=True) if s.strip() and s.parent.name not in ("script", "style")]
        if texts:
            texts[0].replace_with(p["name"])
            for s in texts[1:]:
                s.replace_with("")
    for img in car.find_all("img"):
        if "_assets/nike-" in img.get("src", ""):
            img.decompose()


def runway_page():
    page = "pages/runway/index.html"
    soup = load("pages/runway/index.html")
    common(soup, page, "Setup", CAT["setups"]["subtitle"])
    runway(soup, page)
    pl = section_like(soup, "product_list")
    if pl:
        real = [p["slug"] for p in PRODUCTS if REAL.get(p["slug"])] or [p["slug"] for p in PRODUCTS]
        cards = pl.find_all("product-card")
        for n, old in enumerate(cards):
            slug = real[n % len(real)]
            li = product_card(page, slug, n, "pl")
            new = li.find("product-card")
            new["id"] = f"product-card-{slug}-{n}"
            old.replace_with(new)
        ul = pl.find("ul", class_=re.compile("product-grid"))
        if ul:
            for li in ul.find_all("li", recursive=False):
                li.decompose()
            for n, slug in enumerate(real):
                ul.append(product_card(page, slug, n, "pl"))
        for a in pl.find_all("a", href=re.compile(r"collections/all")):
            a["href"] = curl(page)
    save(soup, page)


def orbit_page():
    page = "pages/mouse-orbit/index.html"
    soup = load("pages/nike-orbit/index.html")
    common(soup, page, SEC["orbit_title"], "Vòng xoay chuột gaming")
    orbit(soup, page)
    save(soup, page)


def rail_page():
    page = "pages/scene-rail/index.html"
    soup = load("pages/scene-rail/index.html")
    common(soup, page, SEC["rail_title"], "Bàn phím & chuột gaming")
    scene_rail(soup, page)
    save(soup, page)


# ---------------------------------------------------------------- logo mặc định
def ensure_logo():
    f = ROOT / STORE["logo"]
    if f.exists():
        return
    f.parent.mkdir(parents=True, exist_ok=True)
    name = escape(STORE["name"])
    f.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 48" width="300" height="48" preserveAspectRatio="xMinYMid meet">'
        f'<text x="0" y="40" textLength="296" lengthAdjust="spacingAndGlyphs" font-family="Helvetica Neue,Helvetica,Arial,sans-serif" font-size="40" font-weight="800" '
        f'letter-spacing="1" fill="#111">{name}</text></svg>', encoding="utf-8")


# ---------------------------------------------------------------- dọn trang cũ
def _rv_head(page):
    return f'''<div class="gr-summary"><span class="gr-summary__avg" data-gr-avg>–</span>
      <span class="gr-stars" data-gr-stars aria-hidden="true">☆☆☆☆☆</span><span class="gr-summary__n" data-gr-count>0 đánh giá</span></div>'''


def reviews_home(page):
    """Mục Community Reviews trên trang chủ (ngay trên footer). Dữ liệu do assets/gear/reviews.js nạp; không có dữ liệu giả."""
    html = f'''
<section class="shopify-section gear-sec gear-reviews bg-radial" data-gear-reviews-home>
  <div class="gear-sec__inner">
    <h2 class="gr-title">What Our Community Says</h2>
    <p class="gr-lead">Real feedback from people who are part of our community.</p>
    {_rv_head(page)}
    <div class="gr-cta"><button type="button" class="gear-btn gear-btn--dark" data-gr-write>Write a Review</button>
      <a class="gear-btn gear-btn--ghost-dark" href="{rel(page, "pages/reviews/index.html")}">View All Reviews</a></div>
  </div>
  <div class="gr-rows mask-fade" data-gr-rows aria-live="off"></div>
</section>'''
    return BeautifulSoup(html, "html.parser").find("section")


def reviews_page():
    page = "pages/reviews/index.html"
    soup = load("collections/all/index.html")
    common(soup, page, "Đánh giá", f"Community Reviews – {STORE['name']}")
    main = soup.find("main")
    for ch in list(main.children):
        if getattr(ch, "decompose", None):
            ch.decompose()
    html = f'''
<section class="gear-contact gear-reviews-page" data-gear-reviews-page>
  <div class="gear-contact__inner">
    <p class="gear-contact__eyebrow">Community</p>
    <h1 class="gear-contact__title">Community Reviews</h1>
    <div class="gr-pagehead">
      {_rv_head(page)}
      <div class="gr-dist" data-gr-dist></div>
      <button type="button" class="gear-btn gear-btn--dark" data-gr-write>Write a Review</button>
    </div>
    <div class="gr-tools"><input type="search" data-gr-q placeholder="Tìm trong đánh giá…" aria-label="Tìm kiếm">
      <select data-gr-sort aria-label="Sắp xếp"><option value="new">Mới nhất</option><option value="high">Sao cao nhất</option><option value="low">Sao thấp nhất</option></select></div>
    <p class="gr-result" data-gr-result aria-live="polite"></p>
    <div class="gr-grid" data-gr-grid></div>
    <p class="gr-morewrap"><button type="button" class="gear-btn gear-btn--ghost-dark" data-gr-more hidden>Xem thêm</button></p>
  </div>
</section>'''
    main.append(BeautifulSoup(html, "html.parser"))
    save(soup, page)


def contact_page():
    """Trang Liên hệ: tiêu đề lớn, thẻ thông tin (giờ làm việc, địa chỉ, email, điện thoại), bản đồ nhúng và biểu mẫu gửi qua email."""
    from urllib.parse import quote_plus
    page = "pages/contact/index.html"
    ct = STORE["contact"]
    soup = load("collections/all/index.html")
    common(soup, page, "Liên hệ", f"Liên hệ – {STORE['name']}")
    main = soup.find("main")
    for ch in list(main.children):
        if getattr(ch, "decompose", None):
            ch.decompose()
    q = quote_plus(ct["map_query"])
    phone_digits = re.sub(r"\D", "", ct["phone"])
    phone_html = (f'<a href="tel:{phone_digits}">{escape(ct["phone"])}</a>' if phone_digits == ct["phone"].replace(" ", "")
                  else f'<span>{escape(ct["phone"])}</span>')
    html = f"""
<section class="gear-contact">
  <div class="gear-contact__inner">
    <header class="gear-contact__head">
      <p class="gear-contact__eyebrow">Liên hệ</p>
      <h1 class="gear-contact__title">Ghé thăm<br>hoặc nhắn cho chúng tôi.</h1>
      <p class="gear-contact__lead">Giá sản phẩm: {escape(CONTACT)}. Gửi tin nhắn hoặc đến trực tiếp để được tư vấn gear phù hợp.</p>
    </header>
    <div class="gear-contact__grid">
      <div class="gear-contact__cards">
        <article class="gear-card"><h2>Giờ làm việc</h2><p class="gear-card__big">{escape(ct["hours"])}</p><p>{escape(ct["hours_note"])}</p></article>
        <article class="gear-card"><h2>Địa chỉ</h2><p>{escape(ct["address"])}</p>
          <a class="gear-card__link" href="{escape(ct.get("map_url") or "https://www.google.com/maps/search/?api=1&query=" + q)}" target="_blank" rel="noopener">Mở Google Maps ↗</a></article>
        <article class="gear-card"><h2>Email</h2><p><a href="mailto:{escape(ct["email"])}">{escape(ct["email"])}</a></p></article>
        <article class="gear-card"><h2>Hotline</h2><p>{phone_html}</p></article>
      </div>
      <div class="gear-contact__map">
        <iframe title="Bản đồ: {escape(ct["address"])}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"
          src="https://maps.google.com/maps?q={q}&amp;z=16&amp;hl=vi&amp;output=embed"></iframe>
        <p class="gear-contact__addr">{escape(ct["address"])}</p>
      </div>
    </div>
    <form class="gear-form" data-gear-contact data-to="{escape(ct["email"])}">
      <h2>Gửi tin nhắn</h2>
      <div class="gear-form__row">
        <label>Họ tên<input name="name" required autocomplete="name"></label>
        <label>Số điện thoại<input name="phone" type="tel" required autocomplete="tel"></label>
      </div>
      <label>Nội dung<textarea name="msg" rows="5" required placeholder="Bạn quan tâm sản phẩm nào?"></textarea></label>
      <button class="button" type="submit">Gửi qua email</button>
      <p class="gear-form__note">Nút này mở ứng dụng email của bạn với nội dung đã điền sẵn.</p>
    </form>
  </div>
</section>"""
    main.append(BeautifulSoup(html, "html.parser"))
    save(soup, page)


def warranty_page():
    """Trang Quy định bảo hành (mở từ nút "Bảo hành" trên thanh trên cùng và chân trang)."""
    page = "pages/warranty/index.html"
    w = STORE["warranty"]
    soup = load("collections/all/index.html")
    common(soup, page, w["title"], f"{w['title']} – {STORE['name']}")
    main = soup.find("main")
    for ch in list(main.children):
        if getattr(ch, "decompose", None):
            ch.decompose()
    items = "".join(f'<li class="gear-warranty__item"><span class="gear-warranty__n">{i}</span><p>{escape(t)}</p></li>' for i, t in enumerate(w["items"], 1))
    html = f"""
<section class="gear-contact gear-warranty">
  <div class="gear-contact__inner">
    <p class="gear-contact__eyebrow">Hỗ trợ</p>
    <h1 class="gear-contact__title">{escape(w["title"])}</h1>
    <ol class="gear-warranty__list">{items}</ol>
    <p class="gear-contact__lead">Cần hỗ trợ thêm? <a href="{rel(page, "pages/contact/index.html")}">Liên hệ với chúng tôi</a>.</p>
  </div>
</section>"""
    main.append(BeautifulSoup(html, "html.parser"))
    save(soup, page)


def clean_old():
    keep_products = {p["slug"] for p in PRODUCTS}
    for d in (ROOT / "products").glob("*"):
        if d.is_dir() and d.name not in keep_products:
            shutil.rmtree(d)
    old = ROOT / "pages" / "nike-orbit"
    if old.exists():
        shutil.rmtree(old)
    keep_cols = {"all"} | {c["slug"] for c in CATS}
    for d in (ROOT / "collections").glob("*"):
        if d.is_dir() and d.name not in keep_cols:
            shutil.rmtree(d)


def main():
    if not SRC.exists():
        sys.exit("Thiếu thư mục _src/ (bản HTML gốc của Runway).")
    ensure_logo()
    clean_old()
    home()
    runway_page()
    orbit_page()
    rail_page()
    contact_page()
    reviews_page()
    warranty_page()
    for p in PRODUCTS:
        product_page(p["slug"])
    collection_page("all")
    for c in CATS:
        collection_page(c["slug"])
    n = 6 + len(PRODUCTS) + 1 + len(CATS)
    print(f"✓ Đã tạo {n} trang.")
    if WARN:
        print(f"\nLưu ý ({len(WARN)}):")
        for w in dict.fromkeys(WARN):
            print("  -", w)


if __name__ == "__main__":
    main()
