#!/usr/bin/env python3
"""
cutout.py – Tách nền trắng của ảnh sản phẩm thành nền trong suốt (PNG/WebP có alpha).

    python3 tools/cutout.py                 # xử lý mọi ảnh trong assets/gear/products/<slug>/
    python3 tools/cutout.py --sheet out.png # xuất ảnh kiểm tra (nền caro tối) để xem bằng mắt

Nguyên tắc:
  * Không sửa ảnh gốc. Kết quả ghi vào assets/gear/cutouts/<slug>/<tên-gốc>.webp
  * Chỉ loại phần nền nối với mép ảnh (flood-fill có rào cạnh), nên các vùng trắng NẰM TRONG
    sản phẩm (thân chuột trắng, phím trắng, logo) được giữ nguyên.
  * Không vẽ lại, không đổi màu, không biến dạng: RGB của sản phẩm giữ nguyên, chỉ thêm kênh alpha.
  * Cắt sát sản phẩm + chừa viền đều để Runway/Rack/Rail/Orbit canh vị trí cân đối.
"""
import argparse
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "assets" / "gear" / "products"
OUT_DIR = ROOT / "assets" / "gear" / "cutouts"
IMG_EXT = (".webp", ".png", ".jpg", ".jpeg", ".avif")
MAX_SIDE = 1600
PAD = 0.04  # viền chừa quanh sản phẩm (tỉ lệ cạnh dài)

# Tham số riêng cho từng ảnh (khoá = tên file gốc, không phân biệt hoa thường)
#   hi    : ngưỡng "trắng chắc chắn" để làm hạt giống nền (min kênh >= hi)
#   lo    : ngưỡng nền mềm (bóng đổ/xám nhạt) được loại nếu nối với nền
#   edge  : ngưỡng gradient coi là đường biên sản phẩm (thấp = nhạy hơn)
#   dil   : số px nở rào cạnh để bít khe hở
#   shadow: True nếu ảnh có bóng đổ nền cần loại
DEFAULT = dict(hi=250, lo=236, edge=10, dil=2, shadow=False, largest=False)
PARAMS = {
    # ảnh trắng trên nền trắng + bóng đổ dưới chân: dùng ngưỡng cao, chỉ giữ khối lớn nhất (bỏ bóng đổ)
    "s75_pro.webp": dict(hi=250, lo=236, edge=10, dil=2, largest=True),
    "r1_vxe.jpg": dict(hi=250, lo=245, edge=5, dil=2, largest=True),
    "r1-vxe.jpg": dict(hi=250, lo=245, edge=5, dil=2, largest=True),
    "atk_a9.webp": dict(hi=248, lo=236, edge=6, dil=2),
    "atk-a9.webp": dict(hi=248, lo=236, edge=6, dil=2),
    "lgitech.webp": dict(hi=248, lo=236, edge=6, dil=2),
    "atk.webp": dict(hi=225, lo=205, edge=999, dil=0, shadow=True),
    "aula.jpg": dict(hi=225, lo=205, edge=999, dil=0, shadow=True),
    "mad.webp": dict(hi=225, lo=205, edge=999, dil=0, shadow=True),
    "air68.webp": dict(hi=246, lo=236, edge=6, dil=2),
    "mchose_a7_v2_pro_black.webp": dict(hi=250, lo=240, edge=8, dil=2, largest=True),
    "mchose_a7_ultra_white.webp": dict(hi=250, lo=244, edge=5, dil=2, largest=True),
    "atk_mercury_m1.webp": dict(hi=250, lo=240, edge=8, dil=2, largest=True),
    "razer_v3_pro_black.webp": dict(hi=250, lo=240, edge=8, dil=2, largest=True),
}


def params_for(name):
    p = dict(DEFAULT)
    p.update(PARAMS.get(name.lower(), {}))
    return p


def cutout(img: Image.Image, hi, lo, edge, dil, shadow, largest=False):
    rgb = np.array(img.convert("RGB"))
    h, w, _ = rgb.shape
    mn = rgb.min(axis=2)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    # rào cạnh: gradient lớn = đường biên sản phẩm
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    mag = np.sqrt(gx * gx + gy * gy) / 4.0
    barrier = (mag >= edge).astype(np.uint8)
    if dil:
        barrier = cv2.dilate(barrier, np.ones((3, 3), np.uint8), iterations=dil)

    # nền chắc chắn + nền mềm, đều phải KHÔNG nằm trên rào cạnh
    soft = ((mn >= lo) & (barrier == 0)).astype(np.uint8)
    seed = ((mn >= hi) & (barrier == 0)).astype(np.uint8)

    # chỉ giữ thành phần liên thông chạm mép ảnh
    n, lab = cv2.connectedComponents(soft, connectivity=4)
    border_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    border_labels.discard(0)
    bg = np.isin(lab, list(border_labels))
    if not shadow:
        # chỉ nhận vùng nền thật sự trắng (tránh ăn vào phần xám nhạt của sản phẩm)
        n2, lab2 = cv2.connectedComponents(seed, connectivity=4)
        keep = set(np.unique(np.concatenate([lab2[0], lab2[-1], lab2[:, 0], lab2[:, -1]])))
        keep.discard(0)
        bg_seed = np.isin(lab2, list(keep))
        # nở nền hạt giống vào vùng mềm kề cận (tối đa vài px) để lấy phần viền sáng
        grow = cv2.dilate(bg_seed.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=6).astype(bool)
        bg = bg_seed | (bg & grow)

    fg = (~bg).astype(np.uint8)

    # giữ thành phần lớn nhất + các thành phần đủ lớn (vd bộ phím tách rời), bỏ nhiễu
    if largest:
        # cắt cầu nối mỏng (bóng đổ dính nhẹ vào sản phẩm) bằng phép mở hình thái, rồi lấy khối lớn nhất
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
        opened = cv2.morphologyEx(fg, cv2.MORPH_OPEN, k)
        n0, lab0, st0, _ = cv2.connectedComponentsWithStats(opened, connectivity=8)
        if n0 > 1:
            main = 1 + int(np.argmax(st0[1:, cv2.CC_STAT_AREA]))
            region = cv2.dilate((lab0 == main).astype(np.uint8), k, iterations=1)
            fg = (fg & region).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(fg, connectivity=8)
    if n > 1:
        areas = stats[1:, cv2.CC_STAT_AREA]
        big = areas.max()
        thr = big if largest else max(0.02 * big, 200)
        ok = [i + 1 for i, a in enumerate(areas) if a >= thr]
        fg = np.isin(lab, ok).astype(np.uint8)

    # lấp lỗ bên trong (vd. chữ trắng, phím trắng): lỗ không chạm mép = thuộc sản phẩm
    inv = (1 - fg).astype(np.uint8)
    n, lab = cv2.connectedComponents(inv, connectivity=4)
    border_labels = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    holes = ~np.isin(lab, list(border_labels)) & (inv == 1)
    fg[holes] = 1

    # làm mượt mép: co 1px rồi làm mờ nhẹ -> alpha mềm
    a = cv2.erode(fg, np.ones((3, 3), np.uint8), iterations=1).astype(np.float32)
    a = cv2.GaussianBlur(a, (0, 0), 0.9)
    a = np.clip((a - 0.15) / 0.7, 0, 1)
    alpha = (a * 255).astype(np.uint8)

    # khử quầng trắng: pixel viền lấy màu từ pixel sản phẩm gần nhất bên trong
    interior = cv2.erode(fg, np.ones((3, 3), np.uint8), iterations=3).astype(bool)
    if interior.any():
        from scipy.ndimage import distance_transform_edt
        dist, (iy, ix) = distance_transform_edt(~interior, return_indices=True)
        band = (~interior) & (dist <= 5)
        rgb = rgb.copy()
        rgb[band] = rgb[iy[band], ix[band]]

    out = np.dstack([rgb, alpha])
    return Image.fromarray(out, "RGBA")


def crop_and_fit(im: Image.Image):
    a = np.array(im.split()[-1])
    ys, xs = np.where(a > 8)
    if len(xs) == 0:
        return im
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    pad = int(max(x1 - x0, y1 - y0) * PAD)
    box = (max(x0 - pad, 0), max(y0 - pad, 0), min(x1 + pad, im.width), min(y1 + pad, im.height))
    # nếu sát mép ảnh gốc thì thêm viền trong suốt cho đều
    c = im.crop(box)
    canvas = Image.new("RGBA", (c.width + 2 * pad, c.height + 2 * pad), (0, 0, 0, 0))
    canvas.paste(c, (pad, pad))
    if max(canvas.size) > MAX_SIDE:
        s = MAX_SIDE / max(canvas.size)
        canvas = canvas.resize((round(canvas.width * s), round(canvas.height * s)), Image.LANCZOS)
    return canvas


def iter_sources():
    for d in sorted(SRC_DIR.glob("*")):
        if not d.is_dir():
            continue
        for f in sorted(d.glob("*")):
            if f.suffix.lower() in IMG_EXT:
                yield d.name, f


def checker(w, h, s=24):
    yy, xx = np.mgrid[0:h, 0:w]
    c = ((yy // s + xx // s) % 2) * 28 + 40
    return Image.fromarray(np.dstack([c, c, c]).astype(np.uint8), "RGB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sheet", help="ghi ảnh tổng hợp để kiểm tra bằng mắt")
    ap.add_argument("--only", help="chỉ xử lý slug này")
    args = ap.parse_args()
    tiles = []
    for slug, f in iter_sources():
        if args.only and slug != args.only:
            continue
        im = Image.open(f)
        res = crop_and_fit(cutout(im, **{k: v for k, v in params_for(f.name).items()}))
        out = OUT_DIR / slug / (f.stem + ".webp")
        out.parent.mkdir(parents=True, exist_ok=True)
        res.save(out, "WEBP", quality=94, method=6, exact=True)
        print(f"✓ {slug}/{f.name} -> {out.relative_to(ROOT)}  {res.size}  {out.stat().st_size // 1024} KB")
        tiles.append((slug, res))
    if args.sheet and tiles:
        cell = 520
        cols = 3
        rows = (len(tiles) + cols - 1) // cols
        sheet = checker(cols * cell, rows * cell)
        for i, (slug, r) in enumerate(tiles):
            t = r.copy()
            t.thumbnail((cell - 20, cell - 20))
            x, y = (i % cols) * cell + (cell - t.width) // 2, (i // cols) * cell + (cell - t.height) // 2
            sheet.paste(t, (x, y), t)
        sheet.save(args.sheet)
        print("sheet:", args.sheet)


if __name__ == "__main__":
    sys.exit(main())
