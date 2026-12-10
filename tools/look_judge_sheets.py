"""Build the five judge sheets of one version of the Batam look from the pictures of the look check.

    python tools/look_judge_sheets.py <folder with look-*.png somewhere inside> <tag> [--only e] [--quality 85] [--out <folder>]

Sheets A to D are four pictures each, two by two, 960 by 540 a cell. Sheet E is cut from the four pictures of
sheet A with the boxes below. The boxes are the same for every version, so nothing is chosen per version.
"""
import argparse
from pathlib import Path

from PIL import Image

REPO = Path(__file__).parent / "neon-coast"
CELL = (960, 540)
SETS = {
    "a": ["look-judge-foot", "look-judge-foot-front", "look-judge-bike", "look-judge-bike-rear"],
    "b": ["look-judge-trees", "look-judge-trees-ahead", "look-judge-wood", "look-judge-wood-ahead"],
    "c": ["look-noon", "look-dusk", "look-night", "look-judge-trees-dusk"],
    "d": ["look-sedan", "look-pickup-rear", "look-van", "look-police"],
}
# left, top, right, bottom in the 1280 by 720 picture; every box is 16 to 9
CROPS = {
    "look-judge-foot-front": (448, 290, 880, 533),
    "look-judge-foot": (400, 290, 832, 533),
    "look-judge-bike": (470, 312, 822, 510),
    "look-judge-bike-rear": (465, 300, 817, 498),
}


def find(folder, name):
    matches = sorted(Path(folder).rglob(f"{name}.png"))
    if not matches:
        raise SystemExit(f"no {name}.png under {folder}")
    return matches[0]


def sheet(pictures, out, quality):
    canvas = Image.new("RGB", (CELL[0] * 2, CELL[1] * 2))
    for index, picture in enumerate(pictures):
        canvas.paste(picture.resize(CELL, Image.LANCZOS), ((index % 2) * CELL[0], (index // 2) * CELL[1]))
    canvas.save(out, quality=quality)
    return Path(out).stat().st_size


parser = argparse.ArgumentParser()
parser.add_argument("folder")
parser.add_argument("tag")
parser.add_argument("--only", default="abcde")
parser.add_argument("--quality", type=int, default=90)
parser.add_argument("--out", default=str(REPO / "hone/judge"))
args = parser.parse_args()

for letter in args.only:
    if letter == "e":
        pictures = [Image.open(find(args.folder, name)).convert("RGB").crop(CROPS[name]) for name in SETS["a"]]
    else:
        pictures = [Image.open(find(args.folder, name)).convert("RGB") for name in SETS[letter]]
    out = Path(args.out) / f"bl-{args.tag}-sheet-{letter}.jpg"
    print(out.name, sheet(pictures, out, args.quality), "bytes")
