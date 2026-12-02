from pathlib import Path
import json
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'screenshots' / 'after' / 'round29-live-downloads' / 'contact-sheet.png'
EVIDENCE = ROOT / 'screenshots' / 'after' / 'round29-live-downloads' / 'evidence.json'

data = json.loads(EVIDENCE.read_text(encoding='utf-8'))
items = []
for job in data['results']:
    if job.get('type') != 'image':
        continue
    for dl in job.get('downloads', []):
        items.append((job['id'] + ' #' + str(dl['index']), ROOT / dl['savedAs']))

cols = 5
cell_w, cell_h = 240, 180
rows = (len(items) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), '#f4f6f2')
draw = ImageDraw.Draw(sheet)
for i, (label, path) in enumerate(items):
    x = (i % cols) * cell_w
    y = (i // cols) * cell_h
    try:
        image = Image.open(path).convert('RGB')
        image.thumbnail((cell_w - 12, cell_h - 34))
        px = x + (cell_w - image.width) // 2
        py = y + 6 + (cell_h - 34 - image.height) // 2
        sheet.paste(image, (px, py))
    except Exception as exc:
        draw.text((x + 10, y + 40), 'unreadable: ' + str(exc)[:24], fill='#9b1c1c')
    draw.rectangle((x, y, x + cell_w - 1, y + cell_h - 1), outline='#c9d1c4')
    draw.text((x + 8, y + cell_h - 24), label, fill='#1f2933')

sheet.save(OUT)
print('SHEET ' + str(OUT) + ' images=' + str(len(items)))
