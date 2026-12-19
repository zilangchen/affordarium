#!/usr/bin/env python3
"""Build the site search index from the pages.

Writes search/index.en.json (from <page>.html) and search/index.zh.json (from
<page>.zh.html). One entry per part of a page that has an id and its own
heading. Run after i18n/build_zh.py; i18n/check_sync.py runs it too.
"""
import json, os, re
from bs4 import BeautifulSoup

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ["index", "robot", "fabrication", "electronics", "vision", "field",
         "simulation", "simulation-studies", "real-car", "development", "docs", "docs-archive", "library"]
HEAD = ["h1", "h2", "h3"]
TEXT_CAP = 700


def clean(t):
    return re.sub(r"\s+", " ", t or "").strip()


def owner(tag):
    """Nearest ancestor (or self) that carries an id."""
    while tag is not None and not tag.get("id"):
        tag = tag.parent
    return tag


def page_entries(page, suffix):
    path = os.path.join(ROOT, page + suffix + ".html")
    soup = BeautifulSoup(open(path, encoding="utf8"), "html.parser")
    main = soup.find("main") or soup.body
    for bad in main.select("script, style, svg, nav, .photo-missing, .rail-nav, .reading-nav, .mobile-progress, .rail-mobile"):
        bad.decompose()
    h1 = soup.find("h1")
    title = clean(h1.get_text()) if h1 else page
    if page == "index":
        title = "概览" if suffix else "Overview"
    url = page + suffix + ".html"
    out, seen = [], set()
    for head in main.find_all(HEAD + ["summary"]):
        heading = clean(head.get_text(" "))
        if not heading or len(heading) > 120:
            continue
        anchor = head.get("id") or (owner(head.parent) or {}).get("id")
        if not anchor:
            continue
        box = head.parent
        for _ in range(3):
            if len(clean(box.get_text(" "))) - len(heading) >= 60 or box.get("id") or box.parent is None:
                break
            box = box.parent
        text = clean(box.get_text(" ")).replace(heading, "", 1).strip()
        key = (anchor, heading)
        if key in seen:
            continue
        seen.add(key)
        out.append({"u": url + "#" + anchor, "p": title, "h": heading, "t": text[:TEXT_CAP]})
    out.insert(0, {"u": url, "p": title, "h": title,
                   "t": clean((soup.find("meta", attrs={"name": "description"}) or {}).get("content", ""))[:TEXT_CAP]})
    return out


def main():
    for lang, suffix in (("en", ""), ("zh", ".zh")):
        entries = []
        for page in PAGES:
            entries += page_entries(page, suffix)
        dest = os.path.join(ROOT, "search", f"index.{lang}.json")
        with open(dest, "w", encoding="utf8") as f:
            json.dump(entries, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")
        print(f"{lang}: {len(entries)} entries, {os.path.getsize(dest)//1024} KB")


if __name__ == "__main__":
    main()
