"""Does the judge of check 5 look at the pictures? python tools/batam_judge_audit.py [repo] [result.json]

After python test/batam.py has taken its ten pictures (test/shots/batam/judge, the answers in judge-key.json),
this gives the same ten pictures to the same judge (OpenCode) under new, random names, in a new empty folder.
Which is which is held in this program's memory until the judge has answered, so an answer cannot be read
from any file. It prints how many were named right. It is a recorder, not a gate, and holds no limit."""
import importlib.util
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else REPO / "test" / "batam-judge-audit-result.json"
spec = importlib.util.spec_from_file_location("batam_suite", REPO / "test" / "batam.py")
suite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(suite)

key = json.loads((REPO / "test" / "shots" / "batam" / "judge-key.json").read_text(encoding="utf-8"))
folder = REPO / "test" / "shots" / "batam" / "judge"
random.seed(os.urandom(8))
old = sorted(key)
new = [f"{n:02d}.png" for n in random.sample(range(11, 100), len(old))]
random.shuffle(old)
secret = dict(zip(new, old))                      # new name -> old name, in memory only
room = Path(tempfile.mkdtemp(prefix="batam-judge-audit-"))
for fresh, was in secret.items():
    shutil.copy(folder / was, room / fresh)
files = sorted(secret)
prompt = suite.JUDGE_PROMPT.format(
    files=", ".join(files),
    places="\n".join(f"- {k}: {words}" for k, words in suite.PLACES.items()),
    keys=", ".join(suite.PLACES),
).replace('"', "'").replace("\n", " ")
command = 'opencode run --archived {attach} "{prompt}"'.format(prompt=prompt, attach=" ".join(f"-f {name}" for name in files))
said_path = OUT.with_suffix(".reply.txt")
with open(said_path, "w", encoding="utf-8", errors="replace") as said_file:
    judge = subprocess.Popen(command, cwd=room, shell=True, stdout=said_file, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
    try:
        judge.wait(timeout=480)
        timed_out = False
    except subprocess.TimeoutExpired:
        subprocess.run(["taskkill", "/PID", str(judge.pid), "/T", "/F"], capture_output=True)
        timed_out = True
reply = said_path.read_text(encoding="utf-8", errors="replace")
if timed_out:
    reply += "\nthe judge did not answer in 8 minutes"
answers = {}
for found in re.finditer(r"""['"](\d\d\.png)['"]\s*:\s*['"]([a-z]+)['"]""", reply):
    answers[found.group(1)] = found.group(2)
right = [name for name in files if answers.get(name) == key[secret[name]]]
report = {"named": len(answers), "right": len(right), "of": len(files),
          "wrong": {name: f"{key[secret[name]]} (was {secret[name]}) called {answers.get(name)}" for name in files if name not in right},
          "names": secret, "reply": reply[-1500:]}
OUT.write_text(json.dumps(report, indent=1), encoding="utf-8")
print(json.dumps(report, indent=1))
