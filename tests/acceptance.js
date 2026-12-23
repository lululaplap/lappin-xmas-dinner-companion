// Runs SPEC section 8 in Chromium at 375px. Needs Playwright, and the app served locally:
//   python3 -m http.server 8123   then   node tests/acceptance.js [screenshot-folder]
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8123/', SHOTS = process.argv[2];
let failed = 0;
const ok = (name, cond, info = '') => { if (!cond) failed++; console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : info); };

(async () => {
  const browser = await chromium.launch();
  const open = async (q, opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, serviceWorkers: opts.sw ? 'allow' : 'block', ...opts.ctx });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => ok('no page errors', false, e.message));
    page.on('dialog', d => d.accept(opts.answer));
    if (opts.clock) await page.clock.install({ time: new Date(opts.clock) });
    if (opts.init) await page.addInitScript(opts.init);
    await page.goto(BASE + (q ? `?now=${q}` : ''));
    await page.waitForSelector('#main .card, #main .row');
    return page;
  };
  const text = (p, s = '#main') => p.locator(s).innerText();
  const shot = async (p, n, full) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: full }); };
  const tab = (p, t) => p.click(`[data-tab=${t}]`);
  const act = (p, a, x = '') => p.locator(`[data-act="${a}"]${x}`).first().click();
  const shift = async (p, m) => { await act(p, 'shift-open'); await act(p, 'shift', `[data-min="${m}"]`); };
  const ack = async q => { await q.waitForTimeout(750); await act(q, 'ok'); }; // stray taps are ignored at first
  const groups = [];
  const group = f => groups.push(f);

  group(async () => {
  let p, t;
  p = await open('2026-12-24T09:25'); t = await text(p);
  ok('1 prep starts in 5 min', /Prep starts in 5 min/.test(t), t); await shot(p, 'before');
  p = await open('2026-12-24T09:31');
  ok('1 first step', (await text(p, '.current h1')).includes("Collect fish (Wilson's), then veg"));
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-24T11:20'); t = await text(p); await shot(p, 'oven', true);
  ok('2 current 11:15', /11:15/.test(await text(p, '.current .time')));
  ok('2 oven', /200°C fan · prosciutto for sprouts, spiced almonds/.test(t));
  ok('2 three rings', await p.locator('.ring.used').count() === 3);
  ok('2 up next', /11:45\s+in 25 min\s+Sear the beef/.test(t), t);
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-24T11:20', {});
  await act(p, 'start'); await p.waitForTimeout(2500); await p.reload(); await p.waitForSelector('.timer');
  t = await text(p, '#tray'); ok('3 survives reload', /2:29:5[0-8]/.test(t), t);
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-25T14:46', { clock: '2026-12-23T18:00' });
  await act(p, 'start', '[data-src="25-1445:1"]'); await p.clock.runFor(14 * 60000 + 50000);
  ok('4 quiet before 15', await p.locator('#alarm').isHidden());
  await p.clock.runFor(11000); t = await text(p, '#alarm'); await shot(p, 'alarm');
  ok('4 check now at 15', /Check now\s+Sprouts roast\s+Must be done by 15:06/.test(t), t);
  await ack(p); ok('4 keeps counting', /Must be done 15:06/.test(await text(p, '#tray')));
  await p.clock.runFor(5 * 60000); t = await text(p, '#alarm');
  ok('4 final at 20', /Must be done\s+Sprouts roast/.test(t) && await p.locator('.timer').count() === 0, t);
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-25T16:50'); await shift(p, 15); t = await text(p); await shot(p, 'shift', true);
  ok('5 banner', /Starter now 17:15 \(planned 17:00\)\. Main now 18:20 \(planned 18:05\)/.test(t), t);
  ok('5 stays on step', /Egg wash/.test(await text(p, '.current h1')));
  await tab(p, 'timeline'); await shot(p, 'timeline');
  ok('5 starter', /^17:00\s+17:15$/.test(await text(p, '#row-tl-25-1700 .time')));
  ok('5 main', /^18:05\s+18:20$/.test(await text(p, '#row-tl-25-1805 .time')));
  ok('5 fixed steps unchanged', await text(p, '#row-tl-25-1230 .time') === '12:30');
  await act(p, 'shift-undo'); ok('5 undo', await text(p, '#row-tl-25-1700 .time') === '17:00');
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-25T09:30', { answer: '200' }); await act(p, 'shift-open'); await act(p, 'shift-custom'); t = await text(p);
  ok('6 clash', /Breakfast for 4” now runs 09:30 to 14:20.*12:30 to 14:30/.test(t), t);
  await tab(p, 'timeline'); ok('6 dinner stays put', await text(p, '#row-tl-25-1700 .time') === '17:00');
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-25T15:40'); t = await text(p);
  ok('7 next oven', /→ 200°C at 15:50 \(in 10 min\)/.test(t), t);
  p = await open('2026-12-25T17:31'); ok('8 probe', /48 to 50°C/.test(await text(p, '.probe'))); await shot(p, 'probe');
  await act(p, 'recipe', '[data-id=wellington]'); await shot(p, 'recipe');
  await p.click('.dur:text-is("30 to 40 minutes")');
  ok('9 40 min timer', /Beef Wellington \(makes 2\)\s+(40:00|39:5\d)/.test(await text(p, '#tray')), await text(p, '#tray')); await shot(p, 'recipe-timer');
  await act(p, 'close-sheet'); await p.waitForSelector('#sheet', { state: 'hidden' }); ok('9 sheet closes', true);
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-24T11:20', { sw: true }); await p.evaluate(() => navigator.serviceWorker.ready);
  await p.waitForFunction(async () => (await (await caches.open((await caches.keys())[0])).keys()).length >= 15);
  await p.waitForFunction(() => navigator.serviceWorker.controller);
  await p.context().setOffline(true); await p.reload(); await p.waitForSelector('.current');
  await p.evaluate(() => document.fonts.ready);
  ok('10 fonts offline', await p.evaluate(() => [...document.fonts].length === 2 && [...document.fonts].every(f => f.status === 'loaded')));
  await tab(p, 'recipes'); await act(p, 'recipe', '[data-id=cheese]');
  ok('10 offline', /Lincolnshire Poacher/.test(await text(p, '#sheet'))); await shot(p, 'cheese');
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-24T11:20', { init: () => {
    window.locks = 0;
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.locks++; const e = new EventTarget(); e.release = async () => e.dispatchEvent(new Event('release')); window.lk = e; return e; } } });
  } });
  await p.evaluate(() => { lk.release(); document.dispatchEvent(new Event('visibilitychange')); });
  await p.waitForFunction(() => locks === 2); ok('11 lock re-acquired (simulated)', true);
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-24T17:35');
  await tab(p, 'timeline'); for (let i = 0; i < 3; i++) await p.locator('.check').nth(i).click();
  await tab(p, 'lists'); for (let i = 0; i < 5; i++) await p.locator('[data-kind=prep]').nth(i).click();
  await shot(p, 'lists'); await p.reload(); await p.waitForSelector('.current');
  ok('12 prep persists', /5 of 26/.test(await text(p))); await tab(p, 'timeline');
  ok('12 ticks persist', await p.locator('.check[aria-checked=true]').count() === 3);
  await act(p, 'settings'); await shot(p, 'settings'); await act(p, 'reset'); await act(p, 'close-sheet');
  await p.waitForSelector('#sheet', { state: 'hidden' });
  ok('12 reset', await p.locator('.check[aria-checked=true]').count() === 0);
  });

  group(async () => {
  let p, t;
  // Extras beyond section 8
  p = await open('', { clock: '2026-12-24T16:00' }); await tab(p, 'timers'); await act(p, 'quick', '[data-min="5"]'); await act(p, 'quick', '[data-min="5"]');
  await p.evaluate(() => { const k = 'xmas-companion-v1', s = JSON.parse(localStorage[k]); s.live.timers.forEach(x => { x.endAt -= 6e5; }); localStorage[k] = JSON.stringify(s); });
  await p.reload(); await p.waitForSelector('#alarm:visible'); t = await text(p, '#alarm');
  ok('missed alarms queue', /Missed: ended at 15:55/.test(t) && /1 more alarm/.test(t), t);
  await ack(p); await ack(p); await tab(p, 'timers'); ok('queue clears', await p.locator('#alarm').isHidden());
  await act(p, 'quick', '[data-min="5"]'); await act(p, 't-pause'); await p.clock.runFor(60000); await act(p, 't-pause'); await act(p, 't-add');
  ok('pause, resume, +1', /^(6:00|5:5\d)$/.test(await text(p, '#tray .digits')), await text(p, '#tray .digits'));
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-24T14:20', { init: () => { localStorage['xmas-companion-v1'] ??= '{"live":{"timers":[null,3],"shifts":"x"},"settings":7,'; } });
  ok('malformed storage', /Wrap the Wellingtons/.test(await text(p, '.current')));
  // Getting ahead, 24th: safe steps move up, waiting steps hold
  const time = (q, id) => q.locator(`#row-tl-${id} .time b`).innerText();
  p = await open('2026-12-24T13:00'); await act(p, 'tick', '.done'); t = await text(p, '.ahead-card'); await shot(p, 'ahead24', true);
  ok('ahead: card scrolled into view', await p.evaluate(() => { const y = document.querySelector('.ahead-card').getBoundingClientRect().top; return y > 50 && y < 400; }));
  ok('ahead: says why it waits', /30 min ahead/.test(t) && /13:30\. It has to wait: the beef must be completely cold/.test(t), t);
  ok('ahead: safe list', /Safe to start now[\s\S]*Mignonette[\s\S]*scallops/.test(t) && !/Strain/.test(t), t);
  ok('ahead: nothing moves past a wait', await p.locator('[data-act=pull]').count() === 0);
  p = await open('2026-12-24T15:40'); await tab(p, 'timeline');
  for (const id of ['24-1515']) await act(p, 'tick', `[data-id="${id}"]`);
  await tab(p, 'now'); await act(p, 'pull'); await tab(p, 'timeline');
  ok('ahead: prep moves up', await time(p, '24-1615') === '15:40' && await time(p, '24-1815') === '17:40', await time(p, '24-1815'));
  p = await open('2026-12-24T10:00'); await act(p, 'tick', '.done'); await act(p, 'pull'); await tab(p, 'timeline');
  ok('ahead: waits follow their cause', await time(p, '24-1030') === '10:00' && await time(p, '24-1115') === '10:45' && await time(p, '24-1345') === '13:15', `${await time(p, '24-1115')} ${await time(p, '24-1345')}`);
  // Stock timer started 10 minutes late: straining warns, and doesn't move up
  p = await open('2026-12-24T11:25'); await act(p, 'start'); await tab(p, 'timeline'); await act(p, 'expand', '[data-id="tl:24-1345"]');
  ok('ahead: real timer counts', /Not ready until about 13:5[56]/.test(await text(p, '#row-tl-24-1345')), await text(p, '#row-tl-24-1345'));

  // 25th: suggestions only, service never moves by itself
  p = await open('2026-12-25T15:20'); await act(p, 'tick', '.done'); t = await text(p, '.ahead-card'); await shot(p, 'ahead25', true);
  ok('ahead 25: suggests, no move button', /Pommes purée/.test(t) && /Oven to 200/.test(t) && /Service times stay the same/.test(t) && await p.locator('[data-act=pull]').count() === 0, t);
  p = await open('2026-12-25T16:20'); let asked = '';
  p.removeAllListeners('dialog'); p.on('dialog', d => { asked = d.message(); d.dismiss(); });
  await shift(p, -5); await tab(p, 'timeline');
  ok('−5 asks before moving service', /Starter served at 16:55, Main served at 18:00/.test(asked) && await time(p, '25-1700') === '17:00', asked);
  });

  group(async () => {
  let p, t;
  p = await open('2026-12-24T20:00'); t = await text(p); ok('evening summary', /Done for today\s+0 of 19 steps ticked\s+0 of 26 prep/.test(t), t);
  p = await open('2026-12-25T11:30'); ok('free time gap', /Free time until 12:30/.test(await text(p, '.left')));
  p = await open('2026-12-25T14:10'); ok('pie step', /Wash up while the pie bakes/.test(await text(p, '.current h1'))); await shot(p, 'pie');
  p = await open('2026-12-25T20:00'); ok('enjoy it', /Enjoy it/.test(await text(p)));
  p = await open('2026-12-25T18:50'); ok('approximate', /~18:45/.test(await text(p, '.current .time')));
  });

  // Kitchen mishaps
  group(async () => {
  const saved = q => q.evaluate(() => JSON.parse(localStorage['xmas-companion-v1']).live);
  let p = await open('', { clock: '2026-12-25T10:00' }); await tab(p, 'timers');
  await act(p, 'quick', '[data-min="5"]'); await p.waitForTimeout(500); await act(p, 'quick', '[data-min="5"]');
  ok('mishap: sound-off notice on every tab', await p.locator('#mute').isVisible());
  await p.clock.runFor(301000); await p.waitForTimeout(750); await p.locator('#alarm .ok').dblclick();
  ok('mishap: double tap clears one alarm only', await p.locator('#alarm').isVisible());
  p = await open('', { clock: '2026-12-25T14:50' }); await p.locator('.current .done').dblclick();
  ok('mishap: double tap still ticks', Object.keys((await saved(p)).ticks).length === 1);
  p = await open('', { clock: '2026-12-24T11:16' }); const before = await act(p, 'start').then(() => saved(p));
  await p.clock.runFor(150 * 60000 + 1000); await p.waitForTimeout(750); await act(p, 'ok', '[data-min="5"]');
  ok('mishap: snooze keeps the real start', (await saved(p)).started['24-1115:0'] === before.started['24-1115:0']);
  });
  group(async () => {
  let p = await open('2026-12-25T17:05'), t = await text(p); await shot(p, 'forgot');
  ok('mishap: forgotten beef timer', /Timer not started: Wellingtons: first probe/.test(t), t);
  await act(p, 'start-late'); ok('mishap: late start is due 17:30', /Ends 17:30/.test(await text(p, '#tray')), await text(p, '#tray'));
  await p.waitForTimeout(500); await shift(p, 15); t = await text(p, '.banner.alert');
  ok('mishap: late, but beef keeps cooking', /still probe them at 17:30/.test(t), t);
  p = await open('2026-12-25T17:40'); ok('mishap: overdue beef', /This was due at 17:30. Check it now/.test(await text(p)));
  });

  // Layout: no sideways scroll, and tap targets at least 48px, at every text size
  for (const size of ['normal', 'xl']) group(async () => {
    let p;
    p = await open('2026-12-24T11:20'); await act(p, 'settings'); await act(p, 'set', `[data-key=size][data-val='"${size}"']`);
    const measure = async where => {
      const r = await p.evaluate(() => ({ wide: document.documentElement.scrollWidth, small: [...document.querySelectorAll('button:not(.dur),input')].filter(b => b.offsetParent && b.offsetHeight && (b.offsetHeight < 48 || b.offsetWidth < 48)).map(b => `${b.dataset.act}${b.offsetWidth}x${b.offsetHeight}`) }));
      ok(`layout ${size} ${where}`, r.wide <= 375 && !r.small.length, JSON.stringify(r));
    };
    await measure('settings'); await act(p, 'close-sheet'); await p.waitForSelector('#sheet', { state: 'hidden' });
    for (let i = 0; i < 4; i++) await p.locator('[data-act=start]').first().click();
    for (const x of ['now', 'timeline', 'timers', 'lists', 'recipes']) { await tab(p, x); await measure(x); if (x === 'now' || x === 'timers') await shot(p, `${x}-${size}`); }
  });

  // Each group has its own browser context, so four can run side by side.
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (groups.length) await groups.shift()().catch(e => ok('group finished', false, e.message.slice(0, 300)));
  }));
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error('CRASH', e.message); process.exit(1); });
