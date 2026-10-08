const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const net = require('node:net');
const { chromium } = require('playwright');

let browser, server, baseURL;
const root = resolve(__dirname, '..');
const epoch = new Date('2026-10-08T10:00:00Z');

before(async () => {
  const socket = net.createServer();
  await new Promise(r => socket.listen(0, '127.0.0.1', r));
  const port = socket.address().port;
  await new Promise(r => socket.close(r));
  baseURL = `http://127.0.0.1:${port}`;
  server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(baseURL)).ok) break; } catch {}
    await new Promise(r => setTimeout(r, 50));
  }
  assert.equal((await fetch(baseURL)).status, 200);
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox']
  });
});
after(async () => {
  if (browser) await browser.close();
  if (server) server.kill();
});

async function scenario(fn, options = {}, time = epoch) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    timezoneId: 'Europe/Zurich', reducedMotion: 'reduce', ...options
  });
  // Stabilize exercise selection; exercise the real UI and persistence.
  await context.addInitScript(() => { Math.random = () => 0.1; });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.clock.install({ time });
  await page.clock.pauseAt(time);
  await page.goto(baseURL);
  try {
    await fn(page, context);
    assert.deepEqual(errors, [], 'No JavaScript runtime errors');
  } catch (error) {
    await page.screenshot({ path: '/tmp/wod-smoke-failure.png' }).catch(() => {});
    throw error;
  } finally { await context.close(); }
}
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('wodapp-session')));
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('wodapp')));
const plan = page => page.evaluate(() => JSON.parse(localStorage.getItem('wodapp-plan')));
async function prepare(page, mode = 'force') {
  await page.locator(`[data-m="${mode}"]`).click();
  await page.locator('#gen').click();
}
async function begin(page, mode = 'force') {
  await prepare(page, mode);
  await page.locator('#start').click();
  await page.locator('#doneSet').click(); // Preparation
  await page.locator('#doneSet').click(); // Warmup
}
async function skipToEnd(page) {
  for (let i = 0; i < 100 && !await page.locator('#v-end').isVisible(); i++) {
    await page.locator('#skipEx').click();
  }
  assert.equal(await page.locator('#v-end').isVisible(), true);
}
async function assertLayout(page) {
  assert.equal(await page.evaluate(() => {
    const view = document.querySelector('.view.on');
    return document.documentElement.scrollWidth <= innerWidth && view.scrollWidth <= view.clientWidth + 1;
  }), true, 'No horizontal overflow');
}

test('direct duration selection and existing P2 defaults', () => scenario(async page => {
  await page.locator('[data-duration="40"]').click();
  await page.reload();
  assert.equal(await page.locator('[data-duration="40"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-v="lvl"]').click();
  assert.deepEqual(await page.locator('.lvlPalier').allTextContents(), Array(9).fill('P2'));
  await page.locator('[data-v="home"]').click();
  await page.locator('[data-m="mobility"]').click();
  assert.deepEqual(await page.locator('[data-duration]').evaluateAll(xs => xs.map(x => x.dataset.duration)), ['8', '12', '16']);
}));

test('prepared workout and explicit zero load survive reloading', () => scenario(async page => {
  await prepare(page);
  const original = await plan(page);
  const input = page.locator('[data-plan-weight]').first();
  await input.fill('0');
  await input.press('Tab');
  await page.reload();
  assert.match(await page.locator('#gen').innerText(), /VOIR MA SÉANCE/);
  await page.locator('#gen').click();
  assert.deepEqual((await plan(page)).ex, original.ex);
  assert.equal(await page.locator('[data-plan-weight]').first().inputValue(), '0');
  await page.locator('#start').click();
  await page.locator('#doneSet').click();
  await page.locator('#doneSet').click();
  assert.equal((await page.locator('#setlog .stepval').first().innerText()).replace(/\s/g, ''), '0kg');
  await page.locator('#doneSet').click();
  assert.equal((await saved(page)).run.log[0].weight, 0);
}));

test('effort and total clocks catch up, exclude pauses, and preserve rest', () => scenario(async page => {
  await begin(page);
  await page.clock.fastForward(15_000);
  assert.equal(await page.locator('#clock').innerText(), '00:15');
  await page.locator('#pause').click();
  await page.clock.fastForward(60_000);
  assert.equal(await page.locator('#clock').innerText(), '00:15');
  assert.equal(await page.locator('#doneSet').isDisabled(), true);
  await page.locator('#pause').click();
  await page.clock.fastForward(15_000);
  assert.equal(await page.locator('#clock').innerText(), '00:30');
  await page.locator('#doneSet').click();
  const rest = (await saved(page)).run.remainingMs;
  await page.clock.fastForward(10_000);
  await page.locator('#pause').click();
  await page.clock.fastForward(20_000);
  assert.equal((await saved(page)).run.remainingMs, rest - 10_000);
  await page.locator('#pause').click();
  await page.clock.fastForward(5_000);
  await page.locator('#abort').click();
  await page.locator('#save').click();
  const h = (await state(page)).history[0];
  assert.equal(h.elapsedSeconds, 45);
  assert.equal(h.plannedDur, 30);
  assert.equal(h.completed, false);
}));

test('reload retains the logged set and pauses the remaining recovery', () => scenario(async page => {
  await begin(page);
  await page.clock.fastForward(10_000);
  await page.locator('#doneSet').click();
  const before = await saved(page);
  await page.reload();
  assert.match(await page.locator('#resumeBox').innerText(), /SÉANCE EN PAUSE/);
  await page.clock.fastForward(120_000);
  await page.locator('#resume').click();
  const after = await saved(page);
  assert.deepEqual(after.run.log, before.run.log);
  assert.equal(after.run.elapsedMs, before.run.elapsedMs);
  assert.equal(after.run.remainingMs, before.run.remainingMs);
  await page.locator('#doneSet').click(); // Skip recovery, not another set
  assert.equal((await saved(page)).run.log.length, 1);
}));

test('partial summary, pain, RPE and only performed exercises persist', () => scenario(async page => {
  await begin(page);
  await page.clock.fastForward(10_000);
  await page.locator('#doneSet').click();
  const entry = (await saved(page)).run.log[0];
  await page.locator('#abort').click();
  await page.locator('[data-rpe="6"]').click();
  await page.locator('#painDetails summary').click();
  await page.locator('#painList [data-p="0"]').click();
  await page.reload();
  await page.locator('#resume').click();
  assert.equal(await page.locator('[data-rpe="6"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#painList [data-p="0"]').getAttribute('aria-pressed'), 'true');
  await page.locator('#save').click();
  const h = (await state(page)).history[0];
  assert.deepEqual(h.exs, [entry.name]);
  assert.deepEqual(h.pats, [entry.pat]);
  assert.deepEqual(h.pain, [entry.name]);
  assert.equal(h.rpe, 6);
  assert.equal(h.elapsedSeconds, 10);
  assert.equal(await saved(page), null);
  await page.locator('[data-v="hist"]').click();
  assert.match(await page.locator('.history-entry summary').innerText(), /PARTIELLE/);
  await page.locator('.history-entry summary').click();
  assert.match(await page.locator('.history-detail').innerText(), new RegExp(entry.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
}));

test('entirely skipped force workout never becomes a recorded session', () => scenario(async page => {
  await begin(page);
  await skipToEnd(page);
  assert.equal(await page.locator('#save').isDisabled(), true);
  await page.reload();
  await page.locator('#resume').click();
  assert.equal(await page.locator('#save').isDisabled(), true);
  await page.locator('#discardSession').click();
  await page.locator('[data-v="stats"]').click();
  assert.equal(await page.locator('.statnum').first().innerText(), '0');
}));

test('complete force workout records all series and all nine patterns', () => scenario(async page => {
  await begin(page);
  const total = (await saved(page)).run.plannedSets;
  for (let i = 0; i < total; i++) {
    if ((await saved(page)).run.rest) await page.locator('#doneSet').click();
    await page.clock.fastForward(2_000);
    await page.locator('#doneSet').click();
  }
  assert.equal(await page.locator('#v-end').isVisible(), true);
  await page.locator('#save').click();
  const h = (await state(page)).history[0];
  assert.equal(h.completed, true);
  assert.equal(h.sets.length, total);
  assert.equal(h.pats.length, 9);
  assert.equal(h.elapsedSeconds, total * 2);
}));

test('VO2 recovery previews the correct station; skipped blocks get no credit', () => scenario(async page => {
  await begin(page, 'vo2');
  const initial = await saved(page);
  await page.clock.fastForward(3_000);
  await page.locator('#doneSet').click();
  assert.equal(await page.locator('#now').innerText(), initial.wod.ex[1].n);
  await page.locator('#skipEx').click(); // Recovery
  await page.locator('#skipEx').click(); // Skip second station
  await skipToEnd(page);
  await page.locator('#save').click();
  const h = (await state(page)).history[0];
  assert.equal(h.blocks.length, 1);
  assert.equal(h.blocks[0].seconds, 3);
  assert.deepEqual(h.exs, [initial.wod.ex[0].n]);
  assert.equal(h.completed, false);
}));

test('mobility completes automatically without a redundant final recovery', () => scenario(async page => {
  await begin(page, 'mobility');
  const initial = await saved(page);
  for (let i = 0; i < 100 && !await page.locator('#v-end').isVisible(); i++) {
    await page.clock.fastForward((await saved(page)).run.remainingMs);
  }
  assert.equal(await page.locator('#v-end').isVisible(), true);
  await page.locator('#save').click();
  const h = (await state(page)).history[0];
  assert.equal(h.completed, true);
  assert.equal(h.blocks.length, initial.run.plannedBlocks);
  assert.equal(h.sets.length, 0);
  const expected = initial.wod.ex.reduce((n, e) => n + e.dur, 0) + initial.wod.circuit.rest * (initial.wod.ex.length - 1);
  assert.equal(h.elapsedSeconds, expected);
}));

test('searchable collapsed load settings retain explicit zero weights', () => scenario(async page => {
  await page.locator('[data-v="lvl"]').click();
  assert.equal(await page.locator('.kbDetails[open]').count(), 0);
  await page.locator('#levelSearch').fill('Swing 2 mains');
  assert.equal(await page.locator('#lvlList > .card').count(), 1);
  const minus = page.locator('[data-wlv="Swing 2 mains:-2"]');
  for (let i = 0; i < 8; i++) await minus.click();
  assert.equal((await state(page)).weights['Swing 2 mains'], 0);
  assert.match(await page.locator('.kbRow').innerText(), /0kg/);
  await page.reload();
  await page.locator('[data-v="lvl"]').click();
  await page.locator('#levelSearch').fill('Swing 2 mains');
  assert.match(await page.locator('.kbRow').innerText(), /0kg/);
}));

test('legacy records survive export and duplicate import alongside actual durations', () => scenario(async page => {
  const legacy = { d: epoch.getTime() - 14 * 86400000, dur: 40, mode: 'force', kind: 'volume', rpe: 6,
    pats: ['hinge'], exs: ['Swing 2 mains'], sets: [{ name: 'Swing 2 mains', pat: 'hinge', weight: 16, reps: 10 }] };
  await page.evaluate(h => localStorage.setItem('wodapp', JSON.stringify({ history: [h] })), legacy);
  await page.reload();
  await begin(page);
  await page.clock.fastForward(5_000);
  await page.locator('#doneSet').click();
  await page.locator('#abort').click();
  await page.locator('#save').click();
  await page.locator('[data-v="hist"]').click();
  assert.match(await page.locator('#histList').innerText(), /40 min prévues/);
  assert.match(await page.locator('#histList').innerText(), /5 s/);
  const downloading = page.waitForEvent('download');
  await page.locator('#export').click();
  const download = await downloading;
  const data = await readFile(await download.path());
  const exported = JSON.parse(data.toString());
  assert.equal(exported.history.length, 2);
  assert.deepEqual(exported.history[0], legacy);
  await page.locator('#importFile').setInputFiles({ name: 'seances-test.json', mimeType: 'application/json', buffer: data });
  await page.waitForFunction(() => document.getElementById('importMsg').textContent.includes('Rien de nouveau'));
  assert.equal((await state(page)).history.length, 2);
}));

test('small mobile screens keep every mode and primary action usable', () => scenario(async page => {
  await assertLayout(page);
  for (const view of ['lvl', 'hist', 'stats', 'help']) {
    await page.locator(`[data-v="${view}"]`).click();
    await assertLayout(page);
  }
  for (const mode of ['force', 'vo2', 'mobility']) {
    await page.locator('[data-v="home"]').click();
    if (mode === 'force') {
      await page.evaluate(() => localStorage.setItem('wodapp', JSON.stringify({ forceDeloadNext: true })));
      await page.reload();
    }
    await prepare(page, mode);
    await assertLayout(page);
    await page.locator('#start').click();
    await page.locator('#doneSet').click();
    await page.locator('#doneSet').click();
    await assertLayout(page);
    await page.locator('#doneSet').scrollIntoViewIfNeeded();
    const box = await page.locator('#doneSet').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320);
    assert.ok(box.y >= 0 && box.y + box.height <= 568);
    await page.locator('#abort').click();
    await assertLayout(page);
    await page.locator('#discardSession').click();
  }
}, { viewport: { width: 320, height: 568 } }));

test('failed storage write retains the summary instead of losing the session', () => scenario(async page => {
  await begin(page);
  await page.locator('#doneSet').click();
  await page.locator('#abort').click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    window.restoreStorage = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function (key, value) {
      if (key === 'wodapp') throw new DOMException('Full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.locator('#save').click();
  assert.equal(await page.locator('#v-end').isVisible(), true);
  assert.equal((await state(page)).history.length, 0);
  assert.equal((await saved(page)).run.log.length, 1);
  await page.evaluate(() => window.restoreStorage());
  await page.locator('#save').click();
  assert.equal((await state(page)).history.length, 1);
}));

test('cached app can reload, generate and resume entirely offline', () => scenario(async (page, context) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await begin(page);
  await page.locator('#doneSet').click();
  const before = await saved(page);
  await page.reload();
  await page.locator('#resume').click();
  assert.deepEqual((await saved(page)).run.log, before.run.log);
  assert.equal(await page.locator('#v-run').isVisible(), true);
}));

test('manual pre-session charge overrides the automatic load suggestion', () => scenario(async page => {
  const history = [2, 1].map(days => ({ d: epoch.getTime() - days * 86400000, dur: 30, mode: 'force', kind: 'volume', rpe: 7,
    pats: ['hinge'], exs: ['Swing 2 mains'], sets: [{ name: 'Swing 2 mains', pat: 'hinge', weight: 16, reps: 20 }] }));
  await page.evaluate(history => localStorage.setItem('wodapp', JSON.stringify({ history, weights: { 'Swing 2 mains': 16 } })), history);
  await page.reload();
  await prepare(page);
  await page.locator('[data-swap="0"]').click();
  await page.locator('[data-pick="1:0"]').click();
  const input = page.locator('[data-plan-weight="0"]');
  assert.equal(await input.inputValue(), '18');
  await input.fill('20');
  await input.press('Tab');
  await page.locator('#start').click();
  await page.locator('#doneSet').click();
  await page.locator('#doneSet').click();
  for (let i = 0; i < 9 && (await page.locator('#now').innerText()) !== 'Swing 2 mains'; i++) await page.locator('#skipEx').click();
  assert.equal(await page.locator('#now').innerText(), 'Swing 2 mains');
  await page.locator('#doneSet').click();
  assert.equal((await saved(page)).run.log[0].weight, 20);
}));

test('time-held sets are logged and edited in seconds, and mute persists', () => scenario(async page => {
  await prepare(page);
  await page.locator('[data-swap="6"]').click();
  await page.locator('[data-pick="0:0"]').click(); // Suitcase carry
  await page.locator('#start').click();
  await page.locator('#doneSet').click();
  await page.locator('#doneSet').click();
  for (let i = 0; i < 9 && (await page.locator('#now').innerText()) !== 'Suitcase carry'; i++) await page.locator('#skipEx').click();
  assert.equal(await page.locator('#now').innerText(), 'Suitcase carry');
  assert.equal(await page.locator('[data-log="rp:1"]').count(), 0);
  await page.locator('#soundToggle').click();
  assert.equal((await state(page)).sound, false);
  await page.clock.fastForward(20_000);
  await page.locator('#doneSet').click();
  await page.reload();
  await page.locator('#resume').click();
  assert.equal(await page.locator('#soundToggle').getAttribute('aria-pressed'), 'false');
  await page.locator('#abort').click();
  await page.locator('[data-recap="0"]').click();
  await page.locator('[data-rec="t:1:0"]').click();
  await page.locator('#save').click();
  const entry = (await state(page)).history[0].sets[0];
  assert.equal(entry.reps, null);
  assert.equal(entry.seconds, 25);
}));

test('weekly regularity survives Monday and the Zurich daylight-saving change', () => scenario(async page => {
  const dates = ['2026-03-22T22:30:00Z', '2026-03-28T10:00:00Z', '2026-03-29T21:30:00Z'];
  const history = dates.map(d => ({ d: Date.parse(d), dur: 30, mode: 'force', kind: 'volume', rpe: 7, pats: [], exs: [], sets: [] }));
  await page.evaluate(history => localStorage.setItem('wodapp', JSON.stringify({ history })), history);
  await page.reload();
  await page.locator('[data-v="stats"]').click();
  assert.equal(await page.locator('.statnum').nth(1).innerText(), '2');
  assert.deepEqual((await page.locator('.freqn').allTextContents()).slice(-3), ['1', '2', '']);
}, {}, new Date('2026-03-30T10:00:00Z')));
