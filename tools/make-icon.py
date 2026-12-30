#!/usr/bin/env python3
"""Generate the PitWall shortcut/browser icon.

The mark is original geometry: a dark carbon rounded square, a red speed band
and a white geometric "P".  It is drawn at 4x and downsampled for clean edges;
no external font or vector library is required beyond Pillow.
"""

import io
import shutil
import struct
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "web" / "assets"
DOCS = ROOT / "docs" / "screenshots"

MASTER = 1024
SS = 4
W = MASTER * SS

RED = (225, 6, 0)
RED_DARK = (154, 4, 0)
WHITE = (245, 247, 250)
INK = (7, 10, 14)
BORDER = (225, 6, 0, 210)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def scaled(value):
    return round(value * W / MASTER)


def background(compact=False):
    top = (20, 28, 35)
    bottom = (5, 8, 11)
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    for y in range(W):
        draw.line((0, y, W, y), fill=lerp(top, bottom, y / max(1, W - 1)) + (255,))

    # Very low-contrast carbon weave; only visible at large sizes.
    weave = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    wd = ImageDraw.Draw(weave)
    step = scaled(78)
    for offset in range(-W, W * 2, step):
        wd.line((offset, 0, offset + W, W), fill=(255, 255, 255, 9), width=max(2, scaled(2)))
    img.alpha_composite(weave)

    if compact:
        # At 16-32 px a diagonal band turns into mush. Use a crisp red edge
        # bar instead, which keeps the white P readable.
        bar = Image.new("RGBA", (W, W), (0, 0, 0, 0))
        bd = ImageDraw.Draw(bar)
        for y in range(W):
            bd.line((0, y, scaled(205), y), fill=lerp((255, 26, 16), (150, 4, 0), y / max(1, W - 1)) + (255,))
        img.alpha_composite(bar)
        return img

    # Red speed band with a darker trailing band. No bright highlight: it
    # competes with the white P at shortcut sizes.
    band = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    bd = ImageDraw.Draw(band)
    bd.polygon(
        [
            (scaled(-160), scaled(820)),
            (scaled(170), scaled(1110)),
            (scaled(1190), scaled(280)),
            (scaled(860), scaled(-40)),
        ],
        fill=RED_DARK + (190,),
    )
    bd.polygon(
        [
            (scaled(-160), scaled(690)),
            (scaled(120), scaled(960)),
            (scaled(1140), scaled(130)),
            (scaled(860), scaled(-120)),
        ],
        fill=RED + (255,),
    )
    img.alpha_composite(band)
    return img


def p_mask(compact=False):
    mask = Image.new("L", (W, W), 0)
    d = ImageDraw.Draw(mask)
    if compact:
        stem = (scaled(315), scaled(205), scaled(470), scaled(805))
        bowl = (scaled(315), scaled(205), scaled(800), scaled(570))
        hole = (scaled(515), scaled(330), scaled(680), scaled(455))
        stem_r = scaled(55)
        bowl_r = scaled(110)
        hole_r = scaled(45)
    else:
        stem = (scaled(300), scaled(235), scaled(440), scaled(790))
        bowl = (scaled(300), scaled(235), scaled(730), scaled(555))
        hole = (scaled(455), scaled(350), scaled(625), scaled(455))
        stem_r = scaled(46)
        bowl_r = scaled(100)
        hole_r = scaled(40)

    d.rounded_rectangle(stem, radius=stem_r, fill=255)
    d.rounded_rectangle(bowl, radius=bowl_r, fill=255)
    d.rounded_rectangle(hole, radius=hole_r, fill=0)
    return mask


def p_fill():
    top = (255, 255, 255)
    bottom = (213, 223, 230)
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for y in range(W):
        d.line((0, y, W, y), fill=lerp(top, bottom, y / max(1, W - 1)) + (255,))
    return img


def build_master(compact=False):
    img = background(compact)
    mask = p_mask(compact)

    shadow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    shadow.putalpha(mask)
    shadow = shadow.filter(ImageFilter.GaussianBlur(scaled(18)))
    shadow_layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    shadow_layer.putalpha(shadow.getchannel("A").point(lambda a: round(a * 0.55)))
    img.alpha_composite(shadow_layer, (scaled(14), scaled(16)))

    img.paste(p_fill(), (0, 0), mask)

    draw = ImageDraw.Draw(img)
    radius = scaled(222)
    draw.rounded_rectangle(
        (scaled(9), scaled(9), W - scaled(9), W - scaled(9)),
        radius=radius,
        outline=BORDER,
        width=max(6, scaled(9)),
    )

    # Rounded-square alpha: transparent corners.
    rounded = Image.new("L", (W, W), 0)
    ImageDraw.Draw(rounded).rounded_rectangle(
        (0, 0, W - 1, W - 1), radius=radius, fill=255,
    )
    img.putalpha(rounded)
    return img


def bmp_entry(image):
    """Return a 32bpp BMP (DIB) payload for an ICO directory entry.

    PNG-compressed entries are only reliably supported for 256px by older
    Windows icon APIs; BMP keeps 16-128px crisp in Explorer and System.Drawing.
    """
    image = image.convert("RGBA")
    width, height = image.size
    pixels = image.load()
    xor = bytearray()
    for y in range(height - 1, -1, -1):
        row = bytearray()
        for x in range(width):
            r, g, b, a = pixels[x, y]
            row.extend((b, g, r, a))
        xor.extend(row)

    mask_stride = ((width + 31) // 32) * 4
    and_mask = bytearray(mask_stride * height)
    for y in range(height):
        row = height - 1 - y
        for x in range(width):
            if pixels[x, y][3] == 0:
                and_mask[row * mask_stride + x // 8] |= 0x80 >> (x % 8)

    header = struct.pack(
        "<IiiHHIIiiII",
        40,
        width,
        height * 2,
        1,
        32,
        0,
        len(xor) + len(and_mask),
        0,
        0,
        0,
        0,
    )
    return header + bytes(xor) + bytes(and_mask)


def write_ico(path, images):
    """Write a multi-size Windows ICO with BMP DIB entries."""
    entries = []
    payload = b""
    offset = 6 + 16 * len(images)
    for size, image in images:
        if size >= 256:
            buffer = io.BytesIO()
            image.save(buffer, format="PNG")
            data = buffer.getvalue()
        else:
            data = bmp_entry(image)
        width = 0 if size >= 256 else size
        height = 0 if size >= 256 else size
        entries.append(
            struct.pack(
                "<BBBBHHII",
                width,
                height,
                0,
                0,
                1,
                32,
                len(data),
                offset,
            )
        )
        payload += data
        offset += len(data)
    header = struct.pack("<HHH", 0, 1, len(images))
    path.write_bytes(header + b"".join(entries) + payload)


def save_all():
    ASSETS.mkdir(parents=True, exist_ok=True)
    DOCS.mkdir(parents=True, exist_ok=True)

    master = build_master(compact=False)
    small_master = build_master(compact=True)

    sizes = [256, 128, 64, 48, 32, 16]
    for size in sizes:
        source = small_master if size <= 32 else master
        icon = source.resize((size, size), Image.Resampling.LANCZOS)
        icon.save(ASSETS / f"pitwall-{size}.png", "PNG")

    ico_images = []
    for size in [16, 24, 32, 48, 64, 128, 256]:
        source = small_master if size <= 32 else master
        ico_images.append((size, source.resize((size, size), Image.Resampling.LANCZOS)))
    write_ico(ASSETS / "pitwall.ico", ico_images)

    shutil.copyfile(ASSETS / "pitwall-256.png", DOCS / "icon.png")

    print(f"icon assets: {ASSETS}")
    print(f"docs preview: {DOCS / 'icon.png'}")


if __name__ == "__main__":
    save_all()
