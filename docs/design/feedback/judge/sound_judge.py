#!/usr/bin/env python3
"""Outside judge for the feedback sounds: reads the WAV and AHAP files from disk and measures.
Knows nothing about how they were made. Usage: sound_judge.py <feedback dir>"""
import cmath
import json
import math
import os
import struct
import sys
import wave

D = sys.argv[1]
SR = 48000


def load(p):
    with wave.open(p) as w:
        assert w.getframerate() == SR and w.getsampwidth() == 2 and w.getnchannels() == 1
        raw = w.readframes(w.getnframes())
    return [v / 32768 for v in struct.unpack(f"<{len(raw) // 2}h", raw)]


def biquad(x, b, a):
    y, x1, x2, y1, y2 = [], 0.0, 0.0, 0.0, 0.0
    for v in x:
        o = b[0] * v + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2
        x2, x1, y2, y1 = x1, v, y1, o
        y.append(o)
    return y


def lufs_m_max(x):
    k = biquad(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585])
    k = biquad(k, [1.0, -2.0, 1.0], [1, -1.99004745483398, 0.99007225036621])
    win, hop = int(0.4 * SR), int(0.01 * SR)
    pre = [0.0]
    for v in k + [0.0] * win:
        pre.append(pre[-1] + v * v)
    best = max((pre[s + win] - pre[s]) / win for s in range(0, len(k), hop))
    return -0.691 + 10 * math.log10(best)


def fft(a):
    n = len(a)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j |= bit
        if i < j:
            a[i], a[j] = a[j], a[i]
    size = 2
    while size <= n:
        wl = cmath.exp(-2j * math.pi / size)
        half = size // 2
        for s in range(0, n, size):
            w = 1 + 0j
            for k in range(half):
                u, v = a[s + k], a[s + k + half] * w
                a[s + k], a[s + k + half] = u + v, u - v
                w *= wl
        size *= 2
    return a


def spectrum(x):
    n = 1
    while n < len(x):
        n *= 2
    hann = [0.5 - 0.5 * math.cos(2 * math.pi * i / (len(x) - 1)) for i in range(len(x))]
    a = [complex(x[i] * hann[i], 0) for i in range(len(x))] + [0j] * (n - len(x))
    f = fft(a)
    return [(i * SR / n, abs(f[i]) ** 2) for i in range(1, n // 2)]


def env_frames(x, hop_ms=2):
    hop = int(SR * hop_ms / 1000)
    return [math.sqrt(sum(v * v for v in x[i : i + hop]) / hop) for i in range(0, len(x) - hop, hop)], hop_ms


def onsets(x):
    """Times (ms) where the level jumps 3 dB or more above the last 6 ms: a new strike."""
    e, hop_ms = env_frames(x)
    pad = 10
    e = [0.0] * pad + e
    top = max(e)
    out, last = [], -1e9
    for i in range(pad, len(e)):
        recent = max(e[i - 3 : i])
        t = (i - pad) * hop_ms
        if e[i] > 0.05 * top and e[i] >= 1.41 * recent and t - last > 40:
            j = i  # walk back to where the rise starts (at most 10 ms)
            while j > i - 5 and e[j - 1] < e[j] and e[j - 1] > 0.3 * recent:
                j -= 1
            out.append(max(0, (j - pad) * hop_ms))
            last = t
    return out


def eff_duration_ms(x, db=-30):
    e, hop_ms = env_frames(x)
    top = max(e)
    lim = top * 10 ** (db / 20)
    last = max(i for i, v in enumerate(e) if v >= lim)
    return last * hop_ms


def ahap_events(p):
    """Transient times (ms), and continuous events as (start ms, dur ms, rising?)."""
    pat = json.load(open(p))["Pattern"]
    ts, cont, curves = [], [], {}
    for item in pat:
        if "ParameterCurve" in item:
            c = item["ParameterCurve"]
            pts = c["ParameterCurveControlPoints"]
            curves[round(c["Time"] * 1000)] = pts[-1]["ParameterValue"] > pts[0]["ParameterValue"]
        ev = item.get("Event")
        if ev and ev["EventType"] == "HapticTransient":
            ts.append(round(ev["Time"] * 1000))
        elif ev and ev["EventType"] == "HapticContinuous":
            cont.append((round(ev["Time"] * 1000), round(ev["EventDuration"] * 1000)))
    return sorted(set(ts)), [(t, d, curves.get(t, True)) for t, d in cont]


def frame_flatness_max(x, n=2048):
    """The noisiest moment: spectral flatness (200 Hz - 8 kHz) of the loudest-enough 43 ms frames."""
    frames = [x[i : i + n] for i in range(0, len(x) - n, n // 2)]
    energies = [sum(v * v for v in f) for f in frames]
    top = max(energies)
    best = 0.0
    for f, e in zip(frames, energies):
        if e < 0.1 * top:
            continue
        a = [complex(f[i] * (0.5 - 0.5 * math.cos(2 * math.pi * i / (n - 1))), 0) for i in range(n)]
        spec = fft(a)
        pw = [abs(spec[i]) ** 2 + 1e-18 for i in range(1, n // 2) if 200 <= i * SR / n <= 8000]
        best = max(best, math.exp(sum(math.log(v) for v in pw) / len(pw)) / (sum(pw) / len(pw)))
    return best


names = sorted(f[:-4] for f in os.listdir(os.path.join(D, "sounds")) if f.endswith(".wav"))
rows = {}
for n in names:
    x = load(os.path.join(D, "sounds", f"{n}.wav"))
    peak = 20 * math.log10(max(abs(v) for v in x))
    L = lufs_m_max(x)
    sp = spectrum(x)
    tot = sum(p for f, p in sp if 50 <= f <= 20000)
    band = sum(p for f, p in sp if 1000 <= f <= 5000) / tot
    cen = sum(f * p for f, p in sp if 50 <= f <= 20000) / tot
    flat = frame_flatness_max(x)
    on = onsets(x)
    hap, cont = ahap_events(os.path.join(D, "haptics", f"{n}.ahap"))
    sync = max([min(abs(h - o) for o in on) for h in hap] or [0])
    # A continuous haptic must swell with the sound: rising ramp -> the sound peaks late in it.
    e, hop_ms = env_frames(x)
    swell_ok = []
    for t0, dur, rising in cont:
        seg = e[t0 // hop_ms : (t0 + dur) // hop_ms]
        where = seg.index(max(seg)) / max(1, len(seg) - 1)
        swell_ok.append((t0, dur, "rise" if rising else "fall", round(where, 2), where >= 0.6 if rising else where <= 0.4))
    rows[n] = dict(peak=peak, lufs=L, band=band, centroid=cen, flat=flat, onsets=on, haptics=hap, cont=swell_ok, sync=sync, eff=eff_duration_ms(x), dur=len(x) / SR * 1000)

# The product spec: which class each sound is, and its class budget (loudness tier and audible ms).
CLASS = {n: "alert" for n in ["approach_bus", "arrive_bus", "approach_mrt", "arrive_mrt", "approach_tra", "arrive_tra", "approach_hsr", "arrive_hsr", "bike_nudge"]}
CLASS.update({"bike_rent": "milestone", "bike_return": "milestone", "arrived": "milestone", "tapin": "confirm", "board": "confirm", "missed": "confirm"})
LIMIT_MS = {"alert": 1200, "milestone": 1200, "confirm": 600}
tiers = {"alert": [], "milestone": [], "confirm": []}
print(f"{'sound':13} {'class':9} {'peak':>6} {'LUFS-M':>7} {'1-5kHz':>7} {'centroid':>8} {'flat':>5} {'eff ms':>6} {'sync ms':>7}  onsets ms / haptics ms")
fails = []
for n, r in rows.items():
    tier = CLASS[n]
    tiers[tier].append(r["lufs"])
    print(f"{n:13} {tier:9} {r['peak']:6.1f} {r['lufs']:7.1f} {r['band'] * 100:6.0f}% {r['centroid']:8.0f} {r['flat']:5.2f} {r['eff']:6.0f} {r['sync']:7.0f}  {r['onsets']} / {r['haptics']} {r['cont'] or ''}")
    for t0, dur, kind, where, ok in r["cont"]:
        if not ok:
            fails.append(f"{n}: continuous haptic at {t0} ms ({kind}) does not swell with the sound (sound peaks at {where:.0%} of it)")
    if r["peak"] > -1.0:
        fails.append(f"{n}: peak {r['peak']:.1f} dBFS > -1")
    if r["sync"] > 10:
        fails.append(f"{n}: a haptic is {r['sync']} ms from its sound onset")
    if tier == "alert" and r["band"] < 0.5:
        fails.append(f"{n}: only {r['band'] * 100:.0f}% of energy in 1-5 kHz")
    if r["eff"] > LIMIT_MS[tier]:
        fails.append(f"{n}: audible for {r['eff']:.0f} ms")
for t, ls in tiers.items():
    if not ls:
        continue
    spread = max(ls) - min(ls)
    print(f"{t} tier loudness spread {spread:.1f} dB ({min(ls):.1f} .. {max(ls):.1f} LUFS-M)")
    if spread > 2.0:
        fails.append(f"{t} tier loudness spread {spread:.1f} dB > 2")

arr = ["arrive_bus", "arrive_mrt", "arrive_tra", "arrive_hsr"]
print("\nvehicle arrival sounds, pairwise: features that differ (centroid >=20%, onset count, noisiest-frame flatness >=0.05, audible length >=25%)")
for i in range(4):
    for j in range(i + 1, 4):
        a, b = rows[arr[i]], rows[arr[j]]
        diff = []
        if max(a["centroid"], b["centroid"]) / min(a["centroid"], b["centroid"]) >= 1.2:
            diff.append("centroid")
        if len(a["onsets"]) != len(b["onsets"]):
            diff.append("rhythm")
        if abs(a["flat"] - b["flat"]) >= 0.05:
            diff.append("noise")
        if max(a["eff"], b["eff"]) / max(1, min(a["eff"], b["eff"])) >= 1.25:
            diff.append("length")
        print(f"  {arr[i]:10} vs {arr[j]:10}: {', '.join(diff) or 'none'}")
        if len(diff) < 2:
            fails.append(f"{arr[i]} vs {arr[j]} differ in only {len(diff)} feature(s)")
print("\nPASS" if not fails else "\nFAIL:\n  " + "\n  ".join(fails))
json.dump(rows, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "sound_metrics.json"), "w"), indent=1)
