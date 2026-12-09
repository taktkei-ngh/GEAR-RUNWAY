#!/usr/bin/env python3
"""Đóng gói bản nhẹ: giữ toàn bộ JS/CSS/font + mọi ảnh/video mà các trang đang dùng; bỏ ảnh/video thời trang không còn được tham chiếu.
Không xoá gì trong thư mục làm việc – chỉ quyết định file nào đưa vào zip."""
import re, sys, zipfile
from pathlib import Path
from urllib.parse import unquote
ROOT = Path(__file__).resolve().parent.parent
MEDIA = {".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".mp4", ".webm", ".mov", ".svg"}
pages = [p for p in ROOT.rglob("index.html") if not any(x in p.parts for x in ("_src", "node_modules"))]
text = "\n".join(p.read_text(encoding="utf-8", errors="ignore") for p in pages)
for f in list((ROOT / "_assets").rglob("*.css")) + list((ROOT / "_assets").rglob("*.js")) + list((ROOT / "assets").rglob("*.css")) + list((ROOT / "assets").rglob("*.js")):
    text += "\n" + f.read_text(encoding="utf-8", errors="ignore")
text = unquote(text).replace("\\/", "/")
out = Path(sys.argv[1])
n = skipped = 0
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in sorted(ROOT.rglob("*")):
        if not f.is_file() or any(x in f.parts for x in ("__pycache__", ".git", "node_modules")):
            continue
        rel = f.relative_to(ROOT)
        if rel.parts[0] == "_assets" and f.suffix.lower() in MEDIA and f.name not in text:
            skipped += 1
            continue
        z.write(f, "runway-gear/" + rel.as_posix()); n += 1
print(f"{n} file, bỏ {skipped} ảnh/video không dùng -> {out} ({out.stat().st_size/1e6:.1f} MB)")
