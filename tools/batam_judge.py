"""A separate judge for check 5 of test/batam.py: sends the unlabelled pictures in the current folder to a vision
model through the GitHub Models API and prints one JSON object {"NN.png": "key"}.

  BATAM_JUDGE="<python> tools/batam_judge.py {files}"      (the prompt comes from BATAM_JUDGE_PROMPT or the default)

It sees the pictures and the list of eight places, nothing else: no file of answers is in its folder.
The token is `gh auth token` (or GITHUB_TOKEN); the model is BATAM_JUDGE_MODEL (default openai/gpt-4o).
One picture per call, so one bad call loses one picture, not ten."""
import base64
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

URL = "https://models.github.ai/inference/chat/completions"
MODEL = os.environ.get("BATAM_JUDGE_MODEL", "openai/gpt-4o")
PLACES = json.loads(os.environ["BATAM_JUDGE_PLACES"]) if os.environ.get("BATAM_JUDGE_PLACES") else None


def token():
    if os.environ.get("GITHUB_TOKEN"):
        return os.environ["GITHUB_TOKEN"]
    return subprocess.run(["gh", "auth", "token"], capture_output=True, text=True).stdout.strip()


def ask(key, name, places):
    picture = base64.b64encode(open(name, "rb").read()).decode()
    words = (
        "This is a screenshot from a low-polygon 3D driving game whose map is Batam island, Indonesia. "
        "It shows ONE of the places below. Say which one.\n\n"
        + "\n".join(f"- {k}: {text}" for k, text in places.items())
        + "\n\nAnswer with nothing but one of these keys: " + ", ".join(places)
    )
    body = {
        "model": MODEL,
        "temperature": 0,
        "max_tokens": 20,
        "messages": [{"role": "user", "content": [
            {"type": "text", "text": words},
            {"type": "image_url", "image_url": {"url": "data:image/png;base64," + picture}},
        ]}],
    }
    request = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=120) as reply:
                said = json.loads(reply.read())["choices"][0]["message"]["content"]
            found = re.search("|".join(places), said.lower())
            # an answer that names none of the places is no answer (on 2026-12-08 this API said "OK" to everything)
            print(f"{name}: the model said {said!r}", file=sys.stderr)
            return found.group(0) if found else None
        except urllib.error.HTTPError as problem:
            note = problem.read().decode(errors="replace")[:300]
            print(f"{name}: HTTP {problem.code} {note}", file=sys.stderr)
            if problem.code not in (429, 500, 502, 503):
                return None
            time.sleep(20 * (attempt + 1))
        except Exception as problem:  # the network
            print(f"{name}: {problem}", file=sys.stderr)
            time.sleep(10)
    return None


def main():
    files = [name for name in sys.argv[1:] if name.endswith(".png")]
    places = PLACES
    if places is None:
        print("BATAM_JUDGE_PLACES is not set", file=sys.stderr)
        return 2
    key = token()
    if not key:
        print("no token: gh auth token gave nothing and GITHUB_TOKEN is not set", file=sys.stderr)
        return 2
    answers = {}
    for name in files:
        said = ask(key, name, places)
        if said:
            answers[name] = said
    print(json.dumps(answers))
    print(f"model {MODEL}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
