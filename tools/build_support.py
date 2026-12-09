#!/usr/bin/env python3
"""Sinh các trang hỗ trợ (FAQ, chính sách vận chuyển, đổi trả, phần mềm & tài nguyên, về chúng tôi) và cập nhật footer 3 nhóm
trên MỌI trang. Dữ liệu: data/faq.json, data/catalog.json. Chạy: python3 tools/build_support.py  (chạy lại sau mỗi lần chạy build.py,
vì build.py sẽ ghi đè footer cũ). Không đụng tới header, trang chủ hay giỏ hàng."""
import json, re, html
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
E = html.escape
CAT = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8"))
FAQ = json.loads((ROOT / "data/faq.json").read_text(encoding="utf-8"))
CT = CAT["store"]["contact"]
VARS = {"HOURS": CT["hours"], "HOURS_NOTE": CT["hours_note"].lower(), "ADDRESS": CT["address"], "EMAIL": CT["email"]}
SHELL = (ROOT / "pages/warranty/index.html").read_text(encoding="utf-8")
SUPPORT_CSS = '<link href="../../assets/gear/support.css" rel="stylesheet"/>'

def link(href, pre, text):
    if href.startswith(("http://", "https://")):
        return f'<a href="{E(href)}" target="_blank" rel="noopener noreferrer">{text}</a>'
    return f'<a href="{href if href.startswith("#") else pre + href}">{text}</a>'

def rich(text, pre="../../"):
    """Văn bản an toàn: escape HTML, [[chữ|link]], {BIẾN}, dòng bắt đầu bằng • thành danh sách, xuống dòng thành đoạn."""
    for k, v in VARS.items():
        text = text.replace("{" + k + "}", v)
    out, items = [], []
    def flush():
        nonlocal items
        if items: out.append("<ul>" + "".join(f"<li>{i}</li>" for i in items) + "</ul>"); items = []
    def inline(s):
        s = E(s)
        s = re.sub(r"\[\[(.+?)\|(.+?)\]\]", lambda m: link(html.unescape(m.group(2)), pre, m.group(1)), s)
        return s.replace(E(CT["email"]), f'<a href="mailto:{E(CT["email"])}">{E(CT["email"])}</a>')
    for line in text.split("\n"):
        if line.startswith("• "): items.append(inline(line[2:]))
        else: flush(); out.append(f"<p>{inline(line)}</p>")
    flush(); return "".join(out)

def page(slug, title, desc, main_inner, extra_head="", extra_js="", brand="GEAR RUNWAY"):
    h = SHELL
    h = re.sub(r"<title>.*?</title>", lambda m: f"<title>{E(title)} – {E(brand)}</title>\n<meta name=\"description\" content=\"{E(desc)}\"/>", h, count=1, flags=re.S)
    h = h.replace('<link href="../../assets/gear/gear.css" rel="stylesheet"/>', '<link href="../../assets/gear/gear.css" rel="stylesheet"/>' + SUPPORT_CSS + extra_head, 1)
    h = re.sub(r"(<main [^>]*>).*?(</main>)", lambda m: m.group(1) + main_inner + m.group(2), h, count=1, flags=re.S)
    if extra_js: h = h.replace("</body>", extra_js + "</body>", 1)
    d = ROOT / "pages" / slug; d.mkdir(parents=True, exist_ok=True)
    (d / "index.html").write_text(h, encoding="utf-8")

DOODLE = ('<svg class="sp-doodle" viewBox="0 0 160 130" aria-hidden="true"><path d="M30 92 L34 40 L58 58 Q80 50 102 58 L126 40 L130 92 Q130 118 80 118 Q30 118 30 92Z"/>'
          '<path d="M62 84 q4 5 8 0 M90 84 q4 5 8 0"/><path d="M40 70 l-26 -5 M40 80 l-26 4 M120 70 l26 -5 M120 80 l26 4"/><path d="M138 14 v18 M129 23 h18 M18 26 l3 8 M10 32 l11 -2"/></svg>')

def head(eyebrow, title, lead):
    return (f'<header class="sp-hero"><p class="gear-contact__eyebrow">{E(eyebrow)}</p><h1 class="gear-contact__title">{E(title)}</h1>'
            f'<p class="sp-lead">{E(lead)}</p>{DOODLE}</header>')

PEND = '<span class="sp-pend">Chờ xác nhận</span>'

# ------------------------------------------------------------------ FAQ
def build_faq():
    cats = FAQ["categories"]; qs = FAQ["questions"]
    by = {c["id"]: [q for q in qs if q["cat"] == c["id"]] for c in cats}
    chips = f'<button class="sp-chip" type="button" data-chip="all" aria-pressed="true">Tất cả <em>{len(qs)}</em></button>' + "".join(
        f'<button class="sp-chip" type="button" data-chip="{c["id"]}" aria-pressed="false">{E(c["name"])} <em>{len(by[c["id"]])}</em></button>' for c in cats)
    quick = "".join(f'<a class="sp-qhc" href="{E(x["href"]) if x["href"].startswith("#") else "../../" + E(x["href"])}"><b>0{i}</b><strong>{E(x["t"])}</strong><span>{E(x["d"])}</span><i aria-hidden="true">↗</i></a>' for i, x in enumerate(FAQ["quick_help"], 1))
    secs = []
    for c in cats:
        items = []
        for q in by[c["id"]]:
            badge = PEND if q["s"] == "p" else ""
            items.append(f'<details class="sp-q" id="q-{q["id"]}" data-cat="{c["id"]}" data-s="{q["s"]}"><summary><span class="sp-q__t">{E(q["q"])}</span>{badge}<span class="sp-q__i" aria-hidden="true"></span></summary><div class="sp-a">{rich(q["a"])}</div></details>')
        ill = f'<img class="sp-cat__ill" src="../../assets/gear/faq/{c["id"]}.svg" alt="" width="104" height="104" loading="lazy" decoding="async"/>'
        secs.append(f'<section class="sp-cat" id="cat-{c["id"]}" data-cat-sec><div class="sp-cat__head">{ill}<h2 class="sp-cat__h">{E(c["name"])} <small>{len(by[c["id"]])}</small></h2></div>{"".join(items)}</section>')
    ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q["q"], "acceptedAnswer": {"@type": "Answer", "text": re.sub(r"\[\[(.+?)\|.+?\]\]", r"\1", q["a"].replace("•", "-"))}}
        for q in qs if q["s"] == "c" and "{" not in q["a"]]}
    jsonld = '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False).replace("</", "<\\/") + "</script>"
    search_svg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
    main = f'''<section class="gear-contact sp sp-faq" data-faq><div class="gear-contact__inner">
{head("Hỗ trợ", "Câu hỏi thường gặp", "Tìm câu trả lời về sản phẩm, đặt hàng, vận chuyển, đổi trả và bảo hành. Không thấy điều bạn cần? Cửa hàng luôn sẵn sàng hỗ trợ trực tiếp.")}
<div class="sp-search" role="search"><label class="sp-sr" for="faq-q">Tìm câu hỏi</label>{search_svg}<input id="faq-q" type="search" data-faq-input placeholder="Tìm câu hỏi: vận chuyển, bảo hành, đổi trả…" autocomplete="off" enterkeyhint="search"/><button class="sp-clear" type="button" data-faq-clear hidden>Xóa</button></div>
<p class="sp-count" data-faq-count aria-live="polite"></p>
<p class="sp-legend">{PEND} <span>Câu trả lời có nhãn này là thông tin cửa hàng chưa cung cấp, đang chờ xác nhận. Trong lúc đó bạn có thể <a href="../contact/index.html">liên hệ cửa hàng</a> để hỏi trực tiếp.</span></p>
<section class="sp-qh" aria-labelledby="qh-t"><h2 class="sp-label" id="qh-t">Trợ giúp nhanh</h2><div class="sp-qh__grid">{quick}</div></section>
<div class="sp-browse"><h2 class="sp-label">Duyệt theo danh mục</h2><div class="sp-browse__row"><div class="sp-chips" role="group" aria-label="Lọc theo danh mục">{chips}</div><button class="sp-toggle" type="button" data-faq-toggle>Mở tất cả</button></div></div>
<div class="sp-list">{"".join(secs)}</div>
<div class="sp-empty" data-faq-empty hidden><h2>Không tìm thấy câu hỏi phù hợp</h2><p>Thử từ khóa ngắn hơn (ví dụ “giao hàng”, “bảo hành”) hoặc xem lại tất cả câu hỏi.</p><button class="gear-btn gear-btn--ghost-dark" type="button" data-faq-reset>Xem tất cả câu hỏi</button></div>
<aside class="sp-cta"><div><h2>Chưa tìm thấy câu trả lời?</h2><p>Nhắn cho cửa hàng, bạn sẽ được tư vấn trực tiếp. Giờ mở cửa: {E(CT["hours"])} ({E(CT["hours_note"].lower())}).</p></div><div class="sp-cta__b"><a class="gear-btn gear-btn--dark" href="../contact/index.html">Liên hệ cửa hàng</a><a class="gear-btn gear-btn--ghost-dark" href="mailto:{E(CT["email"])}">Gửi email</a></div></aside>
</div></section>{jsonld}'''
    page("faq", "Câu hỏi thường gặp", "Giải đáp về sản phẩm, đặt hàng, vận chuyển, đổi trả, hoàn tiền, bảo hành và thanh toán tại RUNWAY GAMING. Tìm kiếm nhanh theo từ khóa hoặc danh mục.",
         main, extra_js='<script src="../../assets/gear/faq.js" defer></script>', brand="RUNWAY GAMING")

# ------------------------------------------------------------------ trang chính sách
def doc_page(slug, title, desc, eyebrow, lead, sections, notice=None, brand="RUNWAY GAMING"):
    toc = "".join(f'<li><a href="#{sid}">{E(t)}</a></li>' for sid, t, _ in sections)
    body = []
    for sid, t, blocks in sections:
        parts = []
        for kind, content in blocks:
            if kind == "p": parts.append(rich(content))
            elif kind == "ul": parts.append("<ul>" + "".join(f"<li>{rich(i).replace('<p>','').replace('</p>','')}</li>" for i in content) + "</ul>")
            elif kind == "todo": parts.append(f'<div class="sp-todo">{PEND}<p>{rich(content).replace("<p>","").replace("</p>","")}</p></div>')
            elif kind == "h3": parts.append(f"<h3>{E(content)}</h3>")
        body.append(f'<section class="sp-sec" id="{sid}"><h2>{E(t)}</h2>{"".join(parts)}</section>')
    note = f'<p class="sp-notice">{rich(notice).replace("<p>","").replace("</p>","")}</p>' if notice else ""
    main = f'''<section class="gear-contact sp"><div class="gear-contact__inner">{head(eyebrow, title, lead)}{note}
<div class="sp-doc"><nav class="sp-toc" aria-label="Mục lục"><ol>{toc}</ol></nav><div>{"".join(body)}
<p class="gear-contact__lead">Cần hỗ trợ thêm? <a href="../contact/index.html">Liên hệ với chúng tôi</a> hoặc xem <a href="../faq/index.html">Câu hỏi thường gặp</a>.</p></div></div></div></section>'''
    page(slug, title, desc, main, brand=brand)

CONTACT_LINE = f"Hotline: 0777798847. Messenger/Facebook: Trung Nguyễn. Email: {{EMAIL}}. Giờ mở cửa cửa hàng: {{HOURS}} ({{HOURS_NOTE}}). Địa chỉ: {{ADDRESS}}."

def md_inline(t):
    t = E(t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    return re.sub(r"(?<![\w*])\*(.+?)\*(?![\w*])", r"<em>\1</em>", t)

def md_blocks(lines):
    """Dòng md -> HTML: đoạn, danh sách gạch đầu dòng. Dòng chỉ gồm **...** là câu nhấn."""
    out, items, para = [], [], []
    def flush():
        nonlocal items
        if items: out.append("<ul>" + "".join(f"<li>{md_inline(i)}</li>" for i in items) + "</ul>"); items = []
    for ln in lines:
        ln = ln.rstrip()
        if ln.startswith("- "): items.append(ln[2:]); continue
        flush()
        if not ln.strip(): continue
        if re.fullmatch(r"\*\*[^*]+\*\*", ln.strip()): out.append(f'<p class="bl-pull">{md_inline(ln.strip())}</p>')
        else: out.append(f"<p>{md_inline(ln)}</p>")
    flush(); return "".join(out)

def md_sections(text):
    """Tách md thành (phần mở đầu, [(tiêu đề h2, [dòng])])."""
    intro, secs, cur = [], [], None
    for ln in text.split("\n"):
        if ln.startswith("## "): cur = (ln[3:].strip(), []); secs.append(cur)
        elif cur is None: intro.append(ln)
        else: cur[1].append(ln)
    return intro, secs

def build_shipping():
    text = (ROOT / "data/shipping-policy.md").read_text(encoding="utf-8")
    intro, secs = md_sections(text)
    intro = [l for l in intro if not l.startswith("# ")]
    updated = next((re.sub(r"[*]", "", l) for l in intro if l.startswith("*Cập nhật")), "")
    intro = [l for l in intro if not l.startswith("*Cập nhật")]
    toc, body = [], []
    for k, (title, lines) in enumerate(secs, 1):
        sid = f"muc-{k}"
        clean = re.sub(r"^\d+\.\s*", "", title)
        toc.append(f'<li><a href="#{sid}">{E(clean)}</a></li>')
        body.append(f'<section class="sp-sec" id="{sid}"><h2>{E(clean)}</h2>{md_blocks(lines)}</section>')
    main = f'''<section class="gear-contact sp"><div class="gear-contact__inner">{head("Hỗ trợ", "Chính sách vận chuyển và nhận hàng", updated)}
<div class="sp-doc"><nav class="sp-toc" aria-label="Mục lục"><ol>{"".join(toc)}</ol></nav><div><div class="sp-intro">{md_blocks(intro)}</div>{"".join(body)}
<p class="gear-contact__lead">Cần hỗ trợ thêm? <a href="../contact/index.html">Liên hệ với chúng tôi</a> hoặc xem <a href="../faq/index.html">Câu hỏi thường gặp</a>.</p></div></div></div></section>'''
    page("shipping-policy", "Chính sách vận chuyển và nhận hàng", "Chính sách vận chuyển và nhận hàng của RUNWAY GAMING: giao hàng toàn quốc qua SPX Express và các đơn vị phù hợp, thời gian giao hàng, phí vận chuyển và kiểm tra hàng khi nhận.", main, brand="RUNWAY GAMING")

def build_return():
    S = [
     ("doi-tra-7-ngay", "Đổi trả trong 7 ngày", [
        ("p", "RUNWAY GAMING hỗ trợ đổi trả trong vòng 7 ngày kể từ khi bạn nhận hàng."),
        ("p", "Việc đổi trả được xem xét theo từng trường hợp cụ thể, tùy theo tình trạng sản phẩm. RUNWAY GAMING không áp dụng một danh sách điều kiện cố định cho mọi đơn hàng."),
        ("p", "Với sản phẩm cần bảo hành, xem thêm [[Chính sách bảo hành|pages/warranty/index.html]].")]),
     ("cach-lam", "Cách yêu cầu đổi trả", [
        ("p", "Vui lòng liên hệ RUNWAY GAMING trước để được xác nhận hướng xử lý. Khi liên hệ, bạn nên cung cấp thông tin đơn hàng, sản phẩm cần đổi trả và lý do."),
        ("p", "Kênh liên hệ xem tại mục Liên hệ bên dưới.")]),
     ("hoan-tien", "Chính sách hoàn tiền", [
        ("p", "RUNWAY GAMING có hỗ trợ hoàn tiền đối với trường hợp đủ điều kiện."),
        ("p", "Điều kiện, hình thức và thời gian hoàn tiền được xác nhận theo từng trường hợp cụ thể. Vui lòng liên hệ RUNWAY GAMING để được xác nhận.")]),
     ("phi-van-chuyen", "Phí vận chuyển khi đổi trả", [
        ("p", "Phí vận chuyển khi đổi trả được xem xét theo từng trường hợp cụ thể. RUNWAY GAMING không mặc định bên nào (cửa hàng hoặc khách hàng) chịu phí."),
        ("p", "Vui lòng liên hệ RUNWAY GAMING để được xác nhận bên chịu phí trước khi gửi hàng.")]),
     ("lien-he", "Liên hệ", [("p", CONTACT_LINE)]),
    ]
    doc_page("return-policy", "Chính sách đổi trả và hoàn tiền", "Chính sách đổi trả trong 7 ngày, hoàn tiền và phí vận chuyển khi đổi trả của RUNWAY GAMING.",
             "Hỗ trợ", "Hỗ trợ đổi trả trong 7 ngày kể từ khi nhận hàng. Mỗi trường hợp được xem xét cụ thể.", S)

def build_warranty():
    S = [
     ("bao-hanh", "Bảo hành theo từng sản phẩm", [
        ("p", "Chính sách bảo hành khác nhau tùy theo từng sản phẩm. Tùy sản phẩm, có thể gồm bảo hành từ nhà sản xuất và/hoặc bảo hành từ RUNWAY GAMING."),
        ("p", "Không phải sản phẩm nào cũng có cả hai hình thức bảo hành.")]),
     ("thoi-han", "Thời hạn bảo hành", [
        ("p", "Thời hạn bảo hành theo thông tin riêng của từng sản phẩm, không áp dụng một thời hạn chung cho tất cả sản phẩm."),
        ("p", "Trước khi mua, vui lòng liên hệ RUNWAY GAMING để được xác nhận hình thức và thời hạn bảo hành của sản phẩm bạn quan tâm.")]),
     ("yeu-cau", "Cách yêu cầu bảo hành", [
        ("p", "Vui lòng liên hệ RUNWAY GAMING, cung cấp thông tin sản phẩm hoặc đơn hàng và mô tả tình trạng cần bảo hành. Phạm vi và cách xử lý cụ thể được xác nhận theo từng sản phẩm và từng trường hợp.")]),
     ("lien-he", "Liên hệ", [("p", CONTACT_LINE)]),
    ]
    doc_page("warranty", "Chính sách bảo hành", "Chính sách bảo hành của RUNWAY GAMING: bảo hành theo từng sản phẩm, từ nhà sản xuất và/hoặc từ cửa hàng.",
             "Hỗ trợ", "Bảo hành tùy theo từng sản phẩm. Thời hạn theo thông tin riêng của sản phẩm.", S)

def build_payment():
    S = [
     ("phuong-thuc", "Phương thức thanh toán", [
        ("p", "RUNWAY GAMING chấp nhận hai hình thức thanh toán:"),
        ("ul", ["Tiền mặt.", "Chuyển khoản ngân hàng."]),
        ("p", "Thông tin tài khoản nhận chuyển khoản, vui lòng xác nhận trực tiếp với RUNWAY GAMING khi đặt hàng.")]),
     ("cod", "Thanh toán khi nhận hàng (COD)", [
        ("p", "RUNWAY GAMING có hỗ trợ thanh toán khi nhận hàng (COD) tùy theo sản phẩm hoặc đơn hàng cụ thể. COD không áp dụng mặc định cho tất cả đơn hàng."),
        ("p", "Nếu bạn muốn thanh toán COD, vui lòng liên hệ RUNWAY GAMING để được xác nhận đơn hàng của bạn có áp dụng được hay không.")]),
     ("luu-y", "Lưu ý", [
        ("p", "Website hiện chưa có bước thanh toán trực tuyến. Giỏ hàng chỉ dùng để chọn sản phẩm và gửi đơn cho RUNWAY GAMING."),
        ("p", "Giá sản phẩm hiển thị “Liên hệ” sẽ được RUNWAY GAMING trao đổi trực tiếp với bạn.")]),
     ("lien-he", "Liên hệ", [("p", CONTACT_LINE)]),
    ]
    doc_page("payment-policy", "Chính sách thanh toán", "Chính sách thanh toán của RUNWAY GAMING: tiền mặt, chuyển khoản ngân hàng và COD tùy từng đơn hàng.",
             "Hỗ trợ", "Thanh toán bằng tiền mặt hoặc chuyển khoản ngân hàng. COD áp dụng tùy từng đơn hàng.", S)

def build_support():
    S = [
     ("phan-hoi", "Thời gian phản hồi", [
        ("p", "RUNWAY GAMING hỗ trợ khách hàng qua tin nhắn 24/7. Thời gian phản hồi phụ thuộc từng thời điểm; RUNWAY GAMING sẽ phản hồi sớm nhất có thể và không cam kết phản hồi ngay lập tức."),
        ("p", "Giờ mở cửa của cửa hàng để xem hàng trực tiếp: {HOURS} ({HOURS_NOTE}).")]),
     ("kenh", "Kênh hỗ trợ", [
        ("ul", ["Hotline: 0777798847", "Messenger/Facebook: Trung Nguyễn (cũng là kênh hỗ trợ bảo hành và đổi trả)", "Email: {EMAIL}"]),
        ("p", "Bạn cũng có thể gửi tin nhắn qua trang [[Liên hệ|pages/contact/index.html]] hoặc ghé cửa hàng."),
        ("p", "Địa chỉ: {ADDRESS}.")]),
     ("thong-tin", "Thông tin nên cung cấp khi cần hỗ trợ", [
        ("ul", ["Họ tên và thông tin liên hệ đã dùng khi đặt hàng.", "Sản phẩm đã đặt hoặc sản phẩm cần hỗ trợ.", "Mô tả vấn đề, kèm hình ảnh hoặc video nếu có."]),
        ("p", "Các nội dung hỗ trợ khác, như đổi trả, hoàn tiền hay bảo hành, xem tại các trang chính sách tương ứng hoặc [[Câu hỏi thường gặp|pages/faq/index.html]].")]),
    ]
    doc_page("support-policy", "Hỗ trợ khách hàng", "Kênh liên hệ và thời gian hỗ trợ khách hàng của RUNWAY GAMING.",
             "Hỗ trợ", "Hỗ trợ qua tin nhắn 24/7, phản hồi sớm nhất có thể (không cam kết phản hồi ngay).", S)

ICONS = {
 "hub": '<svg class="sp-card__ic" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="6"/><circle cx="10" cy="14" r="4"/><circle cx="46" cy="14" r="4"/><circle cx="10" cy="42" r="4"/><circle cx="46" cy="42" r="4"/><path d="M13 17l11 8M43 17L32 25M13 39l11-8M43 39L32 31"/></svg>',
 "kb": '<svg class="sp-card__ic" viewBox="0 0 56 56" aria-hidden="true"><rect x="4" y="14" width="48" height="28" rx="5"/><path d="M11 22h3M19 22h3M27 22h3M35 22h3M43 22h2M11 29h3M19 29h3M27 29h3M35 29h3M43 29h2M17 36h22"/></svg>',
 "mouse": '<svg class="sp-card__ic" viewBox="0 0 56 56" aria-hidden="true"><path d="M28 6c-9 0-15 7-15 17v12c0 9 6 15 15 15s15-6 15-15V23C43 13 37 6 28 6Z"/><path d="M28 6v16M13 24h30"/></svg>',
}
def build_resources():
    def card(sid, icon, name, desc, who, url, btn, note=None):
        host = re.sub(r"^https?://", "", url).rstrip("/")
        return (f'<article class="sp-card" id="{sid}">{ICONS[icon]}<h3>{E(name)}</h3><p>{E(desc)}</p><dl><dt>Dành cho</dt><dd>{E(who)}</dd></dl>'
                + (f'<p class="sp-card__src">{E(note)}</p>' if note else "") + f'<p class="sp-card__src">Nguồn: {E(host)}</p>'
                f'<a class="gear-btn gear-btn--dark" href="{E(url)}" target="_blank" rel="noopener noreferrer">{E(btn)} ↗</a></article>')
    main = f'''<section class="gear-contact sp"><div class="gear-contact__inner">
{head("Tài nguyên", "Phần mềm & tài nguyên", "Phần mềm cấu hình cho chuột, bàn phím và gear bạn mua tại GEAR RUNWAY. Mọi liên kết mở trong tab mới và dẫn tới trang của nhà phát hành.")}
<section id="downloads" style="margin-top:clamp(30px,5vw,60px)"><h2 class="sp-label">Phần mềm cấu hình</h2><div class="sp-res">
{card("atk-hub","hub","ATK HUB","Phần mềm cấu hình dùng cho các mẫu ATK và VXE mà cửa hàng ghi nhận “Software: ATK HUB” trong thông số sản phẩm.","Người dùng chuột ATK, VXE (ví dụ ATK X1, VXE R1)","https://hub.atk.pro/","Truy cập ATK HUB")}
{card("qmk","kb","QMK Software (web driver)","Web driver dùng để tuỳ chỉnh một số bàn phím được hỗ trợ: hành trình kích hoạt, Rapid Trigger, đèn RGB và hiệu chuẩn, theo mô tả của các nhà sản xuất bàn phím tương thích.","Người dùng bàn phím Hall Effect / từ tính có hỗ trợ web driver","https://qmk.top/","Truy cập QMK Software","Lưu ý: đây là web driver qmk.top, khác với trang firmware mã nguồn mở QMK (qmk.fm). Hãy kiểm tra thiết bị của bạn có được hỗ trợ trước khi dùng.")}
{card("razer-synapse","mouse","Razer Synapse 4","Phần mềm chính hãng của Razer để cấu hình thiết bị Razer: gán nút, tạo macro, tinh chỉnh hiệu năng và đèn Chroma RGB. Có bản tải cho Windows và bản xem trước cho Mac.","Người dùng thiết bị Razer (ví dụ Razer V3 Pro Mouse)","https://www.razer.com/synapse-4","Trang tải Razer Synapse")}
</div></section>
</div></section>'''
    page("resources", "Phần mềm & tài nguyên", "Tổng hợp phần mềm cấu hình chính thức cho gaming gear: ATK HUB, QMK web driver, Razer Synapse 4. Liên kết mở trong tab mới.", main)

# ------------------------------------------------------------------ BLOG
BLOG_TITLES = {1: "Nghệ thuật xây dựng góc gaming tối giản", 2: "Bàn phím cơ: những điều cần biết trước khi mua", 3: "Chọn chuột gaming: thông số không phải tất cả",
               4: "Mousepad Speed và Control: khác biệt nằm ở đâu?", 5: "Có nên đầu tư nhiều tiền vào gaming gear?", 6: "Từ một chiếc bàn trống đến góc máy mang dấu ấn cá nhân"}
BLOG_COVERS = {1: "assets/gear/setups/auto-02.png", 2: "assets/gear/category/keyboard.webp", 3: "assets/gear/category/mouse.webp",
               4: "assets/gear/category/mousepad.webp", 5: "assets/gear/setups/auto-03.png", 6: "assets/gear/setups/auto-05.png"}

def load_blog():
    raw = (ROOT / "data/blog.md").read_text(encoding="utf-8")
    posts = []
    for chunk in re.split(r"\n---\n", raw):
        m = re.search(r"^# BÀI (\d+) — (.+)$", chunk, re.M)
        if not m: continue
        n = int(m.group(1))
        cat = re.search(r"\*\*Danh mục:\*\*\s*(.+)", chunk).group(1).strip()
        desc = re.search(r"\*\*Mô tả:\*\*\s*(.+)", chunk).group(1).strip()
        body = chunk[chunk.index("## "):]
        intro, secs = md_sections(body)
        words = len(re.findall(r"\w+", body))
        posts.append(dict(n=n, slug=f"blog-{n:02d}", title=BLOG_TITLES[n], cat=cat, desc=desc, secs=secs, mins=max(1, round(words / 200)), cover=BLOG_COVERS[n]))
    return sorted(posts, key=lambda x: x["n"])

def build_blog():
    posts = load_blog()
    def thumb(po, pre): return f'<img src="{pre}{po["cover"]}" alt="" loading="lazy" decoding="async"/>'
    first, rest = posts[0], posts[1:]
    feat = (f'<a class="bl-feat" href="../{first["slug"]}/index.html"><span class="bl-cover">{thumb(first, "../../")}</span>'
            f'<span class="bl-feat__t"><small>{E(first["cat"])} · {first["mins"]} phút đọc</small><strong>{E(first["title"])}</strong><span>{E(first["desc"])}</span><em>Đọc bài viết</em></span></a>')
    rows = "".join(f'<a class="bl-row" href="../{po["slug"]}/index.html"><span class="bl-cover bl-cover--s">{thumb(po, "../../")}</span>'
                   f'<span class="bl-row__t"><small>{E(po["cat"])} · {po["mins"]} phút đọc</small><strong>{E(po["title"])}</strong><span>{E(po["desc"])}</span></span><i aria-hidden="true"></i></a>' for po in rest)
    main = f'''<section class="gear-contact sp bl"><div class="gear-contact__inner">{head("Blog", "Góc chia sẻ gaming gear", "6 bài viết chuyên sâu về Gaming Gear, Setup và Tech Lifestyle: cách chọn bàn phím, chuột, mousepad và xây dựng góc máy của riêng bạn.")}
<div class="bl-list">{feat}{rows}</div>
<aside class="sp-cta"><div><h2>Đang phân vân chọn gear?</h2><p>Nhắn cho cửa hàng để được tư vấn trực tiếp. Giờ mở cửa: {E(CT["hours"])} ({E(CT["hours_note"].lower())}).</p></div><div class="sp-cta__b"><a class="gear-btn gear-btn--dark" href="../contact/index.html">Liên hệ cửa hàng</a><a class="gear-btn gear-btn--ghost-dark" href="../../collections/all/index.html">Xem sản phẩm</a></div></aside>
</div></section>'''
    page("blog", "Blog", "Blog GEAR RUNWAY: 6 bài viết về gaming gear, bàn phím cơ, chuột gaming, mousepad và cách xây dựng góc setup.", main)

    for k, po in enumerate(posts):
        toc = "".join(f'<li><a href="#h{i}">{E(re.sub(r"^\d+\.\s*", "", t))}</a></li>' for i, (t, _) in enumerate(po["secs"], 1))
        body = "".join(f'<section class="sp-sec bl-sec" id="h{i}"><h2>{E(t)}</h2>{md_blocks(lines)}</section>' for i, (t, lines) in enumerate(po["secs"], 1))
        prev = posts[k - 1] if k else None; nxt = posts[k + 1] if k + 1 < len(posts) else None
        nav = "".join(f'<a class="bl-nav__{c}" href="../{q["slug"]}/index.html"><small>{lab}</small><strong>{E(q["title"])}</strong></a>' for c, lab, q in (("p", "Bài trước", prev), ("n", "Bài tiếp theo", nxt)) if q)
        main = f'''<div class="bl-bar" aria-hidden="true"><i></i></div><article class="gear-contact sp bl-art"><div class="gear-contact__inner">
<nav class="bl-crumb" aria-label="Đường dẫn"><a href="../blog/index.html">Blog</a><span aria-hidden="true">/</span><span>{E(po["cat"])}</span></nav>
<header class="sp-hero bl-hero"><h1 class="gear-contact__title">{E(po["title"])}</h1><p class="sp-lead">{E(po["desc"])}</p><p class="bl-meta">{E(po["cat"])} · {po["mins"]} phút đọc</p></header>
<figure class="bl-hero__fig"><img src="../../{po["cover"]}" alt="" decoding="async"/></figure>
<div class="sp-doc"><nav class="sp-toc bl-toc" aria-label="Mục lục"><ol>{toc}</ol></nav><div class="bl-body">{body}</div></div>
<nav class="bl-nav" aria-label="Bài viết khác">{nav}</nav>
<p class="gear-contact__lead"><a href="../blog/index.html">← Tất cả bài viết</a> · <a href="../contact/index.html">Liên hệ cửa hàng</a></p>
</div></article>'''
        page(po["slug"], po["title"], po["desc"], main, extra_js='<script src="../../assets/gear/blog.js" defer></script>')

def build_about():
    why = "".join(f"<li><b>{E(x['t'])}</b>{E(x['d'])}</li>" for x in (CAT["sections"].get("why") or {}).get("items", []))
    text = CAT["sections"]["brand"]["text"]
    main = f'''<section class="gear-contact sp"><div class="gear-contact__inner">{head("Về chúng tôi", "GEAR RUNWAY", text)}
<ul class="sp-about"><li><b>Địa chỉ</b>{E(CT["address"])}</li><li><b>Giờ mở cửa</b>{E(CT["hours"])} ({E(CT["hours_note"].lower())})</li><li><b>Email</b><a href="mailto:{E(CT["email"])}">{E(CT["email"])}</a></li><li><b>Hotline</b><a href="tel:0777798847">0777798847</a></li><li><b>Messenger / Facebook</b>Trung Nguyễn</li><li><b>Hỗ trợ tin nhắn</b>24/7, phản hồi sớm nhất có thể</li>{why}</ul>
<p class="gear-contact__lead" style="margin-top:28px"><a href="../contact/index.html">Liên hệ cửa hàng</a> · <a href="../faq/index.html">Câu hỏi thường gặp</a> · <a href="../reviews/index.html">Đánh giá</a></p></div></section>'''
    page("about", "Về chúng tôi", "GEAR RUNWAY là cửa hàng gaming gear và thiết bị công nghệ: chuột, bàn phím, lót chuột, tai nghe. Xem hàng trực tiếp và được tư vấn.", main)

# ------------------------------------------------------------------ footer 3 nhóm cho mọi trang
def footer_html(pre):
    """Footer v2 (showroom): tagline + CTA, 4 cột liên kết, sân khấu bàn phím lơ lửng + chữ GEAR RUNWAY cỡ lớn, thanh cuối."""
    L = lambda href, t, ext=False, extra="": f'<li><a href="{E(href) if ext else pre + href}"' + (' target="_blank" rel="noopener noreferrer"' if ext else "") + f'{extra}>{E(t)}{"<span aria-hidden=true> ↗</span>" if ext else ""}</a></li>'
    col = lambda lab, items: f'<nav aria-label="{lab}" class="gk2-col"><h2>{lab}</h2><ul>{"".join(items)}</ul></nav>'
    shop = [L("collections/all/index.html", "Tất cả sản phẩm"), L("collections/mouse/index.html", "Chuột gaming"), L("collections/keyboard/index.html", "Bàn phím cơ"),
            L("collections/mousepad/index.html", "Lót chuột"), L("collections/headset/index.html", "Tai nghe"), L("collections/all/index.html", "Tìm kiếm", extra=" data-gear-search")]
    explore = [L("pages/blog/index.html", "Blog"), L("pages/reviews/index.html", "Đánh giá"), L("pages/about/index.html", "Về chúng tôi"),
               L("pages/resources/index.html#downloads", "Phần mềm & tài nguyên"), L("https://hub.atk.pro/", "ATK HUB", True), L("https://qmk.top/", "QMK Software", True)]
    support = [L("pages/faq/index.html", "Câu hỏi thường gặp"), L("pages/payment-policy/index.html", "Thanh toán"), L("pages/shipping-policy/index.html", "Vận chuyển và nhận hàng"),
               L("pages/return-policy/index.html", "Đổi trả và hoàn tiền"), L("pages/warranty/index.html", "Bảo hành"), L("pages/support-policy/index.html", "Hỗ trợ khách hàng")]
    contact = ['<li><a href="tel:0777798847">Hotline 0777798847</a></li>', "<li><span>Messenger / Facebook: Trung Nguyễn</span></li>",
               f'<li><a href="mailto:{E(CT["email"])}">{E(CT["email"])}</a></li>', L("pages/contact/index.html", "Trang liên hệ")]
    kb = (f'<div class="gk-hero gk2-stage" data-gk-hero=""><p aria-label="GEAR RUNWAY" class="gk-word gk2-word"><span>GEAR</span> <span>RUNWAY</span></p>'
          f'<div class="gk-float"><div class="gk-tilt" data-gk-kb=""><img alt="Bàn phím custom lơ lửng" decoding="async" height="287" loading="lazy" src="{pre}assets/gear/products/trungear-keyboard.png" width="712"/></div><span aria-hidden="true" class="gk-shadow"></span></div></div>')
    return (f'<div class="gear-footer gear-footer--v2"><div class="gear-footer__inner">'
            f'<div class="gk2-top"><div class="gk2-brand"><p class="gk2-eyebrow"><i aria-hidden="true"></i>GEAR RUNWAY · Gaming gear</p>'
            f'<p class="gk2-tag">Your Game.<br/>Your Gear.<br/><em>Your Runway.</em></p>'
            f'<p class="gk2-lead">Chuột, bàn phím, lót chuột, tai nghe. Xem hàng trực tiếp và được tư vấn chọn đúng món cho cách chơi của bạn.</p>'
            f'<div class="gk2-cta"><a class="gk2-btn gk2-btn--dark" href="tel:0777798847">Gọi hotline<span aria-hidden="true">↗</span></a>'
            f'<a class="gk2-btn" href="{pre}collections/all/index.html">Xem sản phẩm<span aria-hidden="true">→</span></a></div>'
            f'</div>'
            f'<div class="gk2-side"><div class="gk2-cols">{col("Mua sắm", shop)}{col("Khám phá", explore)}{col("Hỗ trợ", support)}{col("Liên hệ", contact)}</div>'
            f'<dl class="gk2-info"><div><dt>Cửa hàng</dt><dd>{E(CT["address"])}</dd></div><div><dt>Giờ mở cửa</dt><dd>{E(CT["hours"])} ({E(CT["hours_note"].lower())})</dd></div><div><dt>Nhắn tin</dt><dd>24/7</dd></div></dl></div></div>'
            f'{kb}</div><div class="gear-footer__bottom"><span>© 2026 GEAR RUNWAY</span><span class="gk2-note">Giao hàng toàn quốc · Hỗ trợ qua hotline, Messenger/Facebook</span><a data-gear-top="" href="#">Lên đầu trang ↑</a></div></div>')

def update_footers():
    n = 0
    for f in ROOT.rglob("*.html"):
        rel = f.relative_to(ROOT)
        if rel.parts[0] in ("_src", "node_modules"): continue
        h = f.read_text(encoding="utf-8")
        if '<div class="gear-footer' not in h: continue
        pre = "../" * (len(rel.parts) - 1)
        new = re.sub(r'<div class="gear-footer(?: gear-footer--v2)?">.*?</footer>', lambda m: footer_html(pre) + "</footer>", h, count=1, flags=re.S)
        if new != h: f.write_text(new, encoding="utf-8"); n += 1
    return n

if __name__ == "__main__":
    build_faq(); build_shipping(); build_return(); build_warranty(); build_payment(); build_support(); build_resources(); build_blog(); build_about()
    print("pages built; footers updated:", update_footers())
