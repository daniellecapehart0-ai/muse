#!/usr/bin/env python3
"""
Turn a wardrobe plan (what Claude worked out from your photos and pins) into a MUSE import file.

  python3 tools/wardrobe/build_import.py plan.json --out muse-wardrobe-import.json [--base backup.json]

plan.json:
{
  "items": [ {"key": "black-jeans", "photo": "clean/IMG_1.webp", "name": "Black wide-leg jeans", "category": "bottom",
              "itemType": "jeans", "color": "black", "brand": "", "size": "", "seasons": ["fall","winter","spring"],
              "warmth": 3, "occasions": ["casual","school"], "styleTags": ["minimal"], "rainOk": true, "notes": ""} ],
  "looks": [ {"name": "Cozy coffee run", "items": ["black-jeans", "<existing closet item id>"], "occasions": ["casual"],
              "seasons": ["fall"], "tempMin": 40, "tempMax": 58, "rainOk": true, "source": "claude",
              "inspiration": "Why it works…", "notes": "", "photo": "optional photo of you wearing it"} ],
  "worn": [ {"look": "Cozy coffee run", "date": "2026-11-20", "occasion": "casual"} ],
  "plan": [ {"look": "Cozy coffee run", "date": "2026-12-01", "occasion": "school"} ],
  "pins": [ {"photo": "pins/1.jpg", "note": "Oversized blazer + straight jeans", "tags": ["fall"]} ]
}
Look "items" can name an item key from this plan, or the id of a piece already in MUSE
(from a backup the person exported; pass it with --base so names can be used too).
"""
import argparse, base64, io, json, mimetypes, os, sys, uuid
from datetime import datetime, timezone

CATS = {'top','bottom','dress','outerwear','shoes','bag','accessory','jewelry','activewear','loungewear','swim','other'}


def data_url(path, max_side=None):
    if max_side:
        from PIL import Image, ImageOps
        im = ImageOps.exif_transpose(Image.open(path))
        im.thumbnail((max_side, max_side))
        buf = io.BytesIO()
        if im.mode in ('RGBA', 'LA'):
            im.save(buf, 'WEBP', quality=84); mime = 'image/webp'
        else:
            im.convert('RGB').save(buf, 'JPEG', quality=84); mime = 'image/jpeg'
        return f'data:{mime};base64,' + base64.b64encode(buf.getvalue()).decode()
    mime = mimetypes.guess_type(path)[0] or 'image/webp'
    with open(path, 'rb') as f:
        return f'data:{mime};base64,' + base64.b64encode(f.read()).decode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('plan'); ap.add_argument('--out', required=True); ap.add_argument('--base')
    a = ap.parse_args()
    plan = json.load(open(a.plan))
    root = os.path.dirname(os.path.abspath(a.plan))
    p = lambda f: f if os.path.isabs(f) else os.path.join(root, f)
    base = json.load(open(a.base)) if a.base else {}
    existing = {c['id']: c for c in base.get('closetItems', [])}
    by_name = {c['name'].strip().lower(): c['id'] for c in existing.values()}
    now = int(datetime.now(timezone.utc).timestamp() * 1000)
    out = {'app': 'MUSE', 'version': 1, 'madeBy': 'Claude', 'exportedAt': datetime.now(timezone.utc).isoformat(),
           'products': [], 'closetItems': [], 'looks': [], 'wardrobeDays': [], 'stylePins': [], 'images': []}
    keys, problems = {}, []

    def image(path, max_side=None):
        iid = str(uuid.uuid4())
        out['images'].append({'id': iid, 'type': '', 'data': data_url(p(path), max_side)})
        return iid

    for i, it in enumerate(plan.get('items', [])):
        cid = str(uuid.uuid4()); keys[it.get('key') or it['name']] = cid
        if it.get('category') not in CATS: problems.append(f"item {it['name']}: category {it.get('category')!r} → other")
        rec = {k: it.get(k) for k in ('name','category','itemType','color','brand','size','seasons','warmth','occasions','styleTags','rainOk','notes','favorite') if it.get(k) is not None}
        rec.update(id=cid, imageId=image(it['photo']) if it.get('photo') else None, createdAt=now + i, updatedAt=now + i)
        out['closetItems'].append(rec)

    def ref(x):
        if x in keys: return keys[x]
        if x in existing: return x
        if x.strip().lower() in by_name: return by_name[x.strip().lower()]
        problems.append(f'unknown piece {x!r}'); return None

    look_ids = {}
    for i, lk in enumerate(plan.get('looks', [])):
        lid = str(uuid.uuid4()); look_ids[lk.get('key') or lk['name']] = lid
        ids = [r for r in (ref(x) for x in lk.get('items', [])) if r]
        if not ids: problems.append(f"look {lk['name']}: no pieces")
        rec = {k: lk.get(k) for k in ('name','occasions','seasons','tempMin','tempMax','rainOk','inspiration','notes','favorite') if lk.get(k) is not None}
        rec.update(id=lid, itemIds=ids, source=lk.get('source', 'claude'), coverImageId=image(lk['photo'], 1400) if lk.get('photo') else None, createdAt=now + i, updatedAt=now + i)
        out['looks'].append(rec)

    for status, rows in (('worn', plan.get('worn', [])), ('planned', plan.get('plan', []))):
        for d in rows:
            lid = look_ids.get(d['look'])
            if not lid: problems.append(f"day {d['date']}: unknown look {d['look']!r}"); continue
            out['wardrobeDays'].append({'id': str(uuid.uuid4()), 'date': d['date'], 'lookId': lid, 'status': status, 'occasion': d.get('occasion', ''), 'note': d.get('note', ''), 'createdAt': now, 'updatedAt': now})

    for i, pin in enumerate(plan.get('pins', [])):
        out['stylePins'].append({'id': str(uuid.uuid4()), 'imageId': image(pin['photo'], 1200), 'note': pin.get('note', ''), 'tags': pin.get('tags', []), 'sourceUrl': pin.get('sourceUrl', ''), 'createdAt': now + i, 'updatedAt': now + i})

    json.dump(out, open(a.out, 'w'))
    mb = os.path.getsize(a.out) / 1e6
    print(f"{len(out['closetItems'])} pieces · {len(out['looks'])} outfits · {len(out['wardrobeDays'])} days · {len(out['stylePins'])} pins · {mb:.1f} MB -> {a.out}")
    for x in problems: print('WARN', x)


if __name__ == '__main__':
    main()
