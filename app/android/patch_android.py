"""Makes the Android project that "npx cap add android" wrote into Neon Coast Batam:
    python patch_android.py [version code]        (run in app/android, after "npx cap add android")

  - MainActivity.java of this folder replaces the generated one (whole screen, screen stays on),
  - the game's icon replaces the generated launcher icon at every density,
  - the first picture while the app starts is the game's dark blue, not the framework's logo,
  - the version is the one of package.json, the version code the number given (a newer build installs over an older),
  - the game is shown lying down (either way round), as it is laid out and tested for a phone,
  - a release build is not stopped by the framework's own lint findings.
Each step says what it changed and stops the build if the generated project no longer looks as expected.
"""
import json
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
PROJECT = HERE / "android" / "app"
MAIN = PROJECT / "src" / "main"


def swap(path, pattern, new, what):
    text = path.read_text(encoding="utf-8")
    text, count = re.subn(pattern, lambda found: new, text, count=1, flags=re.S)
    if count != 1:
        sys.exit(f"{path}: {what} was not found")
    path.write_text(text, encoding="utf-8")
    print(f"{path.relative_to(HERE)}: {what}")


def main():
    code = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    version = json.loads((HERE / "package.json").read_text(encoding="utf-8"))["version"]
    package = json.loads((HERE / "capacitor.config.json").read_text(encoding="utf-8"))["appId"]

    activity = MAIN / "java" / Path(*package.split(".")) / "MainActivity.java"
    if not activity.is_file():
        sys.exit(f"{activity} was not generated")
    shutil.copyfile(HERE / "MainActivity.java", activity)
    print(f"{activity.relative_to(HERE)}: replaced")

    icon = ROOT / "icons" / "icon-192.png"
    folders = sorted(folder for folder in (MAIN / "res").glob("mipmap-*dpi") if folder.is_dir())
    if not folders:
        sys.exit("no launcher icon folders were generated")
    for folder in folders:
        for old in folder.glob("ic_launcher*.png"):
            old.unlink()
        shutil.copyfile(icon, folder / "ic_launcher.png")
        shutil.copyfile(icon, folder / "ic_launcher_round.png")
    for adaptive in (MAIN / "res").glob("mipmap-anydpi*"):
        shutil.rmtree(adaptive)                      # it pointed at the generated foreground picture
    print(f"launcher icon: {icon.name} in {len(folders)} folders")

    (MAIN / "res" / "values" / "neon_coast.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="neon_coast_night">#080a18</color>\n</resources>\n', encoding="utf-8")
    swap(MAIN / "res" / "values" / "styles.xml", r"@drawable/splash", "@color/neon_coast_night", "the first picture is the game's dark blue")

    swap(MAIN / "AndroidManifest.xml", r'android:name="[\w.]*MainActivity"',
         'android:name=".MainActivity"\n            android:screenOrientation="sensorLandscape"', "the game lies down, either way round")

    gradle = PROJECT / "build.gradle"
    swap(gradle, r"versionCode \d+", f"versionCode {code}", f"version code {code}")
    swap(gradle, r'versionName "[^"]*"', f'versionName "{version}"', f"version {version}")
    swap(gradle, r"\nandroid \{\n", "\nandroid {\n    lint {\n        checkReleaseBuilds false\n        abortOnError false\n    }\n", "lint does not stop a release build")


if __name__ == "__main__":
    main()
