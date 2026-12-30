#!/usr/bin/env python3
"""Build the Chinese pages (<page>.zh.html) from the English pages.

The English HTML is the source of truth. Every run splits each page into text
segments (a block element's inner HTML, a stray text node, or a translatable
attribute), looks each one up in i18n/zh.json and writes <page>.zh.html next to
the English page, so every relative asset path keeps working.

    python3 i18n/build_zh.py            # build all pages, list what is missing
    python3 i18n/build_zh.py --missing  # also write i18n/missing.tsv (id, page, English)
    python3 i18n/build_zh.py --merge new.tsv  # add id<TAB>Chinese lines to zh.json

A segment without a translation stays in English, so an English edit never
breaks the Chinese page; it only shows up in the missing list.
"""
import hashlib, json, os, re, sys
from bs4 import BeautifulSoup, NavigableString, Comment, Doctype

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ["index", "robot", "simulation", "development", "docs", "fabrication", "electronics", "vision", "field", "library", "real-car", "simulation-studies", "docs-archive"]
SKIP = {"script", "style", "svg", "code", "pre", "kbd", "samp", "math", "template", "textarea"}
INLINE = {"a", "span", "strong", "em", "b", "i", "code", "time", "abbr", "small", "sup", "sub", "br", "kbd", "mark",
          "q", "s", "u", "img", "wbr", "var", "cite", "dfn", "bdi", "data", "label", "output", "samp"}
ATTRS = ("alt", "aria-label", "title", "placeholder")
LETTER = re.compile(r"[A-Za-z]")


def norm(s):
    return re.sub(r"\s+", " ", s).strip()


def kid(key):
    return hashlib.sha1(key.encode("utf8")).hexdigest()[:10]


def has_block(el):
    return any(getattr(d, "name", None) and d.name not in INLINE for d in el.descendants)


def segments(soup):
    """Yield (kind, node, key) for everything translatable."""
    def visit(el):
        if el.name in SKIP or el.get("translate") == "no" or "notranslate" in (el.get("class") or []):
            return
        for a in ATTRS:
            v = el.get(a)
            if isinstance(v, str) and LETTER.search(v):
                yield ("attr:" + a, el, norm(v))
        if el.name == "meta" and el.get("name") == "description":
            yield ("attr:content", el, norm(el["content"]))
        direct_text = any(isinstance(c, NavigableString) and not isinstance(c, Comment) and c.strip() for c in el.children)
        many = len([c for c in el.children if getattr(c, "name", None)]) > 1
        if not has_block(el) and el.name not in ("html", "head", "body") and (direct_text or not many):
            inner = el.decode_contents()
            if LETTER.search(el.get_text()) and not any(getattr(d, "name", None) in SKIP for d in el.descendants):
                yield ("html", el, norm(inner))
                for d in el.find_all(True):
                    for a in ATTRS:
                        v = d.get(a)
                        if isinstance(v, str) and LETTER.search(v):
                            yield ("attr:" + a, d, norm(v))
                return
        for c in list(el.children):
            if isinstance(c, (Comment, Doctype)):
                continue
            if isinstance(c, NavigableString):
                if LETTER.search(c) and el.name not in SKIP:
                    yield ("text", c, norm(c))
            elif c.name:
                yield from visit(c)
    yield from visit(soup)


def page_links(html, zh):
    """Point links between site pages at the other language."""
    pages = "|".join(PAGES)
    if zh:
        html = re.sub(r'href="(%s)\.html([?#][^"]*)?"' % pages, lambda m: 'href="%s.zh.html%s"' % (m.group(1), m.group(2) or ""), html)
        # The language switch and the alternate links keep pointing at English.
        html = re.sub(r'(data-lang="en"[^>]*?href=")(\w+)\.zh\.html', r'\1\2.html', html)
    return html


def build(name, table, missing):
    src = os.path.join(ROOT, name + ".html")
    raw = open(src, encoding="utf8").read()
    soup = BeautifulSoup(raw, "html.parser")
    for kind, node, key in list(segments(soup)):
        zh = table.get(kid(key))
        if zh is None:
            missing.setdefault(kid(key), (name, key))
            continue
        if kind == "html":
            node.clear()
            for c in list(BeautifulSoup(zh, "html.parser").contents):
                node.append(c)
        elif kind == "text":
            lead = " " if node[:1].isspace() else ""
            trail = " " if node[-1:].isspace() else ""
            node.replace_with(NavigableString(lead + zh + trail))
        else:
            node[kind[5:]] = zh
    html = soup.find("html")
    html["lang"] = "zh-CN"
    for switch in soup.select(".lang-switch"):
        switch["data-lang-current"] = "zh"
        for a in switch.select("a[data-lang]"):
            if a["data-lang"] == "zh":
                a["aria-current"] = "true"
            elif a.has_attr("aria-current"):
                del a["aria-current"]
    # Run-time text from page scripts: translated in the browser by i18n/live.zh.js (built by i18n/build_live.py).
    live = os.path.join(ROOT, "i18n", "live.zh.js")
    if os.path.exists(live) and soup.body is not None:
        tag = soup.new_tag("script", src="i18n/live.zh.js?v=" + hashlib.sha256(open(live, "rb").read()).hexdigest()[:12])
        tag["defer"] = ""
        soup.body.append(tag)
    out = str(soup)
    out = page_links(out, True)
    dest = os.path.join(ROOT, name + ".zh.html")
    open(dest, "w", encoding="utf8").write(out)


def merge(paths):
    """Fold id<TAB>Chinese lines into zh.json."""
    path = os.path.join(ROOT, "i18n", "zh.json")
    table = json.load(open(path, encoding="utf8"))
    for p in paths:
        for line in open(p, encoding="utf8"):
            line = line.rstrip("\n")
            if line.strip():
                k, v = line.split("\t", 1)
                table[k] = v
    json.dump(table, open(path, "w", encoding="utf8"), ensure_ascii=False, indent=0, sort_keys=True)


def main():
    if "--merge" in sys.argv:
        merge(sys.argv[sys.argv.index("--merge") + 1:])
        return
    table = json.load(open(os.path.join(ROOT, "i18n", "zh.json"), encoding="utf8"))
    missing = {}
    for name in PAGES:
        build(name, table, missing)
    by_page = {}
    for k, (p, _) in missing.items():
        by_page[p] = by_page.get(p, 0) + 1
    print("untranslated segments:", len(missing), by_page)
    if "--missing" in sys.argv:
        with open(os.path.join(ROOT, "i18n", "missing.tsv"), "w", encoding="utf8") as f:
            for k, (p, en) in missing.items():
                f.write("%s\t%s\t%s\n" % (k, p, en))


if __name__ == "__main__":
    main()
