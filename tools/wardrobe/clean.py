#!/usr/bin/env python3
"""
Clean up clothing photos for the MUSE Wardrobe.

  python3 tools/wardrobe/clean.py <photos folder or files...> --out <folder>

For each photo: fixes rotation, removes the background, trims to the garment, evens out
the lighting a little, softens small creases (gently: it never redraws fabric), and saves a
square transparent WebP around 1000px that MUSE shows on its soft background.

Needs: pip install --break-system-packages "rembg[cpu]" pillow opencv-python-headless
"""
import argparse, os, sys
import numpy as np
from PIL import Image, ImageOps, ImageFilter

EXTS = {'.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'}


def load(path):
    if path.lower().endswith(('.heic', '.heif')):
        try:
            import pillow_heif; pillow_heif.register_heif_opener()
        except ImportError:
            sys.exit('HEIC photo: pip install --break-system-packages pillow-heif')
    im = Image.open(path)
    return ImageOps.exif_transpose(im).convert('RGB')


def even_light(rgb, alpha):
    """Stretch brightness a little using only the garment's pixels, so dim phone photos look true to color."""
    a = np.asarray(alpha) > 128
    if a.sum() < 500:
        return rgb
    arr = np.asarray(rgb).astype(np.float32)
    lum = arr.mean(axis=2)[a]
    lo, hi = np.percentile(lum, 1), np.percentile(lum, 99)
    if hi - lo < 30:  # very dark or very light garments: leave them alone
        return rgb
    target_lo, target_hi = max(0, lo * 0.85), min(255, hi + (255 - hi) * 0.35)
    arr = (arr - lo) * ((target_hi - target_lo) / (hi - lo)) + target_lo
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def soften(rgb, strength):
    """Edge-preserving smoothing: tones down small creases and sensor noise without blurring seams or prints."""
    if strength <= 0:
        return rgb
    import cv2
    arr = np.asarray(rgb)
    smooth = cv2.bilateralFilter(arr, d=9, sigmaColor=18 * strength, sigmaSpace=7)
    out = Image.fromarray(smooth)
    return out.filter(ImageFilter.UnsharpMask(radius=1.2, percent=40, threshold=2))


def clean(path, out_dir, session, size=1000, strength=1.0):
    from rembg import remove
    rgb = load(path)
    rgb.thumbnail((2000, 2000))
    cut = remove(rgb, session=session, post_process_mask=True)
    alpha = cut.getchannel('A')
    # crisp, clean edge: drop faint haze, then a 1px feather
    alpha = alpha.point(lambda v: 0 if v < 40 else (255 if v > 215 else v)).filter(ImageFilter.GaussianBlur(0.6))
    box = alpha.getbbox()
    if not box:
        raise RuntimeError('no garment found')
    body = soften(even_light(rgb, alpha), strength)
    body.putalpha(alpha)
    body = body.crop(box)
    side = int(max(body.size) * 1.08)
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    canvas.paste(body, ((side - body.width) // 2, (side - body.height) // 2), body)
    canvas = canvas.resize((size, size), Image.LANCZOS) if side > size else canvas
    name = os.path.splitext(os.path.basename(path))[0] + '.webp'
    dest = os.path.join(out_dir, name)
    canvas.save(dest, 'WEBP', quality=86, method=6)
    return dest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('inputs', nargs='+')
    ap.add_argument('--out', required=True)
    ap.add_argument('--model', default='isnet-general-use')
    ap.add_argument('--strength', type=float, default=1.0, help='crease softening, 0 = off')
    a = ap.parse_args()
    files = []
    for p in a.inputs:
        if os.path.isdir(p):
            files += sorted(os.path.join(p, f) for f in os.listdir(p) if os.path.splitext(f)[1].lower() in EXTS)
        else:
            files.append(p)
    os.makedirs(a.out, exist_ok=True)
    from rembg import new_session
    session = new_session(a.model)
    for f in files:
        try:
            d = clean(f, a.out, session, strength=a.strength)
            print(f'ok   {os.path.basename(f)} -> {d} ({os.path.getsize(d) // 1024} KB)')
        except Exception as e:
            print(f'FAIL {os.path.basename(f)}: {e}')


if __name__ == '__main__':
    main()
