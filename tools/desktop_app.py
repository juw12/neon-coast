"""Neon Coast Batam as a desktop app, built from this commit:
    python tools/desktop_app.py [--out folder] [--no-smoke]        (default folder: dist, next to the repo)

What it does, in order:
  1. lays the game's files in app/desktop/site (tools/preview_site.py --app --hd: the bigger build, which an app
     can carry; run build.py first),
  2. fetches Electron and its packager (npm install in app/desktop; needs node and the internet),
  3. packs app/desktop into <folder>/NeonCoastBatam-<system>-<chip>/ with the game's icon,
  4. starts the packed app twice by itself (--self-test, see app/desktop/main.js) on one folder of saved data:
     the first start must reach the Batam map from its own files, start a game and draw it; the second must
     find what the first one saved. The two reports are written next to the app as self-test-1.json and -2.json.

The app is the same game as NeonCoast.html: nothing of the game lives in app/.
"""
import json
import platform
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app" / "desktop"
NAME = "NeonCoastBatam"


def run(command, cwd, **more):
    print("+", " ".join(str(part) for part in command), flush=True)
    return subprocess.run(command, cwd=cwd, shell=platform.system() == "Windows" and str(command[0]) in ("npm", "npx"), **more)


def packed_app(folder):
    if platform.system() == "Windows":
        return folder / f"{NAME}.exe"
    if platform.system() == "Darwin":
        return folder / f"{NAME}.app" / "Contents" / "MacOS" / NAME
    return folder / NAME


def self_test(program, out, profile, number):
    report = out / f"self-test-{number}.json"
    report.unlink(missing_ok=True)
    done = run([str(program), f"--self-test={report}", f"--profile={profile}"], cwd=out, timeout=600)
    if not report.is_file():
        sys.exit(f"start {number}: the app left with code {done.returncode} and wrote no report")
    seen = json.loads(report.read_text(encoding="utf-8"))
    play = seen.get("play") or {}
    print(f"start {number}: {'ok' if seen.get('ok') else 'FAILED'}, {seen.get('seconds', 0):.0f} s, map after {seen.get('loadSeconds', 0):.1f} s, "
          f"{play.get('rate', 0):.0f} pictures a second with {play.get('vehicles')} vehicles and {play.get('people')} people at {play.get('drawnAt')}, "
          f"drawn by {(seen.get('chip') or {}).get('drawnBy')}, Electron {seen['versions']['electron']} (Chrome {seen['versions']['chrome']})", flush=True)
    if seen.get("fault") or seen.get("faults"):
        print("   ", seen.get("fault"), seen.get("faults"))
    return seen


def main():
    args = sys.argv[1:]
    out = ROOT.parent / "dist"
    if "--out" in args:
        out = Path(args[args.index("--out") + 1]).resolve()
    if out == ROOT or ROOT in out.parents:
        sys.exit("The folder must lie outside the repo.")
    out.mkdir(parents=True, exist_ok=True)

    laid = run([sys.executable, str(ROOT / "tools" / "preview_site.py"), str(APP / "site"), "--app", "--hd"], cwd=ROOT)
    if laid.returncode:
        sys.exit(laid.returncode)
    if run(["npm", "install", "--no-audit", "--no-fund"], cwd=APP).returncode:
        sys.exit("npm install failed")
    system = {"Windows": "win32", "Darwin": "darwin", "Linux": "linux"}[platform.system()]
    chip = "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "x64"
    icon = APP / ("icon.ico" if system == "win32" else "icon.png")
    packing = ["npx", "electron-packager", ".", NAME, f"--platform={system}", f"--arch={chip}", f"--out={out}", "--overwrite", "--asar",
               f"--icon={icon}", "--app-copyright=MIT licence. Map data by OpenStreetMap contributors."]
    if run(packing, cwd=APP).returncode:
        sys.exit("packing failed")
    folder = out / f"{NAME}-{system}-{chip}"
    program = packed_app(folder)
    if not program.is_file():
        sys.exit(f"{program} was not made")
    files = [f for f in folder.rglob("*") if f.is_file()]
    print(f"{folder}: {len(files)} files, {sum(f.stat().st_size for f in files):,} bytes; the game inside is {(APP / 'site' / 'batam' / 'index.html').stat().st_size:,} bytes")

    if "--no-smoke" in args:
        return
    profile = Path(tempfile.mkdtemp(prefix="neon-coast-batam-smoke-"))
    try:
        first = self_test(program, out, profile, 1)
        second = self_test(program, out, profile, 2)
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    kept = sorted(set(first.get("atEnd", {}).get("stored", [])) & set(second.get("atStart", {}).get("stored", [])))
    print(f"saved by the first start and found by the second: {kept}")
    faults = []
    if not first.get("ok"):
        faults.append("the first start failed")
    if not second.get("ok"):
        faults.append("the second start failed")
    if first.get("atStart", {}).get("stored"):
        faults.append("the first start was not a new player")
    if not kept:
        faults.append("the second start found nothing the first had saved")
    if faults:
        sys.exit("FAILED: " + "; ".join(faults))
    print("PASS: the packed app starts from its own files, plays the Batam map, and keeps what it saved")


if __name__ == "__main__":
    main()
