"""Check 5 of test/batam.py for a person: a page with the ten unlabelled pictures and the eight places.
    python tools/batam_judge_page.py [shots] [out]
        shots   the folder test/batam.py left (default test/shots/batam): judge/NN.png and judge-key.json
        out     where the page goes (default <shots>/judge-page): index.html and the ten pictures

The pass line wants a judge that is not the builder. With no model to ask (see tools/batam_judge.py) the best
judge is somebody who knows Batam. The page shows each picture with no name, takes one of the eight places for
each, and then says how many are right (8 of 10 pass). The answers are in the page only as a hash of file and
place with a salt, so they are not read by accident; anybody who wants to cheat can.
"""
import ast
import hashlib
import json
import secrets
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def places():
    # the list of test/batam.py, read without running it
    tree = ast.parse((ROOT / "test" / "batam.py").read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", "") == "PLACES":
            return ast.literal_eval(node.value)
    sys.exit("test/batam.py: PLACES was not found.")


PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Neon Coast Batam: which place is this?</title>
<style>
body { margin: 0 auto; max-width: 760px; padding: 16px; font: 16px/1.45 system-ui, sans-serif; background: #10141a; color: #e8ecf1; }
h1 { font-size: 22px; } img { width: 100%; height: auto; border-radius: 8px; display: block; }
section { margin: 0 0 28px; } select, button { font: inherit; padding: 10px; width: 100%; margin-top: 8px; border-radius: 8px; }
button { background: #2bb673; color: #06120b; border: 0; font-weight: 600; }
#out { font-size: 19px; margin: 16px 0 60px; white-space: pre-wrap; }
.right { outline: 3px solid #2bb673; } .wrong { outline: 3px solid #e5484d; }
</style></head><body>
<h1>Which place is this?</h1>
<p>Ten pictures from the Batam map of Neon Coast, with no names. Each shows one of eight places; a place can come up twice.
Pick one for every picture, then press the button. Eight of ten right is a pass.</p>
<div id="list"></div>
<button id="go">How many did I get?</button>
<div id="out"></div>
<script>
const FILES = __FILES__, PLACES = __PLACES__, SALT = "__SALT__", KEY = __KEY__, NEEDS = __NEEDS__;
const hash = text => { let h = 2166136261; for (const c of text) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
const list = document.getElementById('list');
for (const file of FILES) {
  const part = document.createElement('section');
  part.innerHTML = '<img loading="lazy" src="' + file + '" alt="picture ' + file.slice(0, 2) + '"><select id="s' + file + '"><option value="">Picture ' + file.slice(0, 2) + ': which place?</option>' +
    Object.entries(PLACES).map(([k, text]) => '<option value="' + k + '">' + text + '</option>').join('') + '</select>';
  list.appendChild(part);
}
document.getElementById('go').onclick = () => {
  let right = 0, open = 0;
  const line = [];
  for (const file of FILES) {
    const pick = document.getElementById('s' + file);
    pick.classList.remove('right', 'wrong');
    if (!pick.value) { open++; continue; }
    const ok = hash(SALT + '|' + file + '|' + pick.value) === KEY[file];
    pick.classList.add(ok ? 'right' : 'wrong');
    if (ok) right++;
    line.push(file.slice(0, 2) + ' ' + pick.value + (ok ? ' right' : ' wrong'));
  }
  document.getElementById('out').textContent = open ? open + ' pictures have no answer yet.' :
    right + ' of ' + FILES.length + ' right: ' + (right >= NEEDS ? 'PASS' : 'FAIL') + ' (' + NEEDS + ' needed).\\nTo report it, copy this line:\\n' + line.join(', ');
};
</script></body></html>
"""


def fnv(text):
    value = 2166136261
    for letter in text:
        value ^= ord(letter)
        value = (value * 16777619) & 0xFFFFFFFF
    return value


def main():
    shots = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "test" / "shots" / "batam"
    out = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else shots / "judge-page"
    key = json.loads((shots / "judge-key.json").read_text(encoding="utf-8"))
    files = sorted(key)
    missing = [name for name in files if not (shots / "judge" / name).is_file()]
    if len(files) != 10 or missing:
        sys.exit(f"{shots}: ten pictures and their key are needed (run test/batam.py first); {len(files)} in the key, missing {missing}")
    named = places()
    unknown = sorted(set(key.values()) - set(named))
    if unknown:
        sys.exit(f"the key names places the list does not have: {unknown}")
    out.mkdir(parents=True, exist_ok=True)
    for name in files:
        shutil.copyfile(shots / "judge" / name, out / name)
    salt = secrets.token_hex(8)
    needs = 8
    page = (PAGE.replace("__FILES__", json.dumps(files)).replace("__PLACES__", json.dumps(named)).replace("__SALT__", salt)
            .replace("__KEY__", json.dumps({name: fnv(f"{salt}|{name}|{key[name]}") for name in files})).replace("__NEEDS__", str(needs)))
    (out / "index.html").write_text(page, encoding="utf-8")
    digest = hashlib.sha256(b"".join((out / name).read_bytes() for name in files)).hexdigest()[:12]
    print(f"{out / 'index.html'}: ten pictures (sha256 of the ten together {digest}), {len(named)} places, {needs} of 10 pass")


if __name__ == "__main__":
    main()
