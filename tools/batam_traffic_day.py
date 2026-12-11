"""The measured day of Batam's traffic, from the server's log into the game: python tools/batam_traffic_day.py

The sync server reads twelve of Batam's main roads from TomTom every half hour and keeps the rounds for 92 days.
GET /v1/traffic/day gives, per half hour of a working day and of a rest day (UTC+7), the mean share of the free
speed at each point and how many rounds that mean is of. This tool writes the half hours that were read at
least --least times (default 3) into the block "measured day" of src/03g-batam-play.js; python build.py then
puts it into the game. A half hour read fewer times is left out, and the game changes nothing there.

Nothing is made up here: with a young log the block comes out empty, and the tool says how many half hours it
saw and how many it kept. --file reads a saved answer in place of the server; --check writes nothing.
The address: --url, or the environment NEON_SYNC_URL, or the server of the game. A proxy: HTTPS_PROXY.
"""
import argparse
import datetime
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "src" / "03g-batam-play.js"
SERVER = "https://neon-coast-sync.juwenmondial.workers.dev"
BLOCK = re.compile(r"(// BEGIN measured day[^\n]*\n).*?(// END measured day)", re.S)
POINT = re.compile(r"^[a-z][a-z-]{1,40}$")
TIME = re.compile(r"^([01]\d|2[0-3]):[03]0$")
BATAM = datetime.timezone(datetime.timedelta(hours=7))


def fetch(url):
    request = urllib.request.Request(url.rstrip("/") + "/v1/traffic/day", headers={"User-Agent": "neon-coast-tools/1"})
    with urllib.request.urlopen(request, timeout=40) as answer:
        return json.loads(answer.read())


def date(ms):
    return datetime.datetime.fromtimestamp(ms / 1000, BATAM).strftime("%Y-%m-%d") if ms else ""


def table(day, least):
    """the block's table of an answer of the server, and [half hours seen, half hours kept]"""
    if day.get("source") != "tomtom":
        raise SystemExit(f"the answer is not TomTom's (source {day.get('source')!r}): nothing written")
    out = {"read": datetime.datetime.now(BATAM).strftime("%Y-%m-%d"), "from": date(day.get("from")), "to": date(day.get("to")),
           "rounds": int(day.get("rounds") or 0), "least": least, "work": {}, "rest": {}}
    seen = kept = 0
    for kind in ("work", "rest"):
        for row in day.get(kind) or []:
            seen += 1
            rounds = int(row.get("rounds") or 0)
            shares = {k: round(min(1.0, max(0.0, float(v))), 3) for k, v in (row.get("share") or {}).items() if POINT.match(k)}
            if rounds < least or not shares or not TIME.match(str(row.get("time"))):
                continue
            out[kind][row["time"]] = {"n": rounds, "share": dict(sorted(shares.items()))}
            kept += 1
        out[kind] = dict(sorted(out[kind].items()))
    return out, [seen, kept]


def js(value):
    """a table as the game's JavaScript: one line per half hour"""
    lines = [f"const B_DAY = {{ read: '{value['read']}', from: '{value['from']}', to: '{value['to']}', rounds: {value['rounds']}, least: {value['least']},"]
    for kind in ("work", "rest"):
        if not value[kind]:
            lines.append(f"  {kind}: {{}},")
            continue
        lines.append(f"  {kind}: {{")
        for time, row in value[kind].items():
            shares = ", ".join(f"'{k}': {v:g}" for k, v in row["share"].items())
            lines.append(f"    '{time}': {{ n: {row['n']}, share: {{ {shares} }} }},")
        lines.append("  },")
    lines.append("};")
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--url", default=os.environ.get("NEON_SYNC_URL", SERVER))
    parser.add_argument("--file", help="a saved answer of GET /v1/traffic/day, in place of the server")
    parser.add_argument("--least", type=int, default=3, help="rounds a half hour must have been read to be written")
    parser.add_argument("--check", action="store_true", help="say what would be written, write nothing")
    args = parser.parse_args()
    if args.least < 1:
        raise SystemExit("--least is at least 1")
    day = json.loads(Path(args.file).read_text(encoding="utf-8")) if args.file else fetch(args.url)
    value, (seen, kept) = table(day, args.least)
    text = SOURCE.read_text(encoding="utf-8")
    if len(BLOCK.findall(text)) != 1:
        raise SystemExit(f"{SOURCE} has no block 'measured day' (or more than one): nothing written")
    new = BLOCK.sub(lambda m: m.group(1) + js(value) + m.group(2), text)
    print(f"{value['rounds']} rounds in the log ({value['from'] or 'none'} to {value['to'] or 'none'}); {seen} half hours seen, "
          f"{kept} read {args.least} times or more and written ({len(value['work'])} of working days, {len(value['rest'])} of rest days)")
    if args.check:
        print("--check: nothing written")
        return 0
    if new != text:
        SOURCE.write_text(new, encoding="utf-8", newline="\n")
        print(f"written to {SOURCE}; now: python build.py")
    else:
        print("the block is as it was")
    return 0


if __name__ == "__main__":
    sys.exit(main())
