"""Offline Batam races and Vanta GT mounts: python test/batam_afterglow.py [NeonCoastHD.html]."""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

# Each model has its own half-track. These are the visual pivots in the car's local frame,
# not the effective wheelbase and tyre radius in the Batam handling model.
RIG = """halfTrack => {
  const {player, trial} = NEON;
  const v = player.car;
  if (v.type !== 'sports' || v.t.len !== 4.4 || v.t.wid !== 2 || v.t.hgt !== 1.08)
    throw Error('Unexpected race car or dimensions');
  const near = (p, x, y, z) => Math.hypot(p.x-x, p.y-y, p.z-z) < 1e-5;
  for (const root of [v.mesh, trial.models.ghost]) {
    const {shell, wheels, painted} = root.userData;
    if (shell.parent !== root || !near(shell.position, 0, 0, 0) || !near(root.scale, 1, 1, 1) || !painted.length)
      throw Error('Body pivot, scale or paint gone');
    const hasAsset = painted.some(part => part.geometry.name === 'NC-01/paint');
    if (hasAsset !== (halfTrack === 0.84)) throw Error('Wrong sports car detail level');
    if (wheels.length !== 4) throw Error('Expected four wheels');
    wheels.forEach((w, i) => {
      const x = i % 2 ? halfTrack : -halfTrack;
      if (w.parent !== root || !near(w.position, x, 0.36, i < 2 ? 1.364 : -1.364))
        throw Error(`Wheel ${i} mount: ${w.position.toArray()}`);
    });
  }
}"""

# Drive via the same four keys as the player. Brake before the two tight corners on Ferry Lights.
# Do not change player position, clock, collision settings, splits or saved runs.
DRIVE = """() => {
  const {player, trial, keys} = NEON;
  const v = player.car;
  const {wheels, shell} = v.mesh.userData;
  const route = trial.course.points;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  let steered = false;
  for (let i = 0; i < 6000 && !trial.finished; i++) {
    const [x, z] = route[trial.next];
    const [px, pz] = route[trial.next-1];
    const following = route[trial.next+1];
    const dist = Math.hypot(x-v.x, z-v.z);
    const error = wrap(Math.atan2(x-v.x, z-v.z) - v.h);
    const angle = following ? Math.abs(wrap(Math.atan2(following[0]-x, following[1]-z)
      - Math.atan2(x-px, z-pz))) : 0;
    const atGate = angle > 0.7 ? 6 : angle > 0.18 ? 13 : 24;
    const braking = Math.sqrt(atGate ** 2 + 11 * Math.max(0, dist-14));
    const speed = Math.min(braking, Math.abs(error) > 0.26 ? 6 : 24);
    const steer = error - v.steer * 0.1 - (v.p?.r || 0) * 0.13;
    keys.KeyW = v.vf < speed;
    keys.KeyS = v.vf > speed + 0.7;
    keys.KeyA = steer > 0.015;
    keys.KeyD = steer < -0.015;
    NEON.tick();
    const turn = wheels[0].rotation.y;
    if (turn !== wheels[1].rotation.y || wheels[2].rotation.y || wheels[3].rotation.y)
      throw Error('Only the two front wheels should steer together');
    if (shell.rotation.z !== v.roll || shell.rotation.x !== v.pitch)
      throw Error('Body no longer follows roll and pitch');
    if (Math.abs(turn) > 0.05) steered = true;
  }
  if (!trial.finished || trial.splits.length !== route.length - 1)
    throw Error(`${trial.course.name} stopped before gate ${trial.next} at ${v.x}, ${v.z}`);
  if (trial.course.id === 'batam-ferry' && !steered) throw Error('No visible steering');
  return [trial.course.name, trial.splits.length, trial.time];
}"""


def check(browser, game, detailed):
    # Same dispatch as frame(): free roam's update() is NOT the race update on this map.
    marker = 'window.NEON = {'
    source = game.read_text(encoding='utf-8')
    assert source.count(marker) == 1
    source = source.replace(marker, marker + ' tick: () => updateTrialFrame(STEP, STEP, false),', 1)
    url = game.as_uri() + ('?look=1' if detailed else '?look=0')
    page = browser.new_page(offline=True, service_workers='block')
    errors = []
    page.on('pageerror', lambda exc: errors.append(exc.stack))
    page.add_init_script('window.requestAnimationFrame = () => 0;')
    page.route(url, lambda route: route.fulfill(body=source, content_type='text/html'))
    page.goto(url + '#batam')
    ev = page.evaluate

    def click(selector):
        page.eval_on_selector(selector, 'button => button.click()')

    assert ev('!!NEON.batam && NEON.circuits.length === 3')
    assert ev('!!NEON.LOOK.on') == detailed
    campaign = ev('JSON.stringify(NEON.save)')
    click('#btn-race')
    for index in range(1, 4):
        click(f'#courses button:nth-child({index})')
        ev(RIG, 0.84 if detailed else 0.90)
        course, splits, time = ev(DRIVE)
        assert 'Ghost saved' in page.inner_text('#finishStats')
        assert ev('JSON.stringify(NEON.save)') == campaign
        print('Detailed' if detailed else 'Light', course, splits, 'gates', round(time, 3), 's')
        click('#btn-pick')
    page.reload()
    click('#btn-race')
    click('#courses button')
    assert ev('NEON.trial.best.time > 0')
    assert ev("""() => {
      NEON.keys.KeyW = true;
      NEON.keys.ShiftLeft = true;
      for (let i = 0; i < 135; i++) NEON.tick();
      return NEON.trial.models.ghost.visible && NEON.trial.cursor > 0;
    }""")
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    game = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / 'NeonCoast.html'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome')
        check(browser, game, True)
        check(browser, game, False)
        browser.close()
    print('PASS: Batam finishes, Vanta GT pivots, steering, body motion, ghost reload, campaign isolation')
