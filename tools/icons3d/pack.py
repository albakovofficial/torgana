# Готовит картинки разделов для сайта и приложения: python3 pack.py <папка с рендерами> <папка прежних картинок главной> <куда>
# Обрезает по самому предмету (тень уходит плавно, а не раздвигает кадр), подразделы — 360×270.
# Картинки главной: насыщенность ×0,95, тёмное светлее (видно на тёмной теме), белое темнее (видно на белой плитке).
import os, sys
import numpy as np
from PIL import Image, ImageEnhance


def trim(im, edge, keep=.07):  # edge — с какой непрозрачности это предмет, а не тень (у подразделов есть стекло)
    a = np.array(im); al = a[..., 3].astype(float); solid = al > edge
    ys, xs = np.where(solid.any(1))[0], np.where(solid.any(0))[0]
    x0, x1, y0, y1 = xs[0], xs[-1] + 1, ys[0], ys[-1] + 1
    m = max(3, int(max(x1 - x0, y1 - y0) * keep)); h, w = al.shape
    fx = np.clip(np.minimum((np.arange(w) - x0 + m) / m, (x1 + m - np.arange(w)) / m), 0, 1)
    fy = np.clip(np.minimum((np.arange(h) - y0 + m) / m, (y1 + m - np.arange(h)) / m), 0, 1)
    a[..., 3] = np.where(solid, al, al * fx[None] * fy[:, None]).astype('uint8')
    return Image.fromarray(a).crop((max(0, x0 - m), max(0, y0 - 2), min(w, x1 + m), min(h, y1 + m)))


def tone(im):
    r, g, b, al = im.split()
    q = ImageEnhance.Color(Image.merge('RGB', (r, g, b))).enhance(.95).point(lambda v: int(36 + 200 * (v / 255) ** 1.3))
    q.putalpha(al)
    return q


def main(src, cats, out):
    os.makedirs(out, exist_ok=True); total = 0
    for d, pre in ((src, ''), (cats, 'cat-')):
        for f in sorted(os.listdir(d)):
            if f.startswith('all.') or not f.endswith(('.png', '.webp')): continue
            im = Image.open(os.path.join(d, f)).convert('RGBA')
            im = trim(tone(im), 200) if pre else trim(im, 90); im.thumbnail((360, 270), Image.LANCZOS)
            o = os.path.join(out, pre + os.path.splitext(f)[0] + '.webp'); im.save(o, quality=86, method=6); total += os.path.getsize(o)
    print(len(os.listdir(out)), total // 1024, 'КБ')


main(*sys.argv[1:4])
