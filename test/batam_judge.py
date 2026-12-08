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
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

URL = "https://models.github.ai/inference/chat/completions"
MODEL = os.environ.get("BATAM_JUDGE_MODEL", "openai/gpt-4.1")
TOKEN = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def ask_with_curl(data, headers, picture):
    """The same request through curl, when Python's own came back as something else."""
    if not shutil.which("curl"):
        print(f"{picture.name} -> no answer (and no curl to ask again with)", file=sys.stderr)
        return None
    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as handle:
        handle.write(data)
    command = ["curl", "-sS", "-i", "--max-time", "120", "-X", "POST", URL, "--data-binary", "@" + handle.name]
    for name, value in headers.items():
        command += ["-H", f"{name}: {value}"]
    done = subprocess.run(command, capture_output=True, text=True, encoding="utf-8", errors="replace")
    os.unlink(handle.name)
    head, _, text = done.stdout.replace("\r\n", "\n").rpartition("\n\n")
    try:
        return json.loads(text)["choices"][0]["message"]["content"] or ""
    except (ValueError, KeyError, IndexError, TypeError):
        shown = "\n".join(line for line in head.splitlines() if not line.lower().startswith(("authorization", "set-cookie")))
        print(f"{picture.name} -> no answer through curl either: {shown[:700]!r} body {text[:300]!r} {done.stderr[:200]!r}", file=sys.stderr)
        return None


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
    data = json.dumps(body).encode("utf-8")
    headers = {
        "Authorization": "Bearer " + TOKEN,
        "Content-Type": "application/json",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "neon-coast-batam-judge",
    }
    url = URL
    hops = 0
    for attempt in range(6):
        try:
            request = urllib.request.Request(url, data=data, headers=headers, method="POST")
            with OPENER.open(request, timeout=120) as response:
                raw = response.read()
                kind = f"HTTP {response.status}, {response.headers.get('content-type')}, {response.headers.get('content-encoding')}"
            if raw[:2] == b"\x1f\x8b":
                raw = gzip.decompress(raw)
            try:
                reply = json.loads(raw.decode("utf-8"))
                return reply["choices"][0]["message"]["content"] or ""
            except (ValueError, KeyError, IndexError, TypeError):
                print(f"{picture.name}: {kind} from {url}, {len(raw)} bytes that are not a chat reply: {raw[:300]!r}", file=sys.stderr)
                return ask_with_curl(data, headers, picture)
        except urllib.error.HTTPError as error:
            text = error.read().decode("utf-8", "replace")[:300]
            moved = error.headers.get("location")
            if error.code in (301, 302, 303, 307, 308) and moved and hops < 3:
                # asked again as a POST with its picture: urllib would turn it into a GET
                print(f"{picture.name}: HTTP {error.code}, sent on to {moved}", file=sys.stderr)
                url = urllib.parse.urljoin(url, moved)
                hops += 1
                continue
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
