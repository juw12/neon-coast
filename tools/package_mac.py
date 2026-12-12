"""Bundle the locally built HD site with an unpacked darwin Electron distribution."""
import plistlib
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
DESKTOP = ROOT / 'app/desktop'


def run(*args):
    subprocess.run(args, check=True)


def package(runtime, destination):
    name = 'Neon Coast Batam'
    if destination.exists():
        raise FileExistsError(destination)
    run(sys.executable, ROOT / 'build.py')
    run(sys.executable, ROOT / 'tools/preview_site.py', DESKTOP / 'site', '--app', '--hd')
    run('cp', '-cR', runtime / 'Electron.app', destination)
    contents = destination / 'Contents'
    resources = contents / 'Resources'
    app = resources / 'app'
    app.mkdir()
    for file in ['main.js', 'package.json', 'icon.png']:
        shutil.copy2(DESKTOP / file, app / file)
    shutil.copytree(DESKTOP / 'site', app / 'site')
    for file in ['LICENSE', 'LICENSES.chromium.html']:
        if (runtime / file).exists():
            shutil.copy2(runtime / file, resources / file)
    (resources / 'default_app.asar').unlink()
    with TemporaryDirectory() as folder:
        icons = Path(folder) / 'NeonCoast.iconset'
        icons.mkdir()
        for size in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                suffix = '@2x' if scale == 2 else ''
                out = icons / f'icon_{size}x{size}{suffix}.png'
                run('sips', '-Z', str(size * scale), DESKTOP / 'icon.png', '--out', out)
        run('iconutil', '-c', 'icns', icons, '-o', resources / 'NeonCoast.icns')
    plist = contents / 'Info.plist'
    info = plistlib.loads(plist.read_bytes())
    info.update(CFBundleName=name, CFBundleDisplayName=name,
                CFBundleIdentifier='dev.juw12.neoncoast.batam',
                CFBundleIconFile='NeonCoast.icns', CFBundleExecutable=name,
                CFBundleShortVersionString='0.29.0', CFBundleVersion='29',
                LSApplicationCategoryType='public.app-category.racing-games')
    info.pop('ElectronAsarIntegrity', None)
    plist.write_bytes(plistlib.dumps(info))
    (contents / 'MacOS/Electron').rename(contents / 'MacOS' / name)
    run('codesign', '--force', '--deep', '--sign', '-', destination)
    run('codesign', '--verify', '--deep', '--strict', destination)


if __name__ == '__main__':
    package(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
