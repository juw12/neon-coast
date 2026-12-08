"""A separate judge for check 5 of test/batam.py: a vision model of GitHub Models.

    python test/batam_judge.py "<the question of the test>"      (run in a folder that holds the pictures)

It knows nothing of the game: it gets the question (the eight possible places) and ONE picture a request,
so no picture can be named by ruling out the others. It prints one JSON object, file name -> key, which is
what test/batam.py reads. A picture whose request failed is left out, and the test then says NOT RUN.

Needs GITHUB_TOKEN with the right to use GitHub Models (in a workflow: permissions: models: read).
BATAM_JUDGE_MODEL names the model (default openai/gpt-4.1).
"""
import base64
import gzip
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

URL = "https://models.github.ai/inference/chat/completions"
MODEL = os.environ.get("BATAM_JUDGE_MODEL", "openai/gpt-4.1")
TOKEN = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""


def ask(question, picture):
    body = {
        "model": MODEL,
        "temperature": 0,
        "max_tokens": 20,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": question},
                {"type": "image_url", "image_url": {
                    "url": "data:image/png;base64," + base64.b64encode(picture.read_bytes()).decode("ascii"),
                    "detail": "high",
                }},
            ],
        }],
    }
    request = urllib.request.Request(URL, data=json.dumps(body).encode("utf-8"), headers={
        "Authorization": "Bearer " + TOKEN,
        "Content-Type": "application/json",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "neon-coast-batam-judge",
    })
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                raw = response.read()
                kind = f"HTTP {response.status}, {response.headers.get('content-type')}, {response.headers.get('content-encoding')}"
            if raw[:2] == b"\x1f\x8b":
                raw = gzip.decompress(raw)
            try:
                reply = json.loads(raw.decode("utf-8"))
                return reply["choices"][0]["message"]["content"] or ""
            except (ValueError, KeyError, IndexError, TypeError):
                print(f"{picture.name} -> no answer: {kind}, {len(raw)} bytes that are not a chat reply: {raw[:300]!r}", file=sys.stderr)
                return None
        except urllib.error.HTTPError as error:
            text = error.read().decode("utf-8", "replace")[:300]
            wait = error.headers.get("retry-after")
            if error.code == 429 and attempt < 3 and wait and wait.isdigit() and int(wait) <= 90:
                time.sleep(int(wait) + 1)
                continue
            if error.code >= 500 and attempt < 3:
                time.sleep(10)
                continue
            print(f"{picture.name} -> no answer: HTTP {error.code} {text}", file=sys.stderr)
            return None
        except OSError as error:
            if attempt < 3:
                time.sleep(10)
                continue
            print(f"{picture.name} -> no answer: {error}", file=sys.stderr)
            return None
    return None


def main():
    question = sys.argv[1] if len(sys.argv) > 1 else ""
    pictures = sorted(Path.cwd().glob("*.png"))
    if not TOKEN:
        print("no GITHUB_TOKEN: the judge cannot be asked", file=sys.stderr)
        return 2
    if not question or not pictures:
        print("usage: python batam_judge.py \"<question>\"   in a folder with the pictures", file=sys.stderr)
        return 2
    print(f"judge: {MODEL} over GitHub Models, one picture a request, {len(pictures)} pictures", file=sys.stderr)
    answers = {}
    for picture in pictures:
        said = ask(
            question + f" THIS REQUEST CARRIES ONE PICTURE ONLY, {picture.name}. "
            "Answer with the one key for this picture and nothing else: no JSON, no sentence.",
            picture,
        )
        if said is None:
            continue
        print(f"{picture.name} -> {said.strip()[:80]!r}", file=sys.stderr)
        word = "".join(ch for ch in said.strip().lower() if "a" <= ch <= "z")
        answers[picture.name] = word or "nothing"
        time.sleep(7)          # the free tier takes ten requests a minute
    print(json.dumps(answers))
    return 0


if __name__ == "__main__":
    sys.exit(main())
