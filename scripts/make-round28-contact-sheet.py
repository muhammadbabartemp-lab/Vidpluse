"""Build a review contact sheet from the ROUND 28 real Google Flow outputs."""
import json
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EVIDENCE = os.path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'evidence.json')
OUT = os.path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'contact-sheet-final.png')

with open(EVIDENCE, 'r', encoding='utf-8') as fh:
    evidence = json.load(fh)

items = []
for style in evidence.get('styles', []):
    for idx, image_path in enumerate(style.get('paths', []), start=1):
        items.append((style.get('name', style.get('slug', '')), idx, image_path))

CELL_W, CELL_H = 320, 208
COLS = 4
ROWS = max(1, (len(items) + COLS - 1) // COLS)
sheet = Image.new('RGB', (COLS * CELL_W, ROWS * CELL_H), (16, 18, 22))
draw = ImageDraw.Draw(sheet)

for pos, (name, idx, image_path) in enumerate(items):
    x = (pos % COLS) * CELL_W
    y = (pos // COLS) * CELL_H
    try:
        img = Image.open(image_path).convert('RGB')
        img.thumbnail((CELL_W - 12, CELL_H - 34))
        sheet.paste(img, (x + (CELL_W - img.width) // 2, y + 4))
    except Exception as exc:
        draw.text((x + 8, y + 40), 'UNREADABLE: ' + str(exc)[:40], fill=(255, 120, 120))
    draw.text((x + 8, y + CELL_H - 26), f'{name} #{idx}', fill=(190, 255, 0))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
sheet.save(OUT)
print('CONTACT_SHEET ' + OUT + ' items=' + str(len(items)))
