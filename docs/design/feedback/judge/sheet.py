#!/usr/bin/env python3
"""Contact sheet: sheet.py <framesdir> <out.bmp> <scale> i,j,k,... — tiles the chosen frames in a row."""
import struct
import sys


def load(p):
    b = open(p, "rb").read()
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

    return w, h, px


d, out, scale = sys.argv[1], sys.argv[2], int(sys.argv[3])
idx = [int(v) for v in sys.argv[4].split(",")]
tiles = [load(f"{d}/f{i:04d}.bmp") for i in idx]
tw, th = tiles[0][0] // scale, tiles[0][1] // scale
gap = 6
W, H = len(tiles) * (tw + gap) - gap, th
rowlen = ((W * 3 + 3) // 4) * 4
img = bytearray(rowlen * H)
for k, (w, h, px) in enumerate(tiles):
    for y in range(th):
        for x in range(tw):
            r, g, b = px(x * scale, y * scale)
            X = k * (tw + gap) + x
            i = (H - 1 - y) * rowlen + X * 3
            img[i : i + 3] = bytes((b, g, r))
hdr = b"BM" + struct.pack("<IHHI", 54 + len(img), 0, 0, 54) + struct.pack("<IiiHHIIiiII", 40, W, H, 1, 24, 0, len(img), 2835, 2835, 0, 0)
open(out, "wb").write(hdr + img)
