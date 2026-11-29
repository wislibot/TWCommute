#!/usr/bin/env python3
"""Waveform strips for Figma: wave_png.py <wav> <out.bmp> <px per second> <hex colour> — 2x resolution, 72 px tall, white ground."""
import struct
import sys
import wave

src, out, pps, col = sys.argv[1], sys.argv[2], float(sys.argv[3]) * 2, sys.argv[4]
c = tuple(int(col[i : i + 2], 16) for i in (1, 3, 5))
with wave.open(src) as w:
    sr = w.getframerate()
    raw = w.readframes(w.getnframes())
x = [v / 32768 for v in struct.unpack(f"<{len(raw) // 2}h", raw)]
W = max(2, int(len(x) / sr * pps))
H = 72
per = len(x) / W
peak = max(abs(v) for v in x) or 1
env = [max(abs(v) for v in x[int(i * per) : max(int(i * per) + 1, int((i + 1) * per))]) / peak for i in range(W)]
row = ((W * 3 + 3) // 4) * 4
img = bytearray(b"\xff" * row * H)
for i, e in enumerate(env):
    half = max(1, int(e * (H / 2 - 2)))
    for y in range(H // 2 - half, H // 2 + half):
        k = (H - 1 - y) * row + i * 3
        img[k : k + 3] = bytes((c[2], c[1], c[0]))
hdr = b"BM" + struct.pack("<IHHI", 54 + len(img), 0, 0, 54) + struct.pack("<IiiHHIIiiII", 40, W, H, 1, 24, 0, len(img), 2835, 2835, 0, 0)
open(out, "wb").write(hdr + img)
