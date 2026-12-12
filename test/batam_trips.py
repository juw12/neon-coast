"""The pass-line drive (ferry terminal to the Barelang bridge, traffic on) many times over, with a recorder.

Not a gate and not run by GitHub: it is the measuring tool for the rare event. `test/batam.py` drives the trip
once; a fault that shows in 1 trip of 7 needs many trips and the seconds before it. A look four times a game
second is kept for the last 10 s. For every trip it prints the knocks (5 health or more), the crime points and
the walkers who went down near by, and for a crime of a point or more, a knock of 20 or a trip that ended early
it prints the looks before it: the car, the patrol cars, the walkers and everything on wheels around it.
It also says how long the car stood still (in all, and the longest stand with what was around it 15 s and 60 s in, what holds each of
them and what the checks' driver made of it), and
for a trip that ran out of time where the car was and the last looks.
BATAM_TRIPS_PROGRESS=<game seconds> prints where the car is that often (metres to go, road, speed, seconds
stood so far): a trip that is late without one long stand shows where it lost its time.

    python test/batam_trips.py [trips=8] [game seconds a trip may take=1800] [game seconds per call=10] [setup js]

Run it alone: two browsers side by side on a busy computer gave false failures (run 19).
"""
import json
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
# another build of the game to compare with: BATAM_TRIPS_HTML=<path to its NeonCoast.html>
URL = Path(os.environ.get("BATAM_TRIPS_HTML") or ROOT / "NeonCoast.html").resolve().as_uri() + "#batam"
TRIPS = int(sys.argv[1]) if len(sys.argv) > 1 else 8
LIMIT = float(sys.argv[2]) if len(sys.argv) > 2 else 1800
SETUP = sys.argv[4] if len(sys.argv) > 4 else ""
BATCH_SECONDS = float(sys.argv[3]) if len(sys.argv) > 3 else 10
PROGRESS = float(os.environ.get("BATAM_TRIPS_PROGRESS") or 0)

START = """([setup]) => {
    const B = NEON.batam, m = B.map;
    B.view.noMesh = true;
    B.traffic.on = true;
    if (setup) (0, eval)(setup);
    const from = m.landmarks.ferry, to = m.landmarks.barelang;
    B.carAt(from.x, from.z);
    B.setRoute(to.x, to.z);
    window.__ring = [];
    window.__t = 0;
    window.__pts = 0;
    window.__nextId = 1;
    return true;
}"""

# up to `seconds` game seconds in one call; it comes back early when something happened
BATCH = """([seconds]) => {
    const B = NEON.batam;
    const ring = window.__ring;
    let r = null;
    let what = '';
    // what the page did on its own between two calls: nobody is at the wheel there
    const c1 = NEON.player.car;
    const s1 = B.police.state();
    const end = window.__end;
    const gap = end && c1 ? { moved: +Math.hypot(c1.x - end.x, c1.z - end.z).toFixed(2), turned: +(c1.h - end.h).toFixed(3), pts: +(s1.pts - end.pts).toFixed(2), hp: Math.round(c1.hp - end.hp) } : null;
    if (gap) {
        ring.push({ gap });
        window.__gapMoved = (window.__gapMoved || 0) + gap.moved;
        if (gap.pts > 0.9) window.__gapCrimes = (window.__gapCrimes || 0) + 1;
    }
    window.__pts = s1.pts;
    for (let q = 0; q < seconds * 4 && !what; q++) {
        const c = NEON.player.car;
        if (c) {
            const fx = Math.sin(c.h), fz = Math.cos(c.h);
            const walkers = [];
            for (const p of NEON.peds) {
                const dx = p.x - c.x, dz = p.z - c.z;
                if (dx * dx + dz * dz > 45 * 45) continue;
                if (!p.__id) p.__id = window.__nextId++;
                walkers.push([p.__id, p.state, p.gone ? 1 : 0, +(p.kerbT || 0).toFixed(1), +(dx * fx + dz * fz).toFixed(1), +(dx * fz - dz * fx).toFixed(1),
                              +p.x.toFixed(1), +p.z.toFixed(1), B.onRoad(p.x, p.z, 0) ? 1 : 0, p.b && p.b.kerb ? 1 : 0]);
            }
            const s = B.police.state();
            const cops = B.police.cops().map(k => [Math.round(Math.hypot(k.x - c.x, k.z - c.z)), k.call ? 1 : 0]);
            const others = [];
            for (const v of NEON.vehicles) {
                const dx = v.x - c.x, dz = v.z - c.z;
                if (v === c || dx * dx + dz * dz > 40 * 40) continue;
                others.push([v.type, v.driver || 'nobody', +(dx * fx + dz * fz).toFixed(1), +(dx * fz - dz * fx).toFixed(1), +v.vf.toFixed(1),
                             +(Math.cos(v.h - c.h)).toFixed(2), v.siren ? 1 : 0,
                             // what holds it: 1 it gives way, 2 it follows or goes round, 4 the box ahead of its nose, 8 on its way round something
                             v.ai ? (v.ai.why | 0) + (v.ai.boxed ? 4 : 0) + (v.ai.round ? 8 : 0) : 0]);
            }
            ring.push({ t: +window.__t.toFixed(2), x: +c.x.toFixed(1), z: +c.z.toFixed(1), h: +c.h.toFixed(2), v: +c.vf.toFixed(1), hp: Math.round(c.hp),
                        on: B.onRoad(c.x, c.z, 0) ? 1 : 0, stars: s.stars, pts: +s.pts.toFixed(2), ram: +s.took.ram.toFixed(1), shot: +s.took.shot.toFixed(1), cops, walkers, others,
                        // the checks' driver: s it has stood behind something, s of patience, whether it sees something, on its way round how many
                        auto: B.auto ? [+B.auto.jam.toFixed(1), +B.auto.wait.toFixed(1), B.auto.sees ? 1 : 0, B.auto.round ? (B.auto.rounds || [0]).length : 0,
                                        (B.auto.jammed && B.auto.jammed.length) | 0, +Math.min(99, B.auto.cap).toFixed(1)] : null });
            if (ring.length > 40) ring.shift();
            // standing still: how long in all, the longest stand, where, and what was around the car 15 s into it
            const stand = window.__stand = window.__stand || { total: 0, run: 0, longest: 0, at: null, look: null, runLook: null };
            if (Math.abs(c.vf) < 0.5) {
                stand.total += 0.25;
                stand.run += 0.25;
                if (stand.run === 15) stand.runLook = ring[ring.length - 1];
                if (stand.run === 60) stand.lateLook = ring[ring.length - 1];
                if (stand.run > stand.longest) {
                    stand.longest = stand.run;
                    stand.at = [+(window.__t - stand.run).toFixed(1), Math.round(c.x), Math.round(c.z)];
                    stand.look = stand.runLook;
                    stand.late = stand.lateLook;
                }
            } else {
                stand.run = 0;
                stand.runLook = null;
                stand.lateLook = null;
            }
            // a walker beside or just in front of the moving car: how near, and what it was doing
            if (Math.abs(c.vf) > 5) {
                for (const w of walkers) {
                    if (w[4] > -3 && w[4] < 7 && Math.abs(w[5]) < 2.6) {
                        const key = w[1] + (w[2] ? ' crossing' : '') + (w[3] ? ' waiting' : '') + (w[8] ? ' on tarmac' : ' off tarmac') + (w[9] ? '' : ' no kerb walk');
                        window.__near = window.__near || {};
                        const seen = window.__near[key] = window.__near[key] || { n: 0, closest: 9, ids: {} };
                        if (!seen.ids[w[0]]) {
                            seen.ids[w[0]] = 1;
                            seen.n++;
                        }
                        if (Math.abs(w[5]) < seen.closest) {
                            seen.closest = Math.abs(w[5]);
                            seen.at = [+window.__t.toFixed(1), Math.round(c.x), Math.round(c.z), +c.vf.toFixed(1), w[4], w[5]];
                        }
                    }
                }
            }
        }
        const hpBefore = c ? c.hp : 0;
        const vBefore = c ? c.vf : 0;
        // the traffic among itself: every vehicle within 150 m as it was before this quarter second
        const before = [];
        if (c) {
            for (const v of NEON.vehicles) {
                if (v === c || Math.hypot(v.x - c.x, v.z - c.z) > 150) continue;
                // a burnt-out wreck is listed too (it was left out until run 20, and a knock against one read as 'nothing within 9 m')
                before.push({ v, hp: v.hp, x: v.x, z: v.z, h: v.h, vf: v.vf, wreck: !!v.dead, driver: v.dead ? 'a wreck' : v.driver || 'nobody', turning: !!(v.ai && v.ai.ne >= 0) });
            }
        }
        const downBefore = new Set(NEON.peds.filter(p => p.state === 'down'));
        r = B.drive(15, 15);
        window.__t += 0.25;
        const s = B.police.state();
        // smaller things, one line each: a knock, a bump that counts, somebody knocked down nearby by whoever
        const c2 = NEON.player.car;
        const notes = window.__notes = window.__notes || [];
        const copsNow = B.police.cops().map(k => Math.round(Math.hypot(k.x - r.x, k.z - r.z)) + (k.call ? ' on a call' : ''));
        if (c2 && hpBefore - c2.hp >= 5) notes.push(`t ${window.__t.toFixed(1)} the car lost ${(hpBefore - c2.hp).toFixed(0)} health (now ${c2.hp.toFixed(0)}), v ${vBefore.toFixed(1)} -> ${c2.vf.toFixed(1)}, patrol cars at [${copsNow}] m`);
        for (const was of before) {
            const lost = was.hp - was.v.hp;
            if (lost < 5 || was.wreck) continue;
            window.__trafficHits = (window.__trafficHits || 0) + 1;
            if (was.v.dead && lost >= 50) continue;        // caught in a blast, not a crash
            let other = null;
            for (const o of before) {
                if (o !== was && (!other || Math.hypot(o.x - was.x, o.z - was.z) < Math.hypot(other.x - was.x, other.z - was.z))) other = o;
            }
            const mine = c2 && Math.hypot(c2.x - was.x, c2.z - was.z) < 5;
            const road = B.roadAt(was.x, was.z, 15);
            const gap = other ? Math.hypot(other.x - was.x, other.z - was.z) : 99;
            const cos = other ? Math.cos(other.h - was.h) : 0;
            notes.push(`t ${window.__t.toFixed(1)} traffic: a ${was.v.type} (${was.driver}${was.turning ? ', turning' : ''}, v ${was.vf.toFixed(1)}) lost ${lost.toFixed(0)} health (now ${was.v.hp.toFixed(0)}) at (${was.x.toFixed(0)}, ${was.z.toFixed(0)}) on ${road ? road.name : 'no road'}, ${Math.hypot(was.x - r.x, was.z - r.z).toFixed(0)} m from the car` +
                (mine ? '; against the car itself' : other && gap < 9 ? `; nearest a ${other.v.type} (${other.driver}${other.turning ? ', turning' : ''}, v ${other.vf.toFixed(1)}) ${gap.toFixed(1)} m off, ${cos > 0.5 ? 'the same way' : cos < -0.5 ? 'the other way' : 'across'}` : '; nothing on wheels within 9 m'));
        }
        if (s.pts > window.__pts + 0.05) notes.push(`t ${window.__t.toFixed(1)} crime +${(s.pts - window.__pts).toFixed(2)} points, v ${vBefore.toFixed(1)}, patrol cars at [${copsNow}] m`);
        for (const p of NEON.peds) {
            if (p.state === 'down' && !downBefore.has(p) && Math.hypot(p.x - r.x, p.z - r.z) < 60) {
                const fleeing = NEON.peds.filter(q => q.state === 'flee' && Math.hypot(q.x - r.x, q.z - r.z) < 45).length;
                notes.push(`t ${window.__t.toFixed(1)} a walker went down ${Math.hypot(p.x - r.x, p.z - r.z).toFixed(0)} m from the car (v ${vBefore.toFixed(1)}), ${fleeing} walkers run within 45 m, patrol cars at [${copsNow}] m`);
            }
        }
        if (s.pts > window.__pts + 0.9) what = 'crime';
        window.__pts = s.pts;
        if (c2 && hpBefore - c2.hp >= 20) what = 'knock';
        if (r.arrived) what = 'arrived';
        else if (r.state !== 'play' || !NEON.player.car) what = 'ended';
    }
    const s = B.police.state();
    const road = B.roadAt(r.x, r.z, 30);
    const car = NEON.player.car;
    const goal = B.map.landmarks.barelang;
    const stood = window.__stand || { total: 0, longest: 0, at: null, look: null };
    const standRoad = stood.at ? B.roadAt(stood.at[1], stood.at[2], 30) : null;
    window.__end = car ? { x: car.x, z: car.z, h: car.h, pts: s.pts, hp: car.hp } : null;
    const down = NEON.peds.filter(p => p.state === 'down').map(p => [p.__id || 0, +p.x.toFixed(1), +p.z.toFixed(1)]);
    const nearNow = {};
    for (const key in (window.__near || {})) nearNow[key] = { n: window.__near[key].n, closest: window.__near[key].closest, at: window.__near[key].at };
    return { what, notes: (window.__notes || []).slice(), near: nearNow, gap, gapMoved: +(window.__gapMoved || 0).toFixed(1), gapCrimes: window.__gapCrimes || 0, t: window.__t, ring: what === 'crime' || what === 'ended' || what === 'knock' ? ring.slice() : null, down, state: r.state, hp: Math.round(r.hp), inCar: !!car,
             v: car ? +car.vf.toFixed(1) : 0, x: +r.x.toFixed(1), z: +r.z.toFixed(1),
             stars: s.stars, pts: +s.pts.toFixed(2), ram: +s.took.ram.toFixed(1), shot: +s.took.shot.toFixed(1), last: s.last, hint: s.hint,
             trafficHits: window.__trafficHits || 0,
             road: road ? road.name : '', toGo: Math.round(Math.hypot(r.x - goal.x, r.z - goal.z)), lastLooks: ring.slice(-6),
             stand: { total: +stood.total.toFixed(1), longest: +stood.longest.toFixed(1), at: stood.at, road: standRoad ? standRoad.name : '', look: stood.look, late: stood.late } };
}"""


def show(result, trip):
    ring = result["ring"] or []
    down_ids = {entry[0] for entry in result["down"]}
    print(f"   {result['what'].upper()} in trip {trip} at {result['t']:.1f} s on {result['road']!r}: stars {result['stars']} pts {result['pts']} hp {result['hp']} "
          f"v {result['v']} state {result['state']} in car {result['inCar']} ram {result['ram']} shot {result['shot']} last {json.dumps(result['last'])[:160]} "
          f"down {result['down']} hint {result['hint'][:50]!r}", flush=True)
    for look in ring[-26:]:
        show_look(look, down_ids)


def show_look(look, down_ids=frozenset()):
    if 'gap' in look:
        print(f"      -- between two calls, nobody at the wheel: {look['gap']}", flush=True)
        return
    near = [w for w in look["walkers"] if w[0] in down_ids or (abs(w[4]) < 25 and abs(w[5]) < 6)]
    near.sort(key=lambda w: (w[0] not in down_ids, abs(w[4]) + abs(w[5])))
    told = "; ".join(f"#{w[0]}{'*' if w[0] in down_ids else ''} {w[1]}{' gone' if w[2] else ''}{' wait ' + str(w[3]) if w[3] else ''} ahead {w[4]} right {w[5]} "
                     f"{'tarmac' if w[8] else 'kerb'}" for w in near[:4])
    print(f"      t {look['t']:7.2f} car ({look['x']}, {look['z']}) h {look['h']} v {look['v']} hp {look['hp']} {'on' if look['on'] else 'OFF'} "
          f"stars {look['stars']} pts {look['pts']} ram {look['ram']} shot {look['shot']} cops {look['cops']} | {told}", flush=True)
    close = sorted((o for o in look['others'] if abs(o[2]) < 30 and abs(o[3]) < 8), key=lambda o: abs(o[2]) + abs(o[3]))[:4]
    if close:
        held = lambda o: ''.join(word for bit, word in ((1, ', gives way'), (2, ', follows'), (4, ', in its box'), (8, ', going round')) if len(o) > 7 and o[7] & bit)
        print('            wheels: ' + '; '.join(f"{o[0]} ({o[1]}{', siren' if o[6] else ''}{held(o)}) ahead {o[2]} right {o[3]} v {o[4]} {'same way' if o[5] > 0.5 else 'towards' if o[5] < -0.5 else 'across'}" for o in close), flush=True)
    if look.get('auto'):
        a = look['auto']
        print(f"            the driver: stood behind something {a[0]} s, patience {a[1]} s, {'sees something' if a[2] else 'sees nothing'}, "
              f"on its way round {a[3]}, holds {a[4]} for jammed, cap {a[5]} m/s", flush=True)


with sync_playwright() as p:
    browser = p.chromium.launch(args=["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    total_minutes = 0.0
    crimes = 0
    late = 0
    longest_stand = 0.0
    for trip in range(TRIPS):
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        page = context.new_page()
        page.goto(URL)
        page.wait_for_function("window.NEON && NEON.batam && NEON.state === 'title'", timeout=60000)
        page.click("#btn-new")
        page.wait_for_function("NEON.state === 'play'", timeout=30000)
        page.wait_for_timeout(600)
        page.evaluate(START, [SETUP])
        began = time.time()
        result = None
        peak = 0
        trip_crimes = 0
        next_progress = PROGRESS
        while time.time() - began < 500:
            result = page.evaluate(BATCH, [BATCH_SECONDS])
            if PROGRESS and result["t"] >= next_progress:
                next_progress += PROGRESS
                print(f"      at {result['t']:.0f} s: {result['toGo']} m to go as the crow flies, on {result['road']!r}, "
                      f"v {result['v']}, stood {result['stand']['total']} s so far", flush=True)
            peak = max(peak, result["stars"])
            if result["gap"] and result["gap"]["pts"] > 0.9:
                print(f"   CRIME BETWEEN TWO CALLS in trip {trip} at {result['t']:.1f} s: {result['gap']}", flush=True)
            if result["what"] == "crime":
                trip_crimes += 1
                if trip_crimes <= 2:
                    show(result, trip)
            if result["what"] in ("ended", "knock"):
                show(result, trip)
            if result["what"] in ("arrived", "ended") or result["t"] > LIMIT:
                break
        total_minutes += result["t"] / 60
        for note in result["notes"][:30]:
            print(f"      {note}", flush=True)
        if len(result["notes"]) > 30:
            print(f"      ... and {len(result['notes']) - 30} more", flush=True)
        for key, seen in sorted(result["near"].items(), key=lambda item: item[1]["closest"]):
            print(f"      near the moving car (within 2.6 m of its line): {key}: {seen['n']} walkers, the closest {seen['closest']} m to the side "
                  f"[t, car x, z, v, ahead, right] {seen['at']}", flush=True)
        crimes += trip_crimes
        stand = result["stand"]
        if not result["what"]:
            # out of time: where the car was, and the last looks
            late += 1
            print(f"   OUT OF TIME in trip {trip} at {result['t']:.1f} s on {result['road']!r}, {result['toGo']} m from the bridge as the crow flies, "
                  f"v {result['v']}, in car {result['inCar']}", flush=True)
            for look in result["lastLooks"]:
                show_look(look)
        if stand["longest"] >= 15 and stand["look"]:
            print(f"      the longest stand: {stand['longest']} s from t {stand['at'][0]} at ({stand['at'][1]}, {stand['at'][2]}) on {stand['road']!r}; "
                  f"15 s into it:", flush=True)
            show_look(stand["look"])
            if stand.get("late"):
                print("      and 60 s into it:", flush=True)
                show_look(stand["late"])
        longest_stand = max(longest_stand, stand["longest"])
        print(f"TRIP {trip}: {result['what'] or 'time'} state {result['state']} after {result['t'] / 60:.1f} game min ({time.time() - began:.0f} s real), "
              f"hp {result['hp']}, peak stars {peak}, crimes in a call {trip_crimes}, between two calls {result['gapCrimes']}, "
              f"driven with nobody at the wheel {result['gapMoved']} m, stood {stand['total']} s in all, {stand['longest']} s at the longest, "
              f"{result['trafficHits']} knocks to the traffic within 150 m, "
              f"hint {result['hint'][:50]!r}", flush=True)
        context.close()
    print(f"TOTAL {TRIPS} trips, {total_minutes:.0f} game minutes, {crimes} crimes of a point or more, {late} out of time "
          f"({LIMIT / 60:.0f} game min), the longest stand {longest_stand} s", flush=True)
    browser.close()
