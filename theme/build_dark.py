#!/usr/bin/env python3
"""Generate theme/dark.css from the site's light stylesheets.

Every declaration that names a colour is repeated under :root[data-theme="dark"]
with the colour's OKLCH lightness flipped (hue and chroma kept), so dark mode
follows the light design without a second hand-kept stylesheet.

Run after changing any stylesheet:  python3 theme/build_dark.py
Needs tinycss2 (pip install tinycss2).
"""
import math, re, sys
from pathlib import Path
import tinycss2

ROOT = Path(__file__).resolve().parent.parent
SHEETS = ["styles.css", "home.css", "page-rail.css", "overview.css", "development.css", "docs.css",
          "library.css", "electronics.css", "fabrication.css", "vision.css", "field.css",
          "simulation-results.css", "pickup-replay.css", "field-replay/replay.css", "scenes.css", "site.css"]  # load order: site.css is last on every page
PROPS = re.compile(r"^(--.*|color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline)(-start|-end)?)?(-color)?|"
                   r"outline(-color)?|fill|stroke|caret-color|text-decoration(-color)?|column-rule(-color)?|accent-color|"
                   r"scrollbar-color|text-emphasis-color)$")
NAMED = {"white": (255, 255, 255), "black": (0, 0, 0)}
HEX = re.compile(r"#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b")
FUNC = re.compile(r"rgba?\(([^)]*)\)")
WORD = re.compile(r"(?<![-\w#])(white|black)(?![-\w])")


def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def gam(c):
    c = max(0.0, min(1.0, c))
    return 255 * (12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055)


def to_oklab(r, g, b):
    r, g, b = lin(r), lin(g), lin(b)
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def from_oklab(L, a, b):
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    return (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)


# light-theme lightness -> dark-theme lightness (OKLCH L), piecewise linear
# Headings (darkest ink) become the brightest text and body copy a step dimmer, so the hierarchy reads as in day mode.
CURVE = [(0.0, 0.98), (0.3, 0.955), (0.4, 0.86), (0.5, 0.76), (0.6, 0.62), (0.8, 0.36), (0.9, 0.255), (0.95, 0.215), (1.0, 0.18)]


def curve(L):
    L = max(0.0, min(1.0, L))
    for (x0, y0), (x1, y1) in zip(CURVE, CURVE[1:]):
        if L <= x1:
            return y0 + (y1 - y0) * (L - x0) / (x1 - x0)
    return CURVE[-1][1]


ORIG_VARS = {}

# Dark surfaces (players, consoles, video frames) stay as they are in both themes.
KEEP = re.compile(r"video|player|film-play|pilot-|pickup-|playback|signals|console|viewport|transport|screen|exhibit-photo|"
                  r"wiring-root|original-pixels|crossing|rc-tip|view-labels|view-names|map-head|photo-key|"
                  r"truth-key|detector-key|film-chapters|r6-live|sim-live")


def flip(r, g, b):
    L, a, bb = to_oklab(r, g, b)
    L2 = curve(L)
    k = 1.0
    for _ in range(30):  # pull chroma in until the colour fits sRGB
        rgb = from_oklab(L2, a * k, bb * k)
        if all(-1e-4 <= c <= 1 + 1e-4 for c in rgb):
            break
        k *= 0.9
    return tuple(round(gam(c)) for c in rgb)


def accent(r, g, b, L2=0.50):
    L, a, bb = to_oklab(r, g, b)
    k = 1.0
    for _ in range(30):
        rgb = from_oklab(L2, a * k, bb * k)
        if all(-1e-4 <= c <= 1 + 1e-4 for c in rgb):
            break
        k *= 0.9
    return tuple(round(gam(c)) for c in rgb)


def fmt(rgb, alpha=None):
    if alpha is None or alpha >= 1:
        return "#%02x%02x%02x" % rgb
    return "rgba(%d,%d,%d,%s)" % (*rgb, ("%.3f" % alpha).rstrip("0").rstrip("."))


TEXT_PROPS = ("color", "caret-color", "text-decoration-color", "-webkit-text-fill-color")
KEEP_VARS = re.compile(r"night|deep|pale|penn-blue")


def map_value(v, prop=""):
    """Flip each colour in v. Light text and dark backgrounds already sit on dark surfaces, so they stay."""
    prop = prop.lower()

    def flip_or_keep(rgb, alpha):
        L = to_oklab(*rgb)[0]
        if prop in TEXT_PROPS and L > 0.72:
            return fmt(tuple(round(c) for c in rgb), alpha)
        if prop.startswith("background") and L < 0.36:
            lab = to_oklab(*rgb)
            if math.hypot(lab[1], lab[2]) > 0.06:  # Penn blue / red fills (buttons, markers, active tabs): lift so they stand out on dark
                return fmt(accent(*rgb), alpha)
            return fmt(tuple(round(c) for c in rgb), alpha)
        if prop.startswith("--") and KEEP_VARS.search(prop):
            return fmt(tuple(round(c) for c in rgb), alpha)
        return fmt(flip(*rgb), alpha)

    def hexrep(m):
        h = m.group(1)
        if len(h) in (3, 4):
            h = "".join(c * 2 for c in h)
        rgb = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
        alpha = int(h[6:8], 16) / 255 if len(h) == 8 else None
        return flip_or_keep(rgb, alpha)

    def funcrep(m):
        parts = [p for p in re.split(r"[\s,/]+", m.group(1).strip()) if p]
        if len(parts) < 3 or any("var(" in p for p in parts):
            return m.group(0)
        try:
            rgb = tuple(float(p[:-1]) * 2.55 if p.endswith("%") else float(p) for p in parts[:3])
            alpha = None
            if len(parts) > 3:
                alpha = float(parts[3][:-1]) / 100 if parts[3].endswith("%") else float(parts[3])
        except ValueError:
            return m.group(0)
        return flip_or_keep(rgb, alpha)

    out = HEX.sub(hexrep, v)
    out = FUNC.sub(funcrep, out)
    out = WORD.sub(lambda m: flip_or_keep(NAMED[m.group(1)], None), out)
    return out


def scope(sel):
    out = []
    for s in sel.split(","):
        s = s.strip()
        if not s:
            continue
        if s.startswith(":root"):
            out.append(':root[data-theme="dark"]' + s[5:])
        elif re.match(r"html\b", s):
            out.append('html[data-theme="dark"]' + s[4:])
        else:
            out.append(':root[data-theme="dark"] ' + s)
    return ",".join(out)


def light_literal(v):
    for m in HEX.finditer(v):
        h = m.group(1)
        h = "".join(c * 2 for c in h) if len(h) < 5 else h
        if to_oklab(*[int(h[i:i + 2], 16) for i in (0, 2, 4)])[0] > 0.72:
            return True
    return bool(re.search(r"(?<![-\w])white\b", v))


URL = re.compile(r"""url\(\s*(['"]?)(?!data:|https?:|/|#)([^'")]+)\1\s*\)""")
BASE = ["../"]  # dark.css sits in theme/, so a sheet's relative url() needs this prefix


def rebase(v):
    return URL.sub(lambda m: "url(%s%s%s%s)" % (m.group(1), BASE[0], m.group(2), m.group(1)), v)


def rules(nodes, depth=0):
    out = []
    for r in nodes:
        if r.type == "qualified-rule":
            sels = [x.strip() for x in tinycss2.serialize(r.prelude).split(",") if x.strip()]
            groups = [(True, [x for x in sels if KEEP.search(x)]), (False, [x for x in sels if not KEEP.search(x)])]
            decls = [d for d in tinycss2.parse_declaration_list(r.content, skip_whitespace=True, skip_comments=True)
                     if d.type == "declaration"]
            light_text = any(d.lower_name in TEXT_PROPS and light_literal(tinycss2.serialize(d.value)) for d in decls)
            for d in decls:
                if d.lower_name.startswith("--") and depth == 0 and len(sels) == 1 and " " not in sels[0]:
                    ORIG_VARS[d.name] = tinycss2.serialize(d.value).strip()
            for keep, group in groups:  # keep: copied unchanged, so the cascade stays as in light mode
                if not group:
                    continue
                body = []
                for d in decls:
                    if not PROPS.match(d.lower_name):
                        continue
                    v = tinycss2.serialize(d.value).strip()
                    nv = v if keep else map_value(v, d.name)
                    m = re.fullmatch(r"var\((--[\w-]+)\)", v)
                    if m and m.group(1) in ORIG_VARS and (keep or (light_text and d.lower_name.startswith("background"))):
                        nv = ORIG_VARS[m.group(1)]
                    # var()-only and unchanged declarations are copied too, so later light rules keep winning in dark mode
                    # (not a custom property that is no colour, such as a length: its copy would outrank the page's media queries)
                    length = d.name.startswith("--") and nv == v and re.search(r"calc\(|\d(px|rem|em|vh|svh|vw|%)", v)
                    if length and not keep:
                        continue
                    if keep or nv != v or "var(" in v or d.lower_name in ("color", "background", "background-color"):
                        nv = rebase(nv)
                        body.append("%s:%s%s" % (d.name, nv, " !important" if d.important else ""))
                if body:
                    out.append("%s{%s}" % (scope(",".join(group)), ";".join(body)))
        elif r.type == "at-rule" and r.lower_at_keyword in ("media", "supports") and r.content is not None:
            inner = rules(tinycss2.parse_rule_list(r.content, skip_whitespace=True, skip_comments=True), depth + 1)
            if inner:
                out.append("@%s %s{%s}" % (r.at_keyword, tinycss2.serialize(r.prelude).strip(), "".join(inner)))
    return out


HAND = """
/* Hand-kept: page defaults, logos and media. */
:root[data-theme="dark"]{color-scheme:dark;}
:root[data-theme="dark"] body{background:#16181d;color:#e4e6ea;}
:root[data-theme="dark"] .r6-mark,:root[data-theme="dark"] img[src*="grasp-wordmark"]{filter:brightness(0) invert(1);}
"""

TAIL = """
/* Hand-kept, last: the current page tab gets a clear blue tint at night. */
:root[data-theme="dark"] .project-nav .main-links > a[aria-current="page"],:root[data-theme="dark"] .robot-tabs a[aria-current="page"]{background:rgba(110,150,240,.24);color:#ffffff;}
:root[data-theme="dark"]{--penn-blue:#3d62a3;}
@media (hover:hover){:root[data-theme="dark"] .project-nav .main-links > a:hover,:root[data-theme="dark"] .robot-tabs a:hover{background:rgba(110,150,240,.13);color:#ffffff;}}
"""


def main():
    for name in SHEETS:  # first pass: learn the light-theme custom properties
        if (ROOT / name).exists():
            rules(tinycss2.parse_stylesheet((ROOT / name).read_text(), skip_whitespace=True, skip_comments=True))
    parts = ["/* Generated by theme/build_dark.py from the light stylesheets. Do not edit by hand. */", HAND.strip()]
    for name in SHEETS:
        p = ROOT / name
        if not p.exists():
            continue
        sheet = tinycss2.parse_stylesheet(p.read_text(), skip_whitespace=True, skip_comments=True)
        BASE[0] = "../" + (str(Path(name).parent) + "/" if "/" in name else "")
        got = rules(sheet)
        if got:
            parts.append("/* %s */" % name)
            parts.extend(got)
    parts.append(TAIL.strip())
    out = ROOT / "theme" / "dark.css"
    out.write_text("\n".join(parts) + "\n")
    print("wrote", out.relative_to(ROOT), out.stat().st_size, "bytes")


if __name__ == "__main__":
    sys.exit(main())
