"""Man of Steel logo — "Bent Bar": a barbell bent into an M.

Run:  python3 design/logo/build.py
Writes every master SVG into design/logo/svg/ and the files the app serves into public/brand/.

Everything is drawn here as geometry: the symbol, and the lettering (custom monoline
capitals in the same stroke as the bar — no font is used, so nothing needs licensing).
"""

import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "svg"
PUBLIC = HERE.parent.parent / "public" / "brand"

GOLD = "#D8AD51"  # from the gym's website (--gold)
BLACK = "#090909"  # from the gym's website (--black)
WHITE = "#FFFFFF"

# ── Symbol ──────────────────────────────────────────────────────────────────
# 256 grid. The bar is one 24-unit stroke with round joins; plates are rounded
# rectangles centred on the bar line. Optical centre sits slightly above 128.
BAR_Y = 163
SYMBOL = {
    "bar": f"M46 {BAR_Y}h26V49l56 76 56-76v{BAR_Y - 49}h26",
    "bar_w": 24,
    "plates": [(14, BAR_Y - 44, 24, 88, 8), (40, BAR_Y - 28, 15, 56, 5), (218, BAR_Y - 44, 24, 88, 8), (201, BAR_Y - 28, 15, 56, 5)],
}
# Small-size cut (favicon, ≤ 32 px): heavier bar, one plate a side, shorter M.
SYMBOL_SMALL = {
    "bar": "M50 166h22V58l56 72 56-72v108h22",
    "bar_w": 32,
    "plates": [(12, 112, 34, 108, 10), (210, 112, 34, 108, 10)],
}


def symbol_body(s: dict, color: str) -> str:
    plates = "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"/>' for x, y, w, h, r in s["plates"])
    return (
        f'<g fill="{color}">'
        f'<path d="{s["bar"]}" fill="none" stroke="{color}" stroke-width="{s["bar_w"]}" stroke-linejoin="round"/>'
        f"{plates}</g>"
    )


# ── Lettering ───────────────────────────────────────────────────────────────
# Monoline capitals on a 100-unit cap height, drawn on the stroke's centre line.
# Round letters overshoot by 1 unit top and bottom.


def arc_pt(cx, cy, rx, ry, deg):
    a = math.radians(deg)
    return cx + rx * math.cos(a), cy + ry * math.sin(a)


def f(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


def _c_shape(open_deg=42, bar=False):
    cx, cy, rx, ry = 38, 50, 38, 51
    x1, y1 = arc_pt(cx, cy, rx, ry, -open_deg)
    end = 8 if bar else open_deg
    x2, y2 = arc_pt(cx, cy, rx, ry, end)
    d = f"M{f(x1)} {f(y1)}A{rx} {ry} 0 1 0 {f(x2)} {f(y2)}"
    if bar:
        d += "H44"
    return d


def _s_shape():
    tx, ty, trx, try_ = 33, 24, 33, 24
    bx, by, brx, bry = 33, 74, 33, 26
    x1, y1 = arc_pt(tx, ty, trx, try_, -35)
    x2, y2 = arc_pt(bx, by, brx, bry, 145)
    return f"M{f(x1)} {f(y1)}A{trx} {try_} 0 1 0 {tx} {ty + try_}A{brx} {bry} 0 1 1 {f(x2)} {f(y2)}"


GLYPHS = {  # letter: (advance width of the centre line, path)
    "M": (70, "M0 100V0L35 52L70 0V100"),
    "A": (74, "M0 100L37 0L74 100M14 64H60"),
    "N": (66, "M0 100V0L66 100V0"),
    "O": (76, "M38 -1A38 51 0 1 1 38 101A38 51 0 1 1 38 -1Z"),
    "F": (58, "M58 0H0V100M0 48H48"),
    "S": (66, _s_shape()),
    "T": (70, "M0 0H70M35 0V100"),
    "E": (60, "M60 0H0V100H60M0 50H50"),
    "L": (56, "M0 0V100H56"),
    "G": (76, _c_shape(42, bar=True)),
    "Y": (72, "M0 0L36 52L72 0M36 52V100"),
    "C": (72, _c_shape(42)),
    "I": (0, "M0 0V100"),
    "B": (65, "M0 100V0H34A23 23 0 0 1 34 46H0M0 46H38A27 27 0 0 1 38 100H0"),
    "R": (63, "M0 100V0H38A25 25 0 0 1 38 50H0M30 50L63 100"),
}


def word(text: str, x: float, y: float, cap: float, stroke: float, gap: float, space: float, color: str) -> tuple[str, float]:
    """Set `text` with its cap top-left at (x, y). Returns (svg, right edge of the ink)."""
    s = cap / 100
    parts, cur = [], 0.0
    for ch in text:
        if ch == " ":
            cur += space
            continue
        if ch == "·":
            parts.append(f'<circle cx="{f(x + (cur + stroke / 2) * s)}" cy="{f(y + 50 * s)}" r="{f(stroke * 0.62 * s)}" fill="{color}"/>')
            cur += stroke + gap
            continue
        w, d = GLYPHS[ch]
        parts.append(f'<path transform="translate({f(x + cur * s)} {f(y)}) scale({s:g})" d="{d}"/>')
        cur += w + gap
    cur -= gap
    g = f'<g fill="none" stroke="{color}" stroke-width="{stroke}" stroke-linejoin="round" stroke-linecap="butt">{"".join(p for p in parts if p.startswith("<path"))}</g>'
    dots = "".join(p for p in parts if p.startswith("<circle"))
    return g + dots, x + cur * s + stroke * s / 2


MAIN = dict(stroke=27, gap=40, space=50)
SUB_STROKE = 30


def wordmark(x, y, main_cap, color, sub=True):
    """MAN OF STEEL over GYM · COIMBATORE. Returns (svg, width, height)."""
    a, right_a = word("MAN OF STEEL", x, y, main_cap, color=color, **MAIN)
    if not sub:
        return a, right_a - x, main_cap
    sub_cap = main_cap * 0.3
    sy = y + main_cap + main_cap * 0.34
    # track the sub-line out to exactly the main line's width
    text = "GYM · COIMBATORE"
    base, _ = 0.0, None
    glyphs = [c for c in text if c != " "]
    for c in glyphs:
        base += SUB_STROKE if c == "·" else GLYPHS[c][0]
    spaces = text.count(" ")
    target = (right_a - x) / (sub_cap / 100) - SUB_STROKE  # centre-line width to fill
    # one word space = 1.6 letter gaps
    gap = (target - base) / ((len(glyphs) - 1) + spaces * 1.6 - spaces)
    b, right_b = word(text, x + SUB_STROKE * sub_cap / 200, sy, sub_cap, stroke=SUB_STROKE, gap=gap, space=gap * 1.6 - gap, color=color)
    return a + b, max(right_a, right_b) - x, sy + sub_cap - y


# ── Files ───────────────────────────────────────────────────────────────────


def svg(w, h, body, title="Man of Steel", bg=None, vx=0, vy=0):
    w, h = f(w), f(h)
    rect = f'<rect x="{vx}" y="{vy}" width="{w}" height="{h}" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vx} {vy} {w} {h}" role="img"><title>{title}</title>{rect}{body}</svg>\n'


def build():
    OUT.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    files = {}
    colorways = {"black": BLACK, "gold": GOLD, "white": WHITE}

    for name, col in colorways.items():
        files[f"symbol-{name}.svg"] = svg(256, 256, symbol_body(SYMBOL, col), "Man of Steel")
        files[f"symbol-small-{name}.svg"] = svg(256, 256, symbol_body(SYMBOL_SMALL, col), "Man of Steel")

        # horizontal: symbol | wordmark (wordmark block centred on the symbol's optical centre)
        cap = 74
        wm, ww, wh = wordmark(0, 0, cap, col)
        top = 124 - wh / 2
        wm, ww, wh = wordmark(292, top, cap, col)
        files[f"horizontal-{name}.svg"] = svg(292 + ww + 14, 256, symbol_body(SYMBOL, col) + wm)

        # stacked: symbol above, wordmark centred below
        wm0, ww, wh = wordmark(0, 0, cap, col)
        k = 1.45  # the symbol leads in the stacked lockup
        width = max(ww, 256 * k) + 40
        sx = (width - 256 * k) / 2
        top = 32 * k  # symbol ink starts ~32 units down its canvas
        wm, _, _ = wordmark((width - ww) / 2, 207 * k - top + 48, cap, col)
        body = f'<g transform="translate({f(sx)} {f(-top + 10)}) scale({k})">{symbol_body(SYMBOL, col)}</g>' + wm
        files[f"stacked-{name}.svg"] = svg(width, 207 * k - top + 48 + wh + 20, body)

        # wordmark only
        wm, ww, wh = wordmark(10, 10, cap, col)
        files[f"wordmark-{name}.svg"] = svg(ww + 20, wh + 20, wm)

    # gold on black — the primary presentation (signage, social, app icon)
    files["symbol-gold-on-black.svg"] = svg(256, 256, symbol_body(SYMBOL, GOLD), bg=BLACK)
    cap = 74
    wm0, ww, wh = wordmark(0, 0, cap, GOLD)
    k = 1.45
    width = max(ww, 256 * k) + 160
    top = 32 * k
    wm, _, _ = wordmark((width - ww) / 2, 207 * k - top + 80 + 48, cap, GOLD)
    body = f'<g transform="translate({f((width - 256 * k) / 2)} {f(-top + 80)}) scale({k})">{symbol_body(SYMBOL, GOLD)}</g>' + wm
    files["stacked-gold-on-black.svg"] = svg(width, 207 * k - top + 80 + 48 + wh + 80, body, bg=BLACK)

    for n, content in files.items():
        (OUT / n).write_text(content)

    # what the app serves
    for n in ("symbol-gold.svg", "symbol-black.svg", "symbol-white.svg", "horizontal-gold.svg", "horizontal-black.svg", "horizontal-white.svg", "stacked-gold-on-black.svg"):
        (PUBLIC / f"man-of-steel-{n}").write_text(files[n])
    print(f"wrote {len(files)} masters to {OUT.relative_to(HERE.parent.parent)} and the app set to public/brand/")


if __name__ == "__main__":
    build()
