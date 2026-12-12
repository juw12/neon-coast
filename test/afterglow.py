"""Play the bundled game offline. Step physics at 60 Hz without waiting for the GPU."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / 'NeonCoast.html').as_uri()
# Follow each leg with the same gas, brake and steering inputs as a keyboard player.
# No writes to position, speed, heading, checkpoints or clock.
DRIVE = """(maxSpeed) => {
  const n = NEON, r = n.trial, keys = n.keys;
  const car = n.player.car;
  for (let i = 0; i < 9000 && !r.finished; i++) {
    const [x,z] = r.course.points[r.next];
    const distance = Math.hypot(x-car.x,z-car.z);
    const angle = Math.atan2(x-car.x,z-car.z) - car.h;
    const error = Math.atan2(Math.sin(angle),Math.cos(angle));
    const bend = r.turn.includes('LEFT') || r.turn.includes('RIGHT');
    const speed = Math.min(maxSpeed, Math.abs(error) > 0.35 ? 11 :
      bend ? Math.sqrt(100 + 42 * Math.max(0,distance-12)) : maxSpeed);
    const turn = error - car.steer * 0.16;
    keys.KeyA = turn > 0.024;
    keys.KeyD = turn < -0.024;
    keys.KeyW = car.vf < speed;
    keys.KeyS = car.vf > speed+1;
    n.tick();
  }
  return [r.finished, r.course.name, r.next, r.time, car.x, car.z];
}"""


def click(page, selector):
    page.eval_on_selector(selector, 'button => button.click()')


def main():
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        page = browser.new_page(offline=True)
        page.on('pageerror', lambda e: errors.append(e.stack))
        bundle = (ROOT / 'NeonCoast.html').read_text().replace(
            'window.NEON = {', 'window.NEON = { tick: () => update(STEP, STEP, false),', 1)
        page.route(URL, lambda route: route.fulfill(body=bundle, content_type='text/html'))
        page.add_init_script('window.requestAnimationFrame = () => 0;')
        page.goto(URL)
        ev = page.evaluate
        ev("""() => {
          Object.assign(NEON.save, {money: 792, mission: 3, tune: 2});
          NEON.persist();
        }""")
        story = ev('JSON.stringify(NEON.save)')
        click(page, '#btn-race')
        for number in range(1, 4):
            click(page, f'#courses button:nth-child({number})')
            ev('NEON.tick()')
            assert ev('NEON.trial.time === 0 && NEON.vehicles.length === 1')
            page.keyboard.press('f')
            assert ev('NEON.player.car.type === "sports"')
            page.keyboard.down('w')
            ev('NEON.tick()')
            page.keyboard.press('p')
            assert ev('NEON.state === "paused" && NEON.trial.time === NEON.STEP')
            click(page, '#btn-retry')
            page.keyboard.up('w')
            assert ev('NEON.trial.time === 0 && NEON.state === "play"')
            result = ev(DRIVE, 48)
            print('Course', result)
            assert result[0] and ev('NEON.trial.splits.length === NEON.trial.course.points.length - 1')
            assert 'Ghost saved' in page.inner_text('#finishStats')
            assert ev('JSON.stringify(NEON.save)') == story
            click(page, '#btn-pick')
        page.reload()
        click(page, '#btn-race')
        click(page, '#courses button')
        first = ev('NEON.trial.best.time')
        assert first > 0
        ev('''() => {
            NEON.keys.KeyW = true;
            NEON.keys.ShiftLeft = true;
            for (let i=0; i<110; i++) NEON.tick();
        }''')
        assert ev('NEON.trial.models.ghost.visible && NEON.trial.cursor > 0')
        page.keyboard.press('b')
        ev('NEON.keys.ShiftLeft = false')
        assert ev(DRIVE, 22)[0]
        assert ev('NEON.trial.time') > first
        click(page, '#btn-again')
        assert ev('NEON.trial.best.time') == first
        assert ev('NEON.trial.frames.length === 1')
        page.keyboard.press('p')
        click(page, '#btn-quit')
        click(page, '#btn-continue')
        assert ev('!NEON.trial.active && NEON.state === "play" && NEON.vehicles.length > 1')
        assert ev('JSON.stringify(NEON.save)') == story
        assert not errors, errors
        print('PASS: start, pause, retry, three finishes, ghost reload/playback, slower-run retention, campaign isolation')
        browser.close()


if __name__ == '__main__':
    main()
