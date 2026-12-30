#!/usr/bin/env python3
"""Stamp the shared header and the cache hashes into every English page.

    python3 stamp_site.py                 the five-tab header with a second bar (the current design)
    python3 stamp_site.py --tabs seven    the seven-tab header the site had before the redesign
    python3 stamp_site.py --check         change nothing; exit 1 if a page is not as stamped

The header is copied into each page by hand-free stamping, not built in the browser, so the pages
work without script. After a run, rebuild the Chinese pages:  python3 i18n/build_zh.py
"""
import json
import hashlib, os, re, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PAGES = re.search(r"^PAGES = \[(.*?)\]", open(os.path.join(ROOT, "i18n/build_zh.py"), encoding="utf8").read(), re.M).group(1)
PAGES = re.findall(r'"([^"]+)"', PAGES)

# Five tabs. Each has the pages of its second bar; a tab with none has no second bar.
FIVE = [
    ("Overview", "index.html", []),
    ("Robot", "robot.html", [("At a glance", "robot.html"), ("Mechanical", "fabrication.html"), ("Electronics", "electronics.html"),
                             ("Vision", "vision.html"), ("Navigation", "field.html")]),
    ("Results", "real-car.html", [("Real car", "real-car.html"), ("Simulation", "simulation.html"), ("Drive it", "simulation.html#live")]),
    ("Journal", "development.html", []),
    ("Resources", "docs.html", [("Documentation", "docs.html"), ("Source library", "library.html")]),
]
# Pages that belong to a tab without being on its second bar.
ALSO = {"simulation-studies.html": "simulation.html", "docs-archive.html": "docs.html"}

# The header before the redesign.
SEVEN = [("Overview", "index.html"), ("Robot", "robot.html"), ("Simulation", "simulation.html"), ("Real car", "real-car.html"),
         ("Build journal", "development.html"), ("Documentation", "docs.html"), ("Source library", "library.html")]
SEVEN_MOBILE = {"Simulation": "Simulation results"}
SEVEN_ROBOT = [("R6 at a glance", "robot.html"), ("Design and fabrication", "fabrication.html"), ("Electronics and control", "electronics.html"),
               ("Machine vision", "vision.html"), ("Navigation system", "field.html")]
GITHUB = '<a href="https://github.com/zilangchen/affordarium">GitHub ↗</a>'

# Files whose address always carries a hash of their content, besides every address that already has one.
ALWAYS = {"stage.js", "scenes.js", "scenes.css", "scenes-night.css", "theme/dark.css"}


OWN_HEADER = ["sim-live/index.html"]

def link(label, href, current, cls=""):
    return '<a%s href="%s"%s>%s</a>' % (' class="%s"' % cls if cls else "", href, ' aria-current="page"' if current else "", label)


def five(page):
    home = ALSO.get(page, page)
    tab = next(name for name, href, kids in FIVE if href == home or any(h == home for _, h in kids))
    main = "".join(link(name, href, name == tab) for name, href, _ in FIVE)
    mobile = "".join(link(name, href, name == tab) + "".join(link(k, h, h == home, "sub") for k, h in kids) for name, href, kids in FIVE)
    kids = next(kids for name, _, kids in FIVE if name == tab)
    bar = ('<nav class="robot-tabs group-tabs" aria-label="%s pages"><div class="wrap">%s</div></nav>'
           % (tab, "".join(link(k, h, h == home) for k, h in kids))) if kids else ""
    name = next((k for k, h in kids if h == home), tab)   # the page's name, printed in the phone's chapter bar
    return main, "<details><summary>Menu</summary><nav aria-label=\"Mobile project navigation\">\n    %s%s\n  </nav></details>" % (mobile, GITHUB), bar, name


def seven(page):
    robot = [h for _, h in SEVEN_ROBOT]
    tab = "robot.html" if page in robot else ALSO.get(page, page)
    main = "".join(link(name, href, href == tab) for name, href in SEVEN)
    mobile = "".join(link(SEVEN_MOBILE.get(name, name), href, href == tab) for name, href in SEVEN)
    bar = ('<nav class="robot-tabs" aria-label="Robot systems"><div class="wrap">%s</div></nav>'
           % "".join(link(k, h, h == page) for k, h in SEVEN_ROBOT)) if page in robot else ""
    return main, "%s<details><summary>Menu</summary><nav aria-label=\"Mobile project navigation\">\n    %s%s\n  </nav></details>" % (
        link("Docs", "docs.html", page == "docs.html"), mobile, GITHUB), bar, ""


def header(text, page, tabs):
    main, mobile, bar, name = (five if tabs == "five" else seven)(page)
    # On a phone the second bar is not shown, so the chapter bar names the page before the chapter.
    text = re.sub(r'(<div class="rail-mobile">)(?:<span class="rm-page">[^<]*</span>)?(?=<details>)',
                  lambda m: m.group(1) + ('<span class="rm-page">%s</span>' % name if name else ""), text, count=1)
    text, n = re.subn(r'(<nav class="main-links" aria-label="Project navigation">\n    ).*?(\n  </nav>)', lambda m: m.group(1) + main + m.group(2), text, count=1, flags=re.S)
    text, m = re.subn(r'(<div class="mobile-links">).*?(</div>\n</div></header>)', lambda m: m.group(1) + mobile + m.group(2), text, count=1, flags=re.S)
    if n != 1 or m != 1:
        raise SystemExit("%s: the header was not found" % page)
    # The second bar keeps its line if the page has one; a page that gains one gets it right under the header.
    old = re.search(r'^<nav class="robot-tabs[^\n]*</nav>\n', text, re.M)
    if old:
        text = text[:old.start()] + (bar + "\n" if bar else "") + text[old.end():]
    elif bar:
        text, k = re.subn(r'(<script defer src="navigation\.js[^"]*"></script>\n)', lambda m: m.group(1) + bar + "\n", text, count=1)
        if k != 1:
            raise SystemExit("%s: no place for the second bar" % page)
    return text


_hashes = {}
def digest(path):
    if path not in _hashes:
        with open(os.path.join(ROOT, path), "rb") as f:
            _hashes[path] = hashlib.sha256(f.read()).hexdigest()[:12]
    return _hashes[path]


def hashes(text):
    def one(m):
        path = m.group(2)
        if not (m.group(3) or path in ALWAYS) or not os.path.isfile(os.path.join(ROOT, path)):
            return m.group(0)
        return '%s="%s?v=%s"' % (m.group(1), path, digest(path))
    text = re.sub(r'\b(src|href|poster)="([^"?#:]+)(\?v=[0-9a-f]+)?"', one, text)

    # Every local style sheet and script a page loads is stamped, whether or not it had a value before:
    # an unstamped sheet leaves a returning visitor with the old styles after an update.
    return loads(text)


def loads(text, folder=""):
    def loaded(m):
        def each(a):
            path = a.group(2)
            if not path.endswith((".css", ".js")) or not os.path.isfile(os.path.join(ROOT, folder, path)):
                return a.group(0)
            return '%s="%s?v=%s"' % (a.group(1), path, digest(os.path.join(folder, path)))
        return re.sub(r'\b(src|href)="([^"?#:]+)(\?v=[0-9a-f]+)?"', each, m.group(0))
    return re.sub(r'<(?:link\b[^>]*rel="stylesheet"[^>]*|script\b[^>]*)>', loaded, text)


PICTURE = re.compile(r'<a\b([^>]*?)\bhref="([^"?#:]+\.(?:jpe?g|png|webp|gif|svg))(?:\?v=[0-9a-f]+)?"([^>]*)>', re.I)
SIZES = re.compile(r'<script type="application/json" id="picture-sizes">.*?</script>\n?', re.S)


def picture_size(path):
    """Pixel size of a picture file; for a drawing (svg) its drawn size from width and height, else from the viewBox."""
    full = os.path.join(ROOT, path)
    if path.lower().endswith(".svg"):
        head = open(full, encoding="utf8", errors="replace").read(4000)
        tag = re.search(r"<svg\b[^>]*>", head, re.S)
        tag = tag.group(0) if tag else ""
        w, h = re.search(r'\bwidth="([\d.]+)', tag), re.search(r'\bheight="([\d.]+)', tag)
        if w and h:
            return [round(float(w.group(1))), round(float(h.group(1)))]
        box = re.search(r'viewBox="[\d.\-]+[ ,]+[\d.\-]+[ ,]+([\d.]+)[ ,]+([\d.]+)"', tag)
        return [round(float(box.group(1))), round(float(box.group(2)))] if box else None
    from PIL import Image
    with Image.open(full) as im:
        return list(im.size)


def pictures(text):
    """The photo viewer (sections.js) wants each picture's size before the file has loaded, so the layer has the right
    proportions from the first frame. One JSON block per page lists every picture file a link opens (links with the
    download attribute are not the viewer's). A block, not an attribute on each link: some of the links stand inside
    translated sentences, whose keys follow their markup."""
    found = {}
    for m in PICTURE.finditer(text):
        if re.search(r"\bdownload\b", m.group(1) + m.group(3)) or m.group(2) in found:
            continue
        if os.path.isfile(os.path.join(ROOT, m.group(2))):
            size = picture_size(m.group(2))
            if size:
                found[m.group(2)] = size
    text = SIZES.sub("", text)
    if not found or 'src="sections.js' not in text:
        return text
    block = '<script type="application/json" id="picture-sizes">%s</script>\n' % json.dumps(found, separators=(",", ":"), sort_keys=True)
    return text.replace("</main>", block + "</main>", 1)


CAPITALS = re.compile(r"(/\* capitals:start[^\n]*\*/\n).*?(\n/\* capitals:end \*/)", re.S)


def capital_selectors():
    """The selector of every rule in the site's style sheets that sets text-transform:uppercase, for navigation.js.
    That script keeps units in their own case inside capital-letter labels and must know those labels without asking
    the browser for a computed style (see the note there). Rules inside @media and @supports count as well."""
    found = set()

    def rules(css):
        i = 0
        while True:
            start = css.find("{", i)
            if start < 0:
                return
            depth, end = 1, start + 1
            while end < len(css) and depth:
                depth += {"{": 1, "}": -1}.get(css[end], 0)
                end += 1
            head, body = css[i:start].strip(), css[start + 1:end - 1]
            head = head[head.rfind(";") + 1:].strip()   # an @import or @charset line before the rule
            i = end
            if head.startswith("@"):
                if re.match(r"@(media|supports|layer|container)\b", head):
                    rules(body)
                continue
            if not re.search(r"text-transform\s*:\s*uppercase", body):
                continue
            part, depth = "", 0
            for ch in head + ",":
                depth += {"(": 1, "[": 1, ")": -1, "]": -1}.get(ch, 0)
                if ch == "," and depth == 0:
                    part = " ".join(part.split())
                    if part and "::" not in part and not re.search(r":(before|after)\b", part):
                        found.add(part)
                    part = ""
                else:
                    part += ch

    sheets = sorted(f for f in os.listdir(ROOT) if f.endswith(".css"))
    for folder in ("theme", "field-replay"):
        sheets += sorted(os.path.join(folder, f) for f in os.listdir(os.path.join(ROOT, folder)) if f.endswith(".css"))
    for sheet in sheets:
        rules(re.sub(r"/\*.*?\*/", "", open(os.path.join(ROOT, sheet), encoding="utf8").read(), flags=re.S))
    return sorted(found)


def capitals(check):
    """Writes the list into navigation.js (before the pages are stamped, since the stamp follows the file). True if it changed."""
    path = os.path.join(ROOT, "navigation.js")
    before = open(path, encoding="utf8").read()
    if not CAPITALS.search(before):
        raise SystemExit("navigation.js has lost its capitals:start / capitals:end marks")
    line = "const CAPITAL_LABELS = %s;" % json.dumps(capital_selectors(), ensure_ascii=False, separators=(",", ":"))
    after = CAPITALS.sub(lambda m: m.group(1) + line + m.group(2), before, count=1)
    if after != before and not check:
        with open(path, "w", encoding="utf8") as f:
            f.write(after)
    return after != before


def main():
    args = sys.argv[1:]
    tabs = args[args.index("--tabs") + 1] if "--tabs" in args else "five"
    if tabs not in ("five", "seven"):
        raise SystemExit("--tabs takes five or seven")
    check, stale = "--check" in args, []
    if capitals(check):
        stale.append("navigation.js (capital labels)")
    for name in PAGES:
        path = os.path.join(ROOT, name + ".html")
        before = open(path, encoding="utf8").read()
        after = hashes(pictures(header(before, name + ".html", tabs)))
        if after != before:
            stale.append(name + ".html")
            if not check:
                with open(path, "w", encoding="utf8") as f:
                    f.write(after)
    for name in OWN_HEADER:   # pages with their own header: only the sheets and scripts they load are stamped
        path = os.path.join(ROOT, name)
        before = open(path, encoding="utf8").read()
        after = loads(before, os.path.dirname(name))
        if after != before:
            stale.append(name)
            if not check:
                with open(path, "w", encoding="utf8") as f:
                    f.write(after)
    if check:
        if stale:
            print("not as stamped: " + " ".join(stale)); sys.exit(1)
        print("all %d pages are as stamped (%s tabs)" % (len(PAGES), tabs))
    else:
        print("stamped %d of %d pages (%s tabs)" % (len(stale), len(PAGES), tabs))


if __name__ == "__main__":
    main()
