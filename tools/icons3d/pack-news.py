# Картинки новостей: сцена (news/<id>.png) на мягком фоне → <куда>/<id>.webp, 1200×667 (в карточке 9:5).
import sys, os, glob
import numpy as np
from PIL import Image
BG = {'newyear': ((214, 224, 250), (176, 192, 238)), 'newyear-mini': ((214, 224, 250), (176, 192, 238)), 'awards': ((238, 234, 251), (218, 210, 245)), 'archive': ((229, 235, 250), (204, 215, 244)), 'sections': ((236, 241, 251), (214, 224, 246)), 'update': ((226, 233, 251), (199, 213, 246)), 'draft': ((250, 240, 226), (243, 222, 192)), 'idea': ((252, 243, 219), (248, 229, 190)), 'near': ((229, 235, 250), (204, 215, 244)), 'reviews': ((227, 243, 240), (190, 223, 217))}
here = os.path.dirname(os.path.abspath(__file__))
for f in sorted(glob.glob(here + '/news/*.png')):
    n = os.path.basename(f)[:-4]; im = Image.open(f).convert('RGBA'); w, h = im.size
    y, x = np.mgrid[0:h, 0:w]; t = np.clip((x / w * .35 + y / h * .65), 0, 1)[..., None]
    a, b = (np.array(c, float) for c in BG[n]); bg = Image.fromarray((a * (1 - t) + b * t).astype('uint8')).convert('RGBA')
    if n.endswith('-mini'):
        s = 360; bg = bg.resize((s, s)); im = im.crop(im.getbbox()); im.thumbnail((s - 26, s - 26), Image.LANCZOS); bg.alpha_composite(im, ((s - im.width) // 2, (s - im.height) // 2)); im = Image.new('RGBA', (s, s))
    bg.alpha_composite(im); o = os.path.join(sys.argv[1], n + '.webp'); bg.convert('RGB').save(o, quality=86, method=6); print(o, os.path.getsize(o) // 1024, 'КБ')
