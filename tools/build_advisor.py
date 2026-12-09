#!/usr/bin/env python3
"""Sinh assets/gear/advisor-data.js từ data/catalog.json cho trợ lý tư vấn (advisor.js).
Chỉ trích thông số CÓ trong catalog; không suy diễn thêm. Chạy lại mỗi khi sửa catalog: python3 tools/build_advisor.py"""
import json, re, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
cat = json.load(open(ROOT / 'data/catalog.json', encoding='utf-8'))
prods = cat['products'] if isinstance(cat, dict) else cat

def nums(t): return [float(x.replace(',', '.')) for x in re.findall(r'\d+(?:[.,]\d+)?', t)]

def price_range(pd):
    """'3xxk' -> (300000,399999); '1.000.000 VND' -> (1e6,1e6); '1tr5xx' -> (1500000,1599999); không rõ -> None"""
    if not pd: return None
    t = pd.lower()
    m = re.match(r'\s*(\d)xxk', t)
    if m: d = int(m.group(1)); return [d * 100000, d * 100000 + 99999]
    m = re.match(r'\s*(\d)tr(\d)xx', t)
    if m: v = int(m.group(1)) * 1000000 + int(m.group(2)) * 100000; return [v, v + 99999]
    m = re.match(r'\s*([\d.]+)\s*(?:vnd|đ)', t)
    if m:
        v = int(m.group(1).replace('.', ''));
        return [v, v]
    return None


UNK_LABELS = {
    'hump': 'vị trí đỉnh hump / điểm tựa lòng bàn tay', 'grip': 'mức hợp từng kiểu cầm (claw/palm/fingertip)',
    'weight': 'trọng lượng', 'dims': 'kích thước', 'sensor': 'cảm biến', 'feel': 'loại switch (linear/tactile)',
    'mount': 'kiểu mount', 'plate': 'plate', 'foam': 'foam / tiêu âm', 'keycap': 'keycap', 'poll': 'polling rate', 'scan': 'scan rate',
    'imp': 'trở kháng', 'sens': 'độ nhạy', 'mic': 'microphone', 'sig': 'chất âm (sound signature)', 'imaging': 'imaging / định vị (đo hoặc đánh giá độc lập)',
    'shell': 'kích thước vỏ / độ sâu nozzle', 'hw_weight': 'trọng lượng', 'clamp': 'lực kẹp (clamp force)', 'back': 'thiết kế kín/hở (closed/open-back)',
    'size': 'kích thước (dài × rộng × dày)', 'base': 'base / độ lún / độ dày', 'friction': 'số đo ma sát',
}

def build_profile(p, specs, flat, low):
    """Hồ sơ kỹ thuật có cấu trúc. Chỉ trích từ catalog (nguồn: hãng/cửa hàng, chưa kiểm chứng độc lập). Thiếu thì ghi vào 'unk'."""
    cat = p['category']; k = {'src': 'mfr'}
    url = next((v for kk, v in specs if kk.lower() == 'nguồn' and str(v).startswith('http')), None)
    if url: k['url'] = url
    def vals(*keys):
        out = []
        for kk, v in specs:
            kl = kk.lower()
            if any(x in kl for x in keys): out.append(str(v))
        return out
    unk = []
    if cat == 'mouse':
        dims = []
        for v in vals('kích thước'):
            m = re.search(r'(\d+(?:[.,]\d+)?)\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*[×x]\s*(\d+(?:[.,]\d+)?)', v)
            if m: dims.append([float(g.replace(',', '.')) for g in m.groups()])
        if dims: k['len'], k['wid'], k['hgt'] = dims[0]
        else: unk.append('dims')
        sens = vals('cảm biến')
        if sens: k['sensor'] = sens[:3]
        else: unk.append('sensor')
        if re.search(r'bluetooth', low): k['bt'] = True
        sw = vals('switch')
        if sw: k['sw'] = sw[0][:60]
        unk += ['hump', 'grip']
    elif cat == 'keyboard':
        k['hall'] = bool(re.search(r'hall|magnetic', low))
        k['rt'] = 'rapid trigger' in low
        lay = vals('layout')
        n = None
        for v in lay:
            m = re.search(r'(\d{2,3})\s*%|(\d{2,3})\s*(?:keys|phím)', v)
            if m: n = int(m.group(1) or m.group(2)); break
        if n is None:
            m = re.search(r'\b(60|65|68|75|80)\b', p['name'])
            if m: n = int(m.group(1))
        if n: k['layout'] = n
        mount = vals('mounting')
        if mount: k['mount'] = mount[0][:30]; k['gasket'] = 'gasket' in mount[0].lower()
        else: unk.append('mount')
        pl = vals('plate')
        if pl: k['plate'] = pl[0][:40]
        else: unk.append('plate')
        fo = vals('giảm âm')
        if fo or 'foam' in low: k['foam'] = True
        else: unk.append('foam')
        sw = ' '.join(vals('switch'))
        if re.search(r'linear', sw.lower()): k['feel'] = 'linear'
        elif re.search(r'tactile', sw.lower()): k['feel'] = 'tactile'
        else: unk.append('feel')
        pr = []
        for v in vals('polling'): pr += [int(x) for x in re.findall(r'\d{3,5}', v)]
        if pr: k['poll'] = max(pr)
        else: unk.append('poll')
        sc = vals('scan rate')
        if sc: k['scan'] = sc[0][:20]
        else: unk.append('scan')
        conn = ' '.join(vals('kết nối')).lower()
        k['wired'] = bool(re.search(r'wired|usb|có dây', conn)) or not conn
        k['wl24'] = bool(re.search(r'2\.4', conn)); k['bt'] = 'bluetooth' in conn
        k['wireless'] = k['wl24'] or k['bt'] or 'tri-mode' in conn
        k['hot'] = bool(re.search(r'hot-?swap', low))
        kc = vals('keycap')
        if kc: k['keycap'] = kc[0][:40]
        else: unk.append('keycap')
        k['case'] = vals('vỏ')[0][:60] if vals('vỏ') else None
        if not k['case']: del k['case']
    elif cat == 'headset':
        k['iem'] = bool(re.search(r'\biem\b|in-?ear|nhét tai', low))
        k['planar'] = 'planar' in low; k['piezo'] = 'piezo' in low
        dr = vals('driver', 'màng loa')
        if dr: k['drv'] = dr[0][:90]
        imp = vals('trở kháng')
        if imp: k['imp'] = imp[0]
        else: unk.append('imp')
        sn = vals('độ nhạy')
        if sn: k['sens'] = sn[0]
        else: unk.append('sens')
        mic = vals('micro')
        if any('phiên bản có micro' in kk.lower() for kk, _ in specs): k['mic'] = 'dsp'
        elif mic and not re.match(r'\s*(không|no)', mic[0].lower()): k['mic'] = 'yes'
        else: k['mic'] = 'unk'; unk.append('mic')
        conn = ' '.join(vals('kết nối')).lower() + ' ' + ' '.join(vals('đầu cắm')).lower()
        k['wl24'] = bool(re.search(r'2\.4', conn)); k['bt'] = 'bluetooth' in conn
        k['wireless'] = k['wl24'] or k['bt']
        k['detach'] = bool(re.search(r'2-pin|tháo rời', low))
        lat = vals('độ trễ')
        if lat: k['lat'] = lat[0][:30]
        k['pos'] = bool(re.search(r'định vị|nhận biết vị trí', low))
        k['ergo'] = bool(re.search(r'công thái học', low))
        k['dac'] = bool(re.search(r'dac|dây chuyển usb', low))
        if not k['iem']:
            unk += ['hw_weight', 'clamp', 'back']
        else:
            unk += ['shell']
        unk += ['sig', 'imaging']
    elif cat == 'mousepad':
        t = vals('loại bề mặt')
        if t: k['surface'] = t[0]
        unk += ['size', 'base', 'friction']
    k['unk'] = unk
    return k

out = {}
for p in prods:
    specs = p.get('specs') or []
    if isinstance(specs, str): specs = []
    flat = ' | '.join(f'{k}: {v}' for k, v in specs)
    low = flat.lower() + ' ' + p['name'].lower()
    a = {}
    # trọng lượng (g): lấy nhỏ nhất trong các dòng "Trọng lượng"
    w = []
    for k, v in specs:
        if 'trọng lượng' in k.lower() or 'weight' in k.lower():
            w += [n for n in nums(v) if 20 <= n <= 200]
    if w: a['w'] = int(min(w))
    pr = []
    for k, v in specs:
        if 'polling' in k.lower():
            pr += [n for n in nums(v) if n >= 125]
    if pr: a['poll'] = int(max(pr))
    for k, v in specs:
        if k.strip().lower().endswith('hình dáng') and 'shape' not in a:
            s = v.lower(); a['shape'] = 'sym' if ('symm' in s or 'đối xứng' in s) else 'ergo' if ('ergo' in s or 'công thái' in s) else s[:20]
        if k.strip().lower() == 'kích thước' and p['category'] == 'mouse':
            n = nums(v)
            if n: a['len'] = int(n[0])
    a['wireless'] = bool(re.search(r'wireless|2\.4\s*g|bluetooth|không dây|tri-?mode', low))
    a['rgb'] = bool(re.search(r'rgb', low))
    a['hotswap'] = bool(re.search(r'hot-?swap', low))
    m = re.search(r'\b(60|65|68|75|80|87|98|100)\s*%|\b(60|65|68|75|80)\b', p['name'].lower() + ' ' + low)
    if p['category'] == 'keyboard':
        n = re.search(r'\b(60|65|68|75|80|87|98)\b', p['name'])
        if n: a['size'] = int(n.group(1))
    if p['category'] == 'headset': a['iem'] = bool(re.search(r'\biem\b|in-?ear|earphone|nhét tai', low))
    prof = build_profile(p, specs, flat, low)
    out[p['slug']] = {'n': p['name'], 'b': p.get('brand', ''), 'c': p['category'], 'pd': p.get('price_display'),
                      'p': price_range(p.get('price_display')), 'a': a,
                      'v': [v.get('title') for v in p.get('variants', []) if v.get('title')][:4],
                      's': [[k, v] for k, v in specs if k.lower() not in ('giá chính xác',)][:14], 'k': prof}
# ---- kho kiến thức chuyên môn (data/knowledge.json -> assets/gear/advisor-kb.js) ----
kn = json.load(open(ROOT / 'data/knowledge.json', encoding='utf-8'))
kb = {'concepts': kn['concepts'], 'status': kn['source_status'], 'labels': UNK_LABELS}
kdst = ROOT / 'assets/gear/advisor-kb.js'
kdst.write_text('/* Sinh tự động bởi tools/build_advisor.py từ data/knowledge.json. Không sửa tay. */\nwindow.GEAR_KB=' + json.dumps(kb, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
print('KB:', len(kn['concepts']), 'khái niệm,', kdst.stat().st_size, 'bytes')
dst = ROOT / 'assets/gear/advisor-data.js'
dst.write_text('/* Sinh tự động bởi tools/build_advisor.py từ data/catalog.json. Không sửa tay. */\nwindow.GEAR_ADV=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
print(len(out), 'sản phẩm,', dst.stat().st_size, 'bytes')
for s, d in out.items(): print(s, d['p'], d['a'])
