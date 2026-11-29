#!/usr/bin/env python3
"""Outside judge for the motion clips: measures the exported frames (30 fps, Figma's plan limit)
against the plan's sound times. Usage: frame_judge.py <frames root> <plan.json>
Checks: response (first visible change after the trigger, <= 100 ms), sound/motion sync (the sound's
anchor onset vs the frame where the motion's key moment happens, <= one frame = 34 ms), sequence
length (<= 1200 ms), flashes (<= 3 per second, WCAG 2.3.1 general flash), text contrast (>= 4.5:1)."""
import json
import os
import struct
import sys

ROOT, PLAN = sys.argv[1], json.load(open(sys.argv[2]))
FPS = 30.0
FRAME = 1000 / FPS
cache = {}


def load(path):
    if path in cache:
        return cache[path]
    b = open(path, "rb").read()
    off = struct.unpack_from("<I", b, 10)[0]
    w, h = struct.unpack_from("<ii", b, 18)
    bpp = struct.unpack_from("<H", b, 28)[0] // 8
    top = h < 0
    h = abs(h)
    row = ((w * bpp + 3) // 4) * 4

    def px(x, y):
        r = y if top else h - 1 - y
        i = off + r * row + x * bpp
        return b[i + 2], b[i + 1], b[i]

    cache[path] = (w, h, px)
    if len(cache) > 40:
        cache.pop(next(iter(cache)))
    return cache[path]


def frames(clip):
    d = os.path.join(ROOT, clip)
    return sorted(os.path.join(d, f) for f in os.listdir(d) if f.endswith(".bmp"))


def t_of(i):
    return i / FPS


def diff(a, b, roi, step=2):
    _, _, pa = load(a)
    _, _, pb = load(b)
    x0, y0, x1, y1 = roi
    s = n = 0
    for y in range(y0, y1, step):
        for x in range(x0, x1, step):
            p, q = pa(x, y), pb(x, y)
            s += abs(p[0] - q[0]) + abs(p[1] - q[1]) + abs(p[2] - q[2])
            n += 3
    return s / n


def first_change(fs, roi, after, thr=0.6):
    """First frame time (s) after `after` whose ROI differs from the previous frame."""
    for i in range(1, len(fs)):
        if t_of(i) <= after:
            continue
        if diff(fs[i - 1], fs[i], roi) > thr:
            return t_of(i)
    return None


def last_change(fs, roi, start, end, thr=0.6):
    last = None
    for i in range(1, len(fs)):
        if start < t_of(i) <= end and diff(fs[i - 1], fs[i], roi) > thr:
            last = t_of(i)
    return last


def centroid_x(path, roi, color, tol=60):
    _, _, px = load(path)
    x0, y0, x1, y1 = roi
    xs = []
    for y in range(y0, y1):
        for x in range(x0, x1):
            p = px(x, y)
            if sum((p[k] - color[k]) ** 2 for k in range(3)) ** 0.5 < tol:
                xs.append(x)
    return sum(xs) / len(xs) if len(xs) > 20 else None


def arrival(fs, roi, color, start, end, tol_px=1.5):
    """When a moving thing reaches where it ends up: first frame within tol of its final x,
    and when it settles (stays within tol)."""
    pts = [(t_of(i), centroid_x(fs[i], roi, color)) for i in range(len(fs)) if start <= t_of(i) <= end]
    pts = [(t, x) for t, x in pts if x is not None]
    final = pts[-1][1]
    first = next(t for t, x in pts if abs(x - final) <= tol_px)
    settle = next(t for k, (t, x) in enumerate(pts) if all(abs(x2 - final) <= tol_px for _, x2 in pts[k:]))
    return first, settle


def edge_y(path, x_list, color, tol=30, solid=12):
    """Top edge of a full-width coloured card: first row where all sample columns match for
    `solid` rows (a thin green route line across the map is not the card)."""
    w, h, px = load(path)
    match = lambda x, y: sum((px(x, y)[k] - color[k]) ** 2 for k in range(3)) ** 0.5 < tol
    for y in range(0, h - solid):
        if all(match(x, y) and match(x, y + solid) for x in x_list):
            return y
    return None


def rel_lum(c):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4

    r, g, b = map(ch, c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def mean_lum(path, roi, step=4):
    _, _, px = load(path)
    x0, y0, x1, y1 = roi
    v = [rel_lum(px(x, y)) for y in range(y0, y1, step) for x in range(x0, x1, step)]
    return sum(v) / len(v)


def flashes(fs, w, h):
    """WCAG 2.3.1 general flash: pairs of opposing relative-luminance changes of >= 0.1 (darker
    state < 0.8), in any quarter of the screen. Returns the most in any 1 s window."""
    worst = 0
    for q in ((0, 0, w // 2, h // 2), (w // 2, 0, w, h // 2), (0, h // 2, w // 2, h), (w // 2, h // 2, w, h), (0, 0, w, h)):
        lum = [mean_lum(f, q) for f in fs]
        # turning points of changes >= 0.1
        events, ref, direction = [], lum[0], 0
        for i, v in enumerate(lum):
            d = v - ref
            if abs(d) >= 0.1 and min(v, ref) < 0.8:
                s = 1 if d > 0 else -1
                if s != direction:
                    events.append(t_of(i))
                    direction = s
                ref = v
            elif (d > 0) == (direction > 0):
                ref = v if (direction > 0 and v > ref) or (direction < 0 and v < ref) else ref
        pairs = [events[k] for k in range(1, len(events))]
        for t in pairs:
            worst = max(worst, sum(1 for u in pairs if t <= u < t + 1.0) / 2)
    return worst


def text_contrast(path, box, col, pad=8):
    """The label's colour against the surface pixels around it (text and anti-aliasing masked)."""
    _, _, px = load(path)
    c = tuple(int(col[i : i + 2], 16) for i in (1, 3, 5))
    x0, y0, x1, y1 = box
    d = lambda p: sum((p[i] - c[i]) ** 2 for i in range(3)) ** 0.5
    text = {(x, y) for y in range(y0, y1) for x in range(x0, x1) if d(px(x, y)) < 90}
    bg = []
    for y in range(y0 - pad, y1 + pad, 2):
        for x in range(x0 - pad, x1 + pad, 2):
            if any((x + dx, y + dy) in text for dx in (-5, 0, 5) for dy in (-5, 0, 5)):
                continue
            p = px(x, y)
            la, lb = sorted([rel_lum(c), rel_lum(p)], reverse=True)
            bg.append((la + 0.05) / (lb + 0.05))
    bg.sort()
    return bg[len(bg) // 20], len(text)


def contrast_at(path, box, surface):
    """Rendered contrast: the text's core colour (the pixel in the box furthest in luminance from
    the surface) against the surface colour at a point beside the text."""
    _, _, px = load(path)
    bg = px(*surface)
    lb = rel_lum(bg)
    x0, y0, x1, y1 = box
    core = max((px(x, y) for y in range(y0, y1) for x in range(x0, x1)), key=lambda p: abs(rel_lum(p) - lb))
    la, lc = sorted([rel_lum(core), lb], reverse=True)
    return (la + 0.05) / (lc + 0.05)


rows, fails = [], []


def check(name, value, limit, unit="ms", higher_ok=False):
    ok = value >= limit if higher_ok else value <= limit
    rows.append((name, value, limit, unit, ok))
    if not ok:
        fails.append(f"{name}: {value:.1f} {unit} (limit {limit})")


def sync(name, visual_t, sound_t):
    check(f"{name} · sound vs motion", abs(visual_t - sound_t) * 1000, 34)


# ---------------------------------------------------------------- 1 · Tap in
fs = frames("m1")
w, h, _ = load(fs[0])
t = first_change(fs, (17, 774, 385, 830), 0.10)
check("1 Tap in · response to the finger", (t - 0.10) * 1000, 100)
ring_done = last_change(fs, (36, 765, 198, 772), 0.22, 0.46)
sync("1 Tap in · ring closes / 嗶", ring_done, PLAN["1-tap-in"]["tapin"])
end = last_change(fs, (0, 0, w, h), 0.22, 2.0)
check("1 Tap in · whole sequence after release", (end - 0.22) * 1000, 1200)
check("1 Tap in · flashes per second", flashes(fs, w, h), 3, "")
# UI transitions, measured where only that surface moves (first to last changed frame).
for label, roi, a, b in (
    ("sheet leaves", (0, 846, 402, 874), 0.5, 1.2),
    ("banner arrives", (230, 60, 380, 140), 0.6, 1.3),
    ("Dynamic Island opens", (90, 8, 312, 50), 1.0, 1.7),
):
    t0, t1 = first_change(fs, roi, a), last_change(fs, roi, a, b)
    check(f"1 Tap in · transition {label}", (t1 - t0 + 1 / FPS) * 1000, 400)
f_end = fs[-1]
for label, box, col in (
    ("banner title", (32, 86, 330, 106), (24, 140)),
    ("island text", (114, 20, 200, 38), (290, 40)),
):
    v = contrast_at(f_end, box, col)
    check(f"1 Tap in · contrast {label}", v, 4.5, ":1", higher_ok=True)

# ---------------------------------------------------------------- 2a · four vehicles
fs = frames("m2a")
w, h, _ = load(fs[0])
P = PLAN["2a-four-vehicles"]
lanes = [
    ("bus", 150, (15, 123, 63), (0.15, 1.0), (1.05, 2.2), 0.0, 0.0),
    ("mrt", 326, (227, 0, 44), (2.45, 3.3), (3.35, 4.5), 0.0, 0.0),
    ("tra", 502, (29, 78, 158), (4.75, 5.6), (5.65, 6.8), 0.23, 0.38),
    ("hsr", 678, (232, 115, 26), (7.05, 8.1), (8.15, 9.5), 0.30, 0.34),
]
for name, y, col, w1, w2, a_app, a_arr in lanes:
    roi = (16, y + 74, 386, y + 106)
    f1, s1 = arrival(fs, roi, col, *w1)
    f2, s2 = arrival(fs, roi, col, *w2)
    sync(f"2a {name} · reaches 1 stop", f1, P[f"approach_{name}"] + a_app)
    sync(f"2a {name} · reaches your stop", f2, P[f"arrive_{name}"] + a_arr)
    rows.append((f"2a {name} · settles after first reaching (spring overshoot)", (s2 - f2) * 1000, None, "ms", True))
check("2a · flashes per second", flashes(fs, w, h), 3, "")
f_end = fs[-1]
for label, box, col in (
    ("bus plate", (40, 170, 90, 186), (35, 178)),
    ("MRT plate", (40, 346, 106, 362), (35, 354)),
    ("TRA plate", (40, 522, 170, 538), (35, 530)),
    ("HSR plate", (40, 698, 104, 714), (35, 706)),
    ("status 'Here' (bus)", (230, 170, 370, 187), (360, 200)),
):
    v = contrast_at(f_end, box, col)
    check(f"2a · contrast {label}", v, 4.5, ":1", higher_ok=True)

# ---------------------------------------------------------------- 2b · bus wave
fs = frames("m2b")
w, h, _ = load(fs[0])
P = PLAN["2b-bus-wave"]
# The card rises over the strip from ~0.55 s, so the bus is tracked only until then.
f_bus, s_bus = arrival(fs, (17, 528, 390, 543), (15, 123, 63), 0.25, 0.54, tol_px=1.5)
# The card rises over the map: track its top edge (bus green across the whole width).
edges = [(t_of(i), edge_y(fs[i], [60, 195, 330], (15, 123, 63), 30)) for i in range(len(fs)) if 0.4 <= t_of(i) <= 1.4]
first_move = next(t for t, e in edges if e is not None and e < 844)
landed = next(t for t, e in edges if e is not None and e <= 1)
check("2b Bus · card responds to the bus arriving", (first_move - f_bus) * 1000, 100)
sync("2b Bus · bus arrives / first note", f_bus, P["arrive_bus"])
sync("2b Bus · card lands / release note", landed, P["arrive_bus"] + 0.33)
banner = first_change(fs, (16, 54, 374, 139), 2.25)
sync("2b Bus · 'On board' appears / board sound", banner, P["board"])
check("2b · flashes per second", flashes(fs, w, h), 3, "")
check("2b Bus · transition card rises (to first landing)", (landed - first_move + 1 / FPS) * 1000, 400)
t0, t1 = first_change(fs, (0, 300, 390, 340), 2.25), last_change(fs, (0, 300, 390, 340), 2.25, 2.9)
check("2b Bus · transition card leaves on boarding", (t1 - t0 + 1 / FPS) * 1000, 400)
f_card = fs[int(1.6 * FPS)]
for label, box, col in (
    ("route number 182", (110, 120, 280, 330), (40, 440)),
    ("wave it down", (80, 680, 310, 710), (40, 760)),
    ("plate", (130, 498, 262, 528), (120, 494)),
):
    v = contrast_at(f_card, box, col)
    check(f"2b · contrast {label}", v, 4.5, ":1", higher_ok=True)

# ---------------------------------------------------------------- 2c · MRT doors
fs = frames("m2c")
w, h, _ = load(fs[0])
P = PLAN["2c-mrt-doors"]
d0 = first_change(fs, (150, 300, 195, 700), 0.25)
d1 = last_change(fs, (0, 300, 16, 700), 0.25, 0.9)
sync("2c MRT · doors start / first chime", d0, P["arrive_mrt"])
sync("2c MRT · doors fully open / last chime", d1, P["arrive_mrt"] + 0.36)
banner = first_change(fs, (16, 54, 374, 139), 1.55)
v = contrast_at(fs[int(1.0 * FPS)], (24, 200, 200, 240), (300, 215))
check("2c · contrast Board now", v, 4.5, ":1", higher_ok=True)
sync("2c MRT · 'On board' appears / board sound", banner, P["board"])
check("2c · flashes per second", flashes(fs, w, h), 3, "")
check("2c MRT · transition doors open", (d1 - d0 + 1 / FPS) * 1000, 400)

# ---------------------------------------------------------------- 3 · YouBike
fs = frames("m3")
w, h, _ = load(fs[0])
P = PLAN["3-youbike"]
press = first_change(fs, (17, 790, 385, 846), 0.30)
check("3 YouBike · response to the finger", (press - 0.30) * 1000, 100)
latch = first_change(fs, (190, 528, 212, 548), 0.35)
sync("3 YouBike · shackle opens / latch click", latch, P["bike_rent"])
nudge = first_change(fs, (30, 730, 372, 770), 3.1)
sync("3 YouBike · nudge appears / bell", nudge, P["bike_nudge"])
close = first_change(fs, (190, 528, 212, 548), 4.6)
sync("3 YouBike · shackle closes / latch click", close, P["bike_return"])
end = last_change(fs, (0, 0, w, h), 4.6, 6.0)
check("3 YouBike · return sequence after the tap", (end - 4.6) * 1000, 1200)
check("3 · flashes per second", flashes(fs, w, h), 3, "")
f_mid = fs[int(3.6 * FPS)]
for label, box, col in (("timer", (170, 650, 232, 690), (100, 670)), ("nudge text", (40, 732, 360, 768), (30, 740))):
    v = contrast_at(f_mid, box, col)
    check(f"3 · contrast {label}", v, 4.5, ":1", higher_ok=True)

print(f"{'check':58} {'measured':>9}  {'limit':>6}")
for name, v, lim, unit, ok in rows:
    lim_s = "" if lim is None else f"{lim}"
    print(f"{name:58} {v:8.1f}{unit:<3} {lim_s:>6}  {'' if lim is None else ('ok' if ok else 'FAIL')}")
print("\nPASS" if not fails else "\nFAIL:\n  " + "\n  ".join(fails))
