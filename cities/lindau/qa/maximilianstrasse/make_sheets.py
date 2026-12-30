from PIL import Image, ImageDraw, ImageFont
import json, os

import os as _os
ROOT = _os.path.dirname(_os.path.dirname(_os.path.dirname(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))))
QA = f"{ROOT}/cities/lindau/qa/maximilianstrasse"
SHOTS = _os.environ.get("CAPTURE_DIR", "/tmp/opencode/shots")
PHASES = ("before", "after", "current", "furniture")
for phase in PHASES:
    os.makedirs(f"{QA}/{phase}", exist_ok=True)
shots = json.load(open(f"{QA}/shots.json"))["shots"]
refs = json.load(open(f"{ROOT}/cities/lindau/research/refs/maximilianstrasse/metadata.json"))["references"]
ref_by_id = {r["id"]: r for r in refs}

for phase in PHASES:
    for s in shots:
        raw = f"{SHOTS}/{phase}/{s['id']}.png"
        dst = f"{QA}/{phase}/{s['id']}.jpg"
        if os.path.exists(raw):
            Image.open(raw).convert("RGB").save(dst, "JPEG", quality=88, optimize=True)
        elif not os.path.exists(dst):
            raise SystemExit(f"missing {raw} and {dst}")

try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16)
    small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
except Exception:
    font = ImageFont.load_default()
    small = ImageFont.load_default()

pairs = [
    ("maximilian-01", "ref_01_panoramax_c8022312"),
    ("maximilian-02", "ref_05_mapillary_142640907824813"),
    ("maximilian-03", "ref_03_panoramax_0078d5ee"),
    ("maximilian-04", "ref_04_panoramax_b99848b0"),
    ("maximilian-05", "ref_06_mapillary_1629504927438104"),
    ("maximilian-06", "ref_02_panoramax_fd8a5158"),
]

def fit(im, w, h):
    im = im.convert("RGB")
    scale = min(w / im.width, h / im.height)
    out = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)
    bg = Image.new("RGB", (w, h), "#14171c")
    bg.paste(out, ((w - out.width) // 2, (h - out.height) // 2))
    return bg

# 3-column comparison: reference | current (pre-furniture) | with furniture
TW, TH, LH = 440, 248, 42
sheet = Image.new("RGB", (3 * TW, len(pairs) * (TH + LH)), "#20242b")
d = ImageDraw.Draw(sheet)
for row, (sid, rid) in enumerate(pairs):
    y0 = row * (TH + LH)
    ref = ref_by_id[rid]
    ref_im = Image.open(f"{ROOT}/cities/lindau/{ref['file']}")
    current = Image.open(f"{QA}/current/{sid}.jpg")
    furniture = Image.open(f"{QA}/furniture/{sid}.jpg")
    for col, (im, title) in enumerate((
        (ref_im, f"REFERENCE  {ref['source']} / {ref['author']} ({ref['captured_at'][:10]}, CC BY-SA 4.0)"),
        (current, f"CURRENT  {sid} (built world before streetscape pass)"),
        (furniture, f"WITH FURNITURE  {sid} (streetscape + GLB fixes)"),
    )):
        tile = fit(im, TW, TH)
        x = col * TW
        sheet.paste(tile, (x, y0))
        d.text((x + 10, y0 + TH + 11), title, fill="white", font=small)
sheet.save(f"{QA}/comparison.png", optimize=True)

# 2-column current/furniture with camera poses
TW2, TH2, LH2 = 640, 360, 30
sheet2 = Image.new("RGB", (2 * TW2, len(shots) * (TH2 + LH2)), "#20242b")
d2 = ImageDraw.Draw(sheet2)
for row, s in enumerate(shots):
    y0 = row * (TH2 + LH2)
    for col, phase in enumerate(("current", "furniture")):
        im = Image.open(f"{QA}/{phase}/{s['id']}.jpg")
        tile = fit(im, TW2, TH2)
        x = col * TW2
        sheet2.paste(tile, (x, y0))
        label = f"{phase.upper()}  {s['id']}  pos={s['pos']} target={s['target']}"
        d2.text((x + 10, y0 + TH2 + 7), label, fill="white", font=small)
sheet2.save(f"{QA}/current-furniture.png", optimize=True)

# 2-column earlier before/after pass (kept for the prior comparison)
sheet2b = Image.new("RGB", (2 * TW2, len(shots) * (TH2 + LH2)), "#20242b")
d2b = ImageDraw.Draw(sheet2b)
for row, s in enumerate(shots):
    y0 = row * (TH2 + LH2)
    for col, phase in enumerate(("before", "after")):
        im = Image.open(f"{QA}/{phase}/{s['id']}.jpg")
        tile = fit(im, TW2, TH2)
        x = col * TW2
        sheet2b.paste(tile, (x, y0))
        label = f"{phase.upper()}  {s['id']}  pos={s['pos']} target={s['target']}"
        d2b.text((x + 10, y0 + TH2 + 7), label, fill="white", font=small)
sheet2b.save(f"{QA}/before-after.png", optimize=True)

# contact sheet of all seven reference photos
cols = 3
rows = (len(refs) + cols - 1) // cols
sheet3 = Image.new("RGB", (cols * TW, rows * (TH + LH)), "#20242b")
d3 = ImageDraw.Draw(sheet3)
for i, ref in enumerate(refs):
    x, y = (i % cols) * TW, (i // cols) * (TH + LH)
    im = Image.open(f"{ROOT}/cities/lindau/{ref['file']}")
    sheet3.paste(fit(im, TW, TH), (x, y))
    d3.text((x + 10, y + TH + 5), os.path.basename(ref["file"]), fill="white", font=small)
    d3.text((x + 10, y + TH + 21), f"{ref['source']} / {ref['author']} / CC BY-SA 4.0", fill="#b9c2cf", font=small)
sheet3.save(f"{QA}/references.png", optimize=True)
print("wrote comparison.png, current-furniture.png, before-after.png and references.png")
