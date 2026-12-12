"""The Batam build as a small web site of its own, for trying it as an app before it is released:
    python tools/preview_site.py [folder]          (default: preview-site, next to the repo)

The game is one file and plays from a folder. As an app it needs a web address: only there can a phone or a
PC install it with its own icon, and only there does it open without a network after the first visit. The
released game has such an address (GitHub Pages serves the main branch). This branch is not released, so
this script lays the same few files in a folder that any static host can serve:

    index.html                      sends the visitor to batam/#batam
    batam/index.html                the build of this commit (NeonCoast.html), byte for byte
    batam/manifest.webmanifest      as in the repo, but named "Neon Coast Batam" and starting on the Batam map
    batam/sw.js                     as in the repo, with a cache name of its own and this folder's file list
    batam/icons/                    as in the repo
    measure/index.html              tools/batam_measure_page.html: gate B5 of test/batam_busy.py on the visitor's own
                                    device (the busiest hour against steady, three rounds each, about three minutes)

The game sits in a folder as its index.html, so its address ends in a slash and has no ".html" in it.
Cloudflare Pages answers an address ending in ".html" with a redirect to the same without it, and a page
stored from a redirect cannot be opened by an installed app that has no network.

It was put on Cloudflare Pages with:  npx wrangler pages deploy <folder> --project-name neon-coast-batam
The sync server (server/worker.js) lists that address among the pages that may talk to it.
"""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = ["./", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png"]


def main():
    out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT.parent / "preview-site"
    if out == ROOT or ROOT in out.parents:
        sys.exit("The folder must lie outside the repo.")
    if out.exists():
        shutil.rmtree(out)
    app = out / "batam"
    (app / "icons").mkdir(parents=True)

    shutil.copyfile(ROOT / "NeonCoast.html", app / "index.html")
    for icon in sorted((ROOT / "icons").glob("*.png")):
        shutil.copyfile(icon, app / "icons" / icon.name)

    manifest = json.loads((ROOT / "manifest.webmanifest").read_text(encoding="utf-8"))
    manifest.update({
        "name": "Neon Coast Batam", "short_name": "Batam",
        "description": "Drive the real island of Batam: carry on where you stopped, on any phone or PC.",
        "id": "./", "start_url": "./#batam", "scope": "./",
    })
    manifest.pop("shortcuts", None)
    (app / "manifest.webmanifest").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip() or "preview"
    worker = (ROOT / "sw.js").read_text(encoding="utf-8")
    worker, named = re.subn(r"const CACHE = '[^']+';", f"const CACHE = 'neon-coast-batam-{commit}';", worker)
    listed = "const FILES = [\n" + "".join(f"  '{name}',\n" for name in FILES) + "];"
    worker, relisted = re.subn(r"const FILES = \[.*?\];", lambda found: listed, worker, flags=re.S)
    if named != 1 or relisted != 1:
        sys.exit("sw.js: the cache name or the list of files was not found.")
    for name in FILES[1:]:
        if not (app / name).is_file():
            sys.exit(f"sw.js would list {name}, which is not in the folder.")
    (app / "sw.js").write_text(worker, encoding="utf-8")

    (out / "index.html").write_text(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Play Neon Coast Batam</title><link rel="icon" href="data:,">'
        '<meta http-equiv="refresh" content="0; url=./batam/#batam"></head><body><a href="./batam/#batam">Play Neon Coast Batam</a></body></html>\n',
        encoding="utf-8")

    (out / "measure").mkdir()
    shutil.copyfile(ROOT / "tools" / "batam_measure_page.html", out / "measure" / "index.html")

    total = sum(f.stat().st_size for f in out.rglob("*") if f.is_file())
    print(f"{out}: {sum(1 for f in out.rglob('*') if f.is_file())} files, {total:,} bytes, commit {commit}")


if __name__ == "__main__":
    main()
