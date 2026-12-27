import sys, os
from PIL import Image, ImageDraw
BG, BIRD, WING, BEAK, PERCH, EYE = "#173A40", "#F6A821", "#D98A12", "#FF7A3D", "#F3F6EE", "#173A40"

def bird(d, ox, oy, u):
    """Draw the bird-on-a-perch mark in a 100-unit box at (ox, oy), u pixels per unit."""
    P = lambda x, y: (ox + x * u, oy + y * u)
    E = lambda cx, cy, rx, ry, c: d.ellipse([P(cx - rx, cy - ry), P(cx + rx, cy + ry)], fill=c)
    d.rounded_rectangle([P(12, 68), P(88, 75)], radius=3.5 * u, fill=PERCH)
    d.polygon([P(30, 44), P(7, 33), P(14, 57)], fill=BIRD)
    E(48, 50, 25, 19.5, BIRD)
    E(66, 35, 13.5, 13.5, BIRD)
    E(43, 52, 13, 8.5, WING)
    d.polygon([P(77, 30), P(92, 36), P(77, 41)], fill=BEAK)
    E(69, 33, 2.6, 2.6, EYE)

def app_icon(size, shape):
    ss = 4; n = size * ss
    im = Image.new("RGBA", (n, n), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if shape == "squircle":   # macOS style: 824/1024 plate with rounded corners
        m = n * 100 / 1024; d.rounded_rectangle([m, m, n - m, n - m], radius=n * 185 / 1024, fill=BG)
        u = (n - 2 * m) * 0.78 / 100; off = m + (n - 2 * m) * 0.11
    else:                      # full circle
        d.ellipse([0, 0, n, n], fill=BG); u = n * 0.70 / 100; off = n * 0.15
    bird(d, off, off - 2 * u, u)
    return im.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
app_icon(1024, "squircle").save(os.path.join(out, "icon-1024.png"))
app_icon(512, "squircle").save(os.path.join(out, "icon.png"))
app_icon(256, "squircle").save(os.path.join(out, "icon.ico"), sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
app_icon(192, "circle").resize((96, 97), Image.LANCZOS).save(os.path.join(out, "roost-logo.png"))
os.makedirs(os.path.join(out, "icon.iconset"), exist_ok=True)
for s in (16, 32, 128, 256, 512):
    app_icon(s, "squircle").save(os.path.join(out, "icon.iconset", f"icon_{s}x{s}.png"))
    app_icon(s * 2, "squircle").save(os.path.join(out, "icon.iconset", f"icon_{s}x{s}@2x.png"))
