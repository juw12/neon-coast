"""The Batam build as a small web site of its own, for trying it as an app before it is released:
    python tools/preview_site.py [folder]          (default: preview-site, next to the repo)
    python tools/preview_site.py app/desktop/site --app --hd     the same files for the installed app (app/)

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

--app lays the folder for the apps of app/ (the only place inside the repo it may lie; git ignores it): no sw.js,
since the app carries its own files, and index.html names the game's file in full (batam/index.html), because
the web view of an Android app answers an address without a file name with the first page again.
--hd takes the bigger build (NeonCoastHD.html: the picture from above, the further buildings, the heights).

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
    flags = {arg for arg in sys.argv[1:] if arg.startswith("--")}
    names = [arg for arg in sys.argv[1:] if not arg.startswith("--")]
    if flags - {"--app", "--hd"} or len(names) > 1:
        sys.exit(__doc__)
    in_app, bigger = "--app" in flags, "--hd" in flags
    out = Path(names[0]).resolve() if names else ROOT.parent / "preview-site"
    inside = out == ROOT or ROOT in out.parents
    if inside and not (in_app and out.parent.parent == ROOT / "app" and out.name in ("site", "www")):
        sys.exit("The folder must lie outside the repo (or be app/<name>/site or app/<name>/www, with --app).")
    game = ROOT / ("NeonCoastHD.html" if bigger else "NeonCoast.html")
    if not game.is_file():
        sys.exit(f"{game.name} is not there: run build.py first.")
    if out.exists():
        shutil.rmtree(out)
    app = out / "batam"
    (app / "icons").mkdir(parents=True)

    shutil.copyfile(game, app / "index.html")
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
    if not in_app:
        (app / "sw.js").write_text(worker, encoding="utf-8")

    first = "./batam/index.html#batam" if in_app else "./batam/#batam"
    (out / "index.html").write_text(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Play Neon Coast Batam</title><link rel="icon" href="data:,">'
        f'<meta http-equiv="refresh" content="0; url={first}"></head><body style="background:#080a18"><a href="{first}">Play Neon Coast Batam</a></body></html>\n',
        encoding="utf-8")

    (out / "measure").mkdir()
    shutil.copyfile(ROOT / "tools" / "batam_measure_page.html", out / "measure" / "index.html")

    total = sum(f.stat().st_size for f in out.rglob("*") if f.is_file())
    print(f"{out}: {sum(1 for f in out.rglob('*') if f.is_file())} files, {total:,} bytes, commit {commit}, {game.name}")


if __name__ == "__main__":
    main()
