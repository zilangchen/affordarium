#!/usr/bin/env python3
"""Smaller copies of the large photographs, and the srcset that offers them.

A phone was sent the desktop file for every photograph: up to 750 KB for a picture
shown 354 px wide. This script makes 480, 800 and 1200 px wide copies of every
photograph on the English pages that is at least 600 px wide and 60 KB, and writes
`srcset` and `sizes` on its <img>. The widths in `sizes` are the ones the page lays
the picture out at, measured at 390, 1024 and 1440 px and kept in media/img-sizes.json.

    python3 media/build_small.py            make missing copies, rewrite the tags
    python3 media/build_small.py --check    say what would change, write nothing

A film's still (the poster of a <video>) of 1000 px or more and 150 KB or more also gets an 800 px copy.
The tag names the copy and keeps the full file in data-poster; sections.js gives a wide screen the full one.

Run it from the repository root, before stamp_site.py and i18n/build_zh.py.
"""
import json, math, os, re, sys
from PIL import Image, ImageOps

PAGES = ["index", "robot", "fabrication", "electronics", "vision", "field", "real-car", "simulation",
         "simulation-studies", "development", "docs", "docs-archive", "library"]
WIDTHS = (480, 800, 1200)
MIN_WIDTH, MIN_BYTES = 600, 60_000
SKIP = ("fabrication/part-views/",)   # CAD views in flat colour: PNG suits them, and they sit inside translated link text
CHECK = "--check" in sys.argv

measured = json.load(open("media/img-sizes.json"))
made = {}


def copies(path):
    """Return [(file, width)] for one photograph, smallest first, the original last."""
    if path in made:
        return made[path]
    out = []
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        full = im.width
        opaque = im.mode in ("RGB", "L") or (im.mode in ("RGBA", "LA") and im.getchannel("A").getextrema()[0] == 255)
        stem, ext = os.path.splitext(path)
        for w in WIDTHS:
            if full < w * 1.25:
                continue
            small = f"{stem}-{w}w{'.jpg' if opaque else ext}"
            if not os.path.isfile(small) and not CHECK:
                h = round(im.height * w / full)
                pic = im.resize((w, h), Image.LANCZOS)
                if opaque:
                    pic.convert("RGB").save(small, "JPEG", quality=80, progressive=True, optimize=True,
                                            icc_profile=im.info.get("icc_profile"))
                else:
                    pic.save(small, optimize=True)
            out.append((small, w))
    out.append((path, full))
    made[path] = out
    return out


def sizes(page, key):
    """The laid-out width as a `sizes` value; a picture that is not laid out gets a plain guess."""
    m = measured.get(page, {}).get(key, {})
    phone, mid, wide = (m.get(k, 0) for k in ("390", "1024", "1440"))
    a = f"{math.ceil(phone / 390 * 100)}vw" if phone else "100vw"
    b = f"{math.ceil(mid / 1024 * 100)}vw" if mid else "50vw"
    c = f"{wide}px" if wide else "600px"
    return f"(max-width:600px) {a}, (max-width:1180px) {b}, {c}"


def poster(match):
    """A film's still: a phone gets an 800 px copy; the page's script gives a wide screen the full one (data-poster)."""
    global changed
    tag = match.group(0)
    full = re.search(r'\bdata-poster="([^"?]+)', tag) or re.search(r'(?<![-\w])poster="([^"?]+)', tag)
    if not full or not os.path.isfile(full.group(1)):
        return tag
    path = full.group(1)
    with Image.open(path) as im:
        if im.width < POSTER_MIN_WIDTH or os.path.getsize(path) < POSTER_MIN_BYTES:
            return tag
        small = os.path.splitext(path)[0] + "-800w.jpg"
        if not os.path.isfile(small) and not CHECK:
            pic = im.convert("RGB").resize((800, round(im.height * 800 / im.width)), Image.LANCZOS)
            pic.save(small, "JPEG", quality=68, progressive=True, optimize=True, icc_profile=im.info.get("icc_profile"))
    posters[path] = small
    new = re.sub(r'\s(?:data-)?poster="[^"]*"', "", tag)
    new = re.sub(r"\s*/?>$", "", new) + ' poster="%s" data-poster="%s">' % (small, path)
    if new != tag:
        changed += 1
    return new


POSTER_MIN_WIDTH, POSTER_MIN_BYTES = 1000, 150_000
posters = {}
changed = 0
for page in PAGES:
    html = open(page + ".html", encoding="utf-8").read()
    seen = {}

    def one(match):
        global changed
        tag = match.group(0)
        src = re.search(r'\bsrc="([^"?]+)', tag)
        alt = re.search(r'\balt="([^"]*)"', tag)
        if not src:
            return tag
        path = src.group(1)
        pair = path + "|" + (alt.group(1) if alt else "")
        seen[pair] = seen.get(pair, 0) + 1
        if not re.search(r"\.(jpe?g|png)$", path, re.I) or not os.path.isfile(path):
            return tag
        if path.startswith(SKIP):
            return re.sub(r'\s(?:srcset|sizes)="[^"]*"', "", tag)
        if os.path.getsize(path) < MIN_BYTES:
            return tag
        with Image.open(path) as im:
            if im.width < MIN_WIDTH:
                return tag
        files = copies(path)
        if len(files) < 2:
            return tag
        import html as h
        key = h.unescape(pair) + "|" + str(seen[pair])
        tag = re.sub(r'\s(?:srcset|sizes)="[^"]*"', "", tag)
        new = tag.replace(" src=", ' sizes="%s" src=' % sizes(page, key), 1)
        new = re.sub(r"\s*/?>$", "", new) + ' srcset="%s"/>' % ", ".join(f"{f} {w}w" for f, w in files)
        if new != match.group(0):
            changed += 1
        return new

    out = re.sub(r"<img\b[^>]*>", one, html)
    out = re.sub(r"<video\b[^>]*>", poster, out)
    if out != html and not CHECK:
        open(page + ".html", "w", encoding="utf-8").write(out)

small = sum(os.path.getsize(f) for files in made.values() for f, _ in files[:-1] if os.path.isfile(f))
if posters:
    kb = sum(os.path.getsize(f) for f in posters.values() if os.path.isfile(f)) // 1024
    print(f"{len(posters)} film stills, 800 px copies ({kb} KB in all)")
print(f"{len(made)} photographs, {sum(len(f) - 1 for f in made.values())} smaller copies ({small // 1024} KB), {changed} tags {'would change' if CHECK else 'changed'}")
