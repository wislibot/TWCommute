#!/usr/bin/env python3
"""
TWCommute feedback kit: the sounds, haptics and motion tokens behind the three ideas in Figma
(page "Satisfying moments · motion, sound, haptics"). Python standard library only, so every
sound is ours, reproducible and tunable: change a number, run it again.

    python3 docs/design/feedback/make_feedback.py

Writes, next to this file:
  sounds/<name>.wav     48 kHz 16-bit mono (Android plays these as they are)
  sounds/<name>.caf     the same for iOS (made with macOS `afconvert`)
  sounds/svg/<name>.svg the waveform, 1 px per ms, for the Figma spec strips
  haptics/<name>.ahap   iOS Core Haptics: the haptic AND its sound in one pattern, so they start
                        on the same audio frame (Apple's "harmony")
  haptics/android.json  Android VibrationEffect compositions, with plain waveforms as fallback
  motion.json           curves and springs per vehicle (Figma, Reanimated)

One family. Every sound uses the E-major pentatonic scale and the shape of Uber's sonic "tap"
(an opening interval, a short pause, a release). Each vehicle voices it in its own material:
bus = wooden marimba, MRT = glass bell, TRA = reed and rail-joint clack, HSR = air and a pure tone,
YouBike = the dock latch and a bicycle bell. Rising means coming or go; falling means missed.
"""
import json
import math
import os
import random
import struct
import subprocess
import sys
import wave

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
rng = random.Random(20261125)

# E major pentatonic (Hz).
E5, Gs5, B5 = 659.26, 830.61, 987.77
E6, Gs6, B6 = 1318.51, 1661.22, 1975.53
E7 = 2637.02

# Loudness tiers (momentary loudness, LUFS, ITU-R BS.1770). Alerts must cut through a bus or a
# platform; milestones (a YouBike rented or returned) happen on the street, a little lower;
# confirmations answer a tap the rider just made, so they sit 3 dB under the alerts.
TIER = {"alert": -16.0, "milestone": -17.0, "confirm": -19.0}
PEAK_CEILING = 10 ** (-1.0 / 20)  # -1 dBFS


# ---------------------------------------------------------------- instruments


def mix(dst, src, at, gain=1.0):
    i0 = int(round(at * SR))
    need = i0 + len(src)
    if need > len(dst):
        dst.extend([0.0] * (need - len(dst)))
    for i, s in enumerate(src):
        dst[i0 + i] += gain * s
    return dst


def modal(f, parts, dur, attack=0.0015):
    """A struck object: decaying partials, parts = [(ratio, gain, tau seconds)]."""
    n = int(dur * SR)
    out = [0.0] * n
    a_n = max(1, int(attack * SR))
    for ratio, g, tau in parts:
        w = 2 * math.pi * f * ratio / SR
        if f * ratio >= SR / 2:
            continue
        k = math.exp(-1 / (tau * SR))
        e = 1.0
        for i in range(n):
            if i < a_n:
                env = i / a_n
            else:
                env = e
                e *= k
            out[i] += g * env * math.sin(w * i)
    return out


def marimba(f, dur=0.5):
    """Bus: warm wood, round attack."""
    return modal(f, [(1, 1.0, 0.16), (3.93, 0.22, 0.045), (9.2, 0.05, 0.015)], dur, attack=0.002)


def glass(f, dur=0.9, tau=0.32):
    """MRT: a clean glass bell with a slow shimmer."""
    k = tau / 0.32
    return modal(
        f,
        [(1, 1.0, 0.32 * k), (1.0021, 0.55, 0.30 * k), (2.32, 0.35, 0.16 * k), (4.25, 0.18, 0.08 * k), (6.63, 0.08, 0.04 * k)],
        dur,
        attack=0.001,
    )


def reed(f, dur=0.3):
    """TRA: a warm reed (odd harmonics) with a soft attack, like a station horn."""
    n = int(dur * SR)
    a, r = int(0.012 * SR), int(0.08 * SR)
    out = [0.0] * n
    for i in range(n):
        env = min(1.0, i / a) * (1.0 if i < n - r else (n - i) / r)
        t = i / SR
        out[i] = env * (
            math.sin(2 * math.pi * f * t)
            + 0.30 * math.sin(2 * math.pi * 3 * f * t)
            + 0.15 * math.sin(2 * math.pi * 5 * f * t)
            + 0.06 * math.sin(2 * math.pi * 7 * f * t)
        )
    return out


def beep(f, dur):
    """The card-reader 嗶: a flat pure tone with quick edges."""
    n = int(dur * SR)
    a, r = int(0.004 * SR), int(0.012 * SR)
    out = [0.0] * n
    for i in range(n):
        env = min(1.0, i / a, (n - i) / r)
        t = i / SR
        out[i] = env * (math.sin(2 * math.pi * f * t) + 0.12 * math.sin(2 * math.pi * 2 * f * t))
    return out


def ping(f, dur=0.5, tau=0.18):
    """HSR: a precise pure tone."""
    return modal(f, [(1, 1.0, tau), (2.0, 0.12, tau * 0.5)], dur, attack=0.003)


def bell(f=2350.0, dur=0.9, tau=0.45):
    """YouBike: a bicycle bell, two close partials beating plus the bell's inharmonic ring."""
    k = tau / 0.45
    return modal(
        f,
        [(1, 1.0, 0.45 * k), (1.0062, 0.85, 0.42 * k), (2.64, 0.32, 0.20 * k), (3.94, 0.16, 0.10 * k), (5.31, 0.07, 0.05 * k)],
        dur,
        attack=0.0008,
    )


def noise_band(dur, fc0, fc1, q, env):
    """White noise through a band-pass swept from fc0 to fc1 (RBJ biquad), shaped by env(0..1)."""
    n = int(dur * SR)
    out = [0.0] * n
    x1 = x2 = y1 = y2 = 0.0
    for i in range(n):
        fr = i / max(1, n - 1)
        fc = fc0 * (fc1 / fc0) ** fr
        w0 = 2 * math.pi * fc / SR
        alpha = math.sin(w0) / (2 * q)
        a0, a1, a2 = 1 + alpha, -2 * math.cos(w0), 1 - alpha
        x = rng.uniform(-1, 1)
        y = (alpha * x - alpha * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1, y2, y1 = x1, x, y1, y
        out[i] = y * env(fr)
    return out


def whoosh(dur, fc0, fc1, peak):
    """HSR air: rises to `peak` (0..1 of the duration) and dies away."""

    def env(fr):
        if fr < peak:
            return math.sin(math.pi / 2 * fr / peak) ** 2
        return math.cos(math.pi / 2 * (fr - peak) / (1 - peak)) ** 2

    return [3.0 * s for s in noise_band(dur, fc0, fc1, 1.6, env)]


def clack():
    """TRA rail joint: a filtered burst over a low knock."""
    out = []
    mix(out, noise_band(0.04, 1900, 1500, 3.0, lambda fr: math.exp(-fr * 6)), 0, 2.2)
    mix(out, modal(140, [(1, 1.0, 0.03), (2.4, 0.3, 0.012)], 0.12, attack=0.001), 0.002, 0.55)
    return out


def latch():
    """YouBike dock latch: a click, a short metal ring and a knock."""
    out = []
    mix(out, noise_band(0.004, 5000, 4000, 0.8, lambda fr: 1 - fr), 0, 2.5)
    mix(out, modal(3150, [(1, 1.0, 0.007), (1.48, 0.5, 0.005)], 0.05, attack=0.0003), 0.0005, 0.6)
    mix(out, modal(210, [(1, 1.0, 0.018), (2.1, 0.4, 0.008)], 0.08, attack=0.0005), 0.001, 0.8)
    return out


def chord(fs, dur=1.0, tau=0.35):
    """A soft resolving chord, slightly strummed."""
    out = []
    for k, f in enumerate(fs):
        mix(out, modal(f, [(1, 1.0, tau), (2.0, 0.15, tau * 0.4)], dur, attack=0.01), 0.008 * k, 1.0 / len(fs))
    return out


# ---------------------------------------------------------------- the sounds
# Each: tier, events [(seconds, samples, gain)], haptic pattern (iOS) and Android composition.
# Haptic events: ("T", time, intensity, sharpness) transient, ("C", time, dur, i0, i1, sharpness)
# continuous with intensity ramp i0 -> i1. Times are the sound's own onsets, so they land together.
# Android: (primitive, scale, seconds): each primitive starts at the sound onset it goes with; the
# module turns these into the platform's "delay after the previous one ends" with the phone's own
# primitive durations (Vibrator.getPrimitiveDurations), which differ from phone to phone.

SOUNDS = {
    # 1 · Tap in. t = 0 is the reader ring closing (160 ms after the finger lifts).
    "tapin": dict(
        tier="confirm",
        events=[(0.000, beep(E6, 0.075), 1.0), (0.100, beep(B6, 0.115), 1.0)],
        ios=[("T", 0.000, 0.70, 0.70), ("T", 0.100, 0.50, 0.90)],
        android=[("CLICK", 0.7, 0.00), ("TICK", 0.5, 0.10)],
    ),
    # 2 · Here it comes: one stop away (approach) and at the stop / doors (arrive), per vehicle.
    "approach_bus": dict(
        tier="alert",
        events=[(0.00, marimba(E6), 1.0), (0.13, marimba(Gs6), 1.0)],
        ios=[("T", 0.00, 0.50, 0.20), ("T", 0.13, 0.60, 0.20)],
        android=[("THUD", 0.5, 0.00), ("THUD", 0.6, 0.13)],
    ),
    "arrive_bus": dict(
        tier="alert",
        events=[
            (0.00, marimba(B5), 1.0),
            (0.11, marimba(E6), 1.0),
            (0.33, marimba(Gs6, 0.7), 1.0),
            (0.33, marimba(B6, 0.7), 0.5),
            # the bus's own ending: its doors' pneumatic "psh" as they open
            (0.52, noise_band(0.18, 5200, 3600, 1.2, lambda fr: (1 - fr) ** 2), 0.9),
        ],
        ios=[("T", 0.00, 0.55, 0.15), ("T", 0.11, 0.65, 0.15), ("T", 0.33, 0.90, 0.25)],
        android=[("THUD", 0.55, 0.00), ("THUD", 0.65, 0.11), ("THUD", 0.9, 0.33)],
    ),
    "approach_mrt": dict(
        tier="alert",
        events=[(0.00, glass(B6), 1.0), (0.09, glass(E7), 1.0)],
        ios=[("T", 0.00, 0.50, 0.85), ("T", 0.09, 0.60, 0.90)],
        android=[("CLICK", 0.5, 0.00), ("CLICK", 0.6, 0.09)],
    ),
    "arrive_mrt": dict(
        tier="alert",
        events=[(0.00, glass(E6, 0.6, 0.22), 1.0), (0.12, glass(B6, 0.6, 0.22), 1.0), (0.36, glass(E7, 0.8, 0.22), 1.0), (0.36, glass(B6, 0.8, 0.22), 0.4)],
        ios=[("T", 0.00, 0.60, 0.85), ("T", 0.12, 0.60, 0.85), ("T", 0.36, 0.90, 0.95)],
        android=[("CLICK", 0.6, 0.00), ("CLICK", 0.6, 0.12), ("CLICK", 0.9, 0.36)],
    ),
    "approach_tra": dict(
        tier="alert",
        events=[(0.00, clack(), 1.0), (0.14, clack(), 0.8), (0.23, reed(Gs6, 0.25), 0.7)],
        ios=[("T", 0.00, 0.60, 0.50), ("T", 0.14, 0.50, 0.50), ("T", 0.23, 0.40, 0.60)],
        android=[("TICK", 0.6, 0.00), ("TICK", 0.5, 0.14), ("TICK", 0.4, 0.23)],
    ),
    "arrive_tra": dict(
        tier="alert",
        events=[
            (0.00, clack(), 1.0),
            (0.15, clack(), 0.85),
            (0.33, clack(), 0.7),
            (0.38, reed(B5, 0.12), 0.7),
            (0.49, reed(E6, 0.14), 0.7),
            (0.70, reed(Gs6, 0.35), 0.75),
        ],
        ios=[
            ("T", 0.00, 0.60, 0.50),
            ("T", 0.15, 0.55, 0.50),
            ("T", 0.33, 0.50, 0.50),
            ("T", 0.38, 0.45, 0.60),
            ("T", 0.49, 0.55, 0.60),
            ("T", 0.70, 0.90, 0.70),
        ],
        android=[("TICK", 0.6, 0.00), ("TICK", 0.55, 0.15), ("TICK", 0.5, 0.33), ("TICK", 0.45, 0.38), ("TICK", 0.55, 0.49), ("CLICK", 0.9, 0.70)],
    ),
    "approach_hsr": dict(
        tier="alert",
        events=[(0.00, whoosh(0.32, 700, 3200, 0.85), 1.0), (0.30, ping(E7), 1.0)],
        ios=[("C", 0.00, 0.30, 0.10, 0.60, 0.40), ("T", 0.30, 0.80, 0.90)],
        android=[("SLOW_RISE", 0.6, 0.00), ("CLICK", 0.8, 0.30)],
    ),
    "arrive_hsr": dict(
        tier="alert",
        events=[
            (0.00, whoosh(0.36, 3200, 900, 0.25), 1.0),
            (0.34, ping(B6, 0.4, 0.12), 1.0),
            (0.42, ping(E7, 0.4, 0.12), 1.0),
            (0.58, ping(3951.07, 0.6, 0.16), 0.8),
        ],
        ios=[("C", 0.00, 0.32, 0.60, 0.15, 0.30), ("T", 0.34, 0.60, 0.80), ("T", 0.42, 0.60, 0.85), ("T", 0.58, 0.95, 0.95)],
        android=[("QUICK_FALL", 0.6, 0.00), ("CLICK", 0.6, 0.34), ("CLICK", 0.6, 0.42), ("CLICK", 0.95, 0.58)],
    ),
    # Shared moments of idea 2.
    "board": dict(
        tier="confirm",
        events=[(0.00, ping(E6, 0.3, 0.08), 1.0), (0.07, ping(B6, 0.4, 0.12), 1.0)],
        ios=[("T", 0.00, 0.70, 0.60), ("T", 0.07, 0.50, 0.80)],
        android=[("CLICK", 0.7, 0.00), ("TICK", 0.5, 0.07)],
    ),
    "missed": dict(
        tier="confirm",
        events=[(0.00, marimba(B5, 0.35), 1.0), (0.13, marimba(E5, 0.4), 0.85)],
        ios=[("T", 0.00, 0.40, 0.30), ("T", 0.13, 0.25, 0.15)],
        android=[("TICK", 0.4, 0.00), ("TICK", 0.25, 0.13)],
    ),
    # The end of the trip: a soft resolving chord and one high tone.
    "arrived": dict(
        tier="milestone",
        events=[(0.00, chord([E6, Gs6, B6], 0.9, 0.2), 1.0), (0.12, ping(E7, 0.5, 0.14), 0.7)],
        ios=[("T", 0.00, 0.60, 0.50), ("T", 0.12, 0.80, 0.80)],
        android=[("CLICK", 0.6, 0.00), ("CLICK", 0.8, 0.12)],
    ),
    # 3 · Click: YouBike.
    "bike_rent": dict(
        tier="milestone",
        events=[(0.00, latch(), 1.0), (0.10, bell(tau=0.25), 1.0), (0.24, bell(tau=0.25), 0.85)],
        ios=[("T", 0.00, 1.00, 1.00), ("T", 0.10, 0.45, 0.80), ("T", 0.24, 0.45, 0.80)],
        android=[("CLICK", 1.0, 0.00), ("TICK", 0.5, 0.10), ("TICK", 0.5, 0.24)],
    ),
    "bike_nudge": dict(
        tier="alert",
        events=[(0.00, bell(), 1.0)],
        ios=[("T", 0.00, 0.45, 0.70)],
        android=[("TICK", 0.6, 0.00)],
    ),
    "bike_return": dict(
        tier="milestone",
        events=[(0.00, latch(), 1.0), (0.10, bell(tau=0.3), 0.6), (0.10, chord([E6, Gs6, B6], 1.0, 0.28), 1.0)],
        ios=[("T", 0.00, 1.00, 1.00), ("T", 0.10, 0.70, 0.50), ("C", 0.10, 0.40, 0.30, 0.0, 0.30)],
        android=[("CLICK", 1.0, 0.00), ("THUD", 0.6, 0.10)],
    ),
}

# Android fallback when the phone has no composition primitives: [ms, amplitude 0..255] pairs.
FALLBACK_MS = {"CLICK": 12, "TICK": 8, "THUD": 30, "SLOW_RISE": 160, "QUICK_FALL": 80}


# ---------------------------------------------------------------- loudness (BS.1770)


def biquad(x, b, a):
    y = [0.0] * len(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x):
        o = b[0] * v + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2
        x2, x1, y2, y1 = x1, v, y1, o
        y[i] = o
    return y


def momentary_lufs_max(x):
    """Loudest 400 ms window, K-weighted, in LUFS."""
    k = biquad(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585])
    k = biquad(k, [1.0, -2.0, 1.0], [1, -1.99004745483398, 0.99007225036621])
    win, hop = int(0.4 * SR), int(0.01 * SR)
    prefix = [0.0]
    for v in k + [0.0] * win:
        prefix.append(prefix[-1] + v * v)
    best = max((prefix[s + win] - prefix[s]) / win for s in range(0, len(k), hop))
    return -0.691 + 10 * math.log10(best) if best > 0 else -120.0


# ---------------------------------------------------------------- writing


def render(spec):
    out = []
    for at, samples, gain in spec["events"]:
        mix(out, samples, at, gain)
    # Trim the tail below -60 dB of the peak, then a 20 ms fade.
    peak = max(abs(v) for v in out) or 1.0
    end = len(out)
    while end > 0 and abs(out[end - 1]) < peak * 1e-3:
        end -= 1
    out = out[: end + int(0.02 * SR)]
    fade = int(0.02 * SR)
    for i in range(fade):
        out[-1 - i] *= i / fade
    return out


def write_wav(path, x):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1.0, min(1.0, v)) * 32767)) for v in x))


def write_svg(path, x, color):
    """Waveform envelope, 1 px per ms, 48 px tall."""
    per = SR // 1000
    w = max(1, len(x) // per)
    peak = max(abs(v) for v in x) or 1.0
    top, bottom = [], []
    for px in range(w):
        m = max(abs(v) for v in x[px * per : (px + 1) * per]) / peak
        top.append(f"{px},{24 - 22 * m:.1f}")
        bottom.append(f"{px},{24 + 22 * m:.1f}")
    d = "M" + " L".join(top + bottom[::-1]) + " Z"
    open(path, "w").write(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="48" viewBox="0 0 {w} 48">'
        f"<title>{os.path.basename(path)[:-4]} waveform</title>"
        f'<path d="{d}" fill="{color}"/></svg>'
    )


def ahap(name, spec, duration):
    pattern = [
        {
            "Event": {
                "Time": 0.0,
                "EventType": "AudioCustom",
                "EventWaveformPath": f"{name}.caf",
                "EventParameters": [{"ParameterID": "AudioVolume", "ParameterValue": 1.0}],
            }
        }
    ]
    for h in spec["ios"]:
        if h[0] == "T":
            _, t, i, s = h
            pattern.append(
                {
                    "Event": {
                        "Time": t,
                        "EventType": "HapticTransient",
                        "EventParameters": [
                            {"ParameterID": "HapticIntensity", "ParameterValue": i},
                            {"ParameterID": "HapticSharpness", "ParameterValue": s},
                        ],
                    }
                }
            )
        else:
            _, t, d, i0, i1, s = h
            pattern.append(
                {
                    "Event": {
                        "Time": t,
                        "EventType": "HapticContinuous",
                        "EventDuration": d,
                        "EventParameters": [
                            {"ParameterID": "HapticIntensity", "ParameterValue": 1.0},
                            {"ParameterID": "HapticSharpness", "ParameterValue": s},
                        ],
                    }
                }
            )
            pattern.append(
                {
                    "ParameterCurve": {
                        "ParameterID": "HapticIntensityControl",
                        "Time": t,
                        "ParameterCurveControlPoints": [
                            {"Time": 0.0, "ParameterValue": i0},
                            {"Time": d, "ParameterValue": i1},
                        ],
                    }
                }
            )
    return {
        "Version": 1.0,
        "Metadata": {
            "Project": "TWCommute",
            "Created": "2026-11-25",
            "Description": f"{name}: haptic and sound in one pattern ({duration * 1000:.0f} ms).",
        },
        "Pattern": pattern,
    }


def android(spec):
    comp = [{"primitive": p, "scale": sc, "atMs": round(at * 1000)} for p, sc, at in spec["android"]]
    # The fallback waveform: a pulse of the primitive's usual length at each onset.
    timings, amps, t = [], [], 0
    for p, sc, at in spec["android"]:
        start = max(t, round(at * 1000))
        timings += [start - t, FALLBACK_MS[p]]
        amps += [0, max(1, round(255 * sc))]
        t = start + FALLBACK_MS[p]
    return {"composition": comp, "fallback": {"timingsMs": timings, "amplitudes": amps}}


COLOR = {
    "bus": "#0F7B3F",
    "mrt": "#0070BD",
    "tra": "#1D4E9E",
    "hsr": "#E8731A",
    "bike": "#F5B400",
    "tapin": "#13294B",
    "board": "#13294B",
    "missed": "#6B7280",
}


def colour(name):
    for k, v in COLOR.items():
        if k in name:
            return v
    return "#13294B"


MOTION = {
    "about": "Curves are cubic-bezier [x1, y1, x2, y2]. Springs are (duration ms, bounce 0..1): Figma CUSTOM_SPRING bounce; Reanimated withSpring({ duration, dampingRatio: 1 - bounce }).",
    "curves": {
        "decelerate": {"bezier": [0.22, 1, 0.36, 1], "use": "things arriving (Uber Base easeDecelerate)"},
        "accelerate": {"bezier": [0.64, 0, 0.78, 0], "use": "things leaving (Uber Base easeAccelerate)"},
        "standard": {"bezier": [0.4, 0, 0.2, 1], "use": "moves within the screen (Uber Base easeInOutCurve)"},
        "glide": {"bezier": [0.16, 1, 0.3, 1], "use": "HSR: a long, exact stop with no overshoot"},
    },
    "budgets": {
        "responseMs": 100,
        "transitionMaxMs": 400,
        "sequenceMaxMs": 1200,
        "maxFlashesPerSecond": 3,
    },
    "vehicles": {
        "bus": {
            "character": "soft suspension, stop-and-go, kneels at the stop",
            "hop": {"spring": {"durationMs": 450, "bounce": 0.25}},
            "brakeTiltDeg": 3,
            "kneel": {"scaleY": 0.94, "downMs": 120, "up": {"spring": {"durationMs": 260, "bounce": 0.3}}},
            "haptic": {"sharpness": 0.2, "android": "THUD"},
            "sound": "marimba (wood)",
        },
        "mrt": {
            "character": "electric, exact, doors part in the middle",
            "hop": {"curve": "decelerate", "durationMs": 400},
            "doors": {"curve": "standard", "durationMs": 360},
            "haptic": {"sharpness": 0.85, "android": "CLICK"},
            "sound": "glass bell",
        },
        "tra": {
            "character": "heavier, rhythmic rail joints that slow before the stop",
            "hop": {"curve": "standard", "durationMs": 600},
            "bob": {"px": 1.5, "beatsMs": [150, 150, 180, 230]},
            "haptic": {"sharpness": 0.5, "android": "TICK"},
            "sound": "reed + rail clack",
        },
        "hsr": {
            "character": "fast and exact: long glide, never overshoots",
            "hop": {"curve": "glide", "durationMs": 900},
            "haptic": {"sharpness": 0.9, "riseMs": 300, "android": "SLOW_RISE then CLICK"},
            "sound": "air + pure tone",
        },
        "bike": {
            "character": "springy, mechanical latch, wheel spins up",
            "latch": {"spring": {"durationMs": 180, "bounce": 0.5}},
            "wheel": {"curve": "decelerate", "durationMs": 900, "turns": 1.5},
            "haptic": {"sharpness": 1.0, "android": "CLICK"},
            "sound": "dock latch + bicycle bell",
        },
    },
}


def main():
    sounds_dir = os.path.join(HERE, "sounds")
    svg_dir = os.path.join(sounds_dir, "svg")
    hap_dir = os.path.join(HERE, "haptics")
    for d in (sounds_dir, svg_dir, hap_dir):
        os.makedirs(d, exist_ok=True)
    droid = {}
    for name, spec in SOUNDS.items():
        x = render(spec)
        gain = 10 ** ((TIER[spec["tier"]] - momentary_lufs_max(x)) / 20)
        peak = max(abs(v) for v in x) * gain
        if peak > PEAK_CEILING:
            gain *= PEAK_CEILING / peak  # never clip: a short click ends up below its tier
        x = [v * gain for v in x]
        wav = os.path.join(sounds_dir, f"{name}.wav")
        write_wav(wav, x)
        subprocess.run(
            ["afconvert", "-f", "caff", "-d", "LEI16@48000", wav, os.path.join(sounds_dir, f"{name}.caf")],
            check=True,
        )
        write_svg(os.path.join(svg_dir, f"{name}.svg"), x, colour(name))
        with open(os.path.join(hap_dir, f"{name}.ahap"), "w") as f:
            json.dump(ahap(name, spec, len(x) / SR), f, indent=2)
        droid[name] = android(spec)
        print(f"{name:14} {len(x) / SR * 1000:5.0f} ms")
    with open(os.path.join(hap_dir, "android.json"), "w") as f:
        json.dump(
            {
                "about": "Each primitive starts at atMs, the sound onset it goes with. VibrationEffect.startComposition().addPrimitive(PRIMITIVE_<primitive>, scale, delay), where delay = atMs minus where the previous primitive ends by Vibrator.getPrimitiveDurations(). Check Vibrator.arePrimitivesSupported(); else play fallback with createWaveform(timingsMs, amplitudes, -1). Start the sound at the same moment.",
                "patterns": droid,
            },
            f,
            indent=2,
        )
    with open(os.path.join(HERE, "motion.json"), "w") as f:
        json.dump(MOTION, f, indent=2)
    sync_app(droid)
    # Keep the JSON the way the repo's formatter writes it (biome), so a regeneration stays lint-clean.
    subprocess.run(["npx", "biome", "format", "--write", HERE, APP_MODULE], cwd=HERE, capture_output=True)


APP_MODULE = os.path.join(HERE, "..", "..", "..", "apps", "mobile", "modules", "feedback")


def sync_app(droid):
    """Copy what the app plays into its native module: CAF + AHAP for iOS, WAV + patterns for Android."""
    ios = os.path.join(APP_MODULE, "ios", "assets")
    raw = os.path.join(APP_MODULE, "android", "src", "main", "res", "raw")
    assets = os.path.join(APP_MODULE, "android", "src", "main", "assets")
    if not os.path.isdir(APP_MODULE):
        return
    for d in (ios, raw, assets):
        os.makedirs(d, exist_ok=True)
    for name in SOUNDS:
        for ext, dst in (("caf", ios), ("wav", raw)):
            src = os.path.join(HERE, "sounds", f"{name}.{ext}")
            out = os.path.join(dst, f"{name}.{ext}" if ext == "caf" else f"fb_{name}.wav")
            with open(src, "rb") as a, open(out, "wb") as b:
                b.write(a.read())
        with open(os.path.join(HERE, "haptics", f"{name}.ahap"), "rb") as a, open(os.path.join(ios, f"{name}.ahap"), "wb") as b:
            b.write(a.read())
    with open(os.path.join(assets, "feedback.json"), "w") as f:
        json.dump(droid, f, indent=1)


if __name__ == "__main__":
    sys.exit(main())
