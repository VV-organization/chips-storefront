import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { repaint } from './repaint.mjs';
import { interactionFrame } from './transitions.mjs';
import { approvedUI } from './approved-ui.mjs';
import { compare } from './compare.mjs';
import { pseudoBounds } from './pseudo-bounds.mjs';
import { snapshot } from './snapshot.mjs';
import { matrix } from './scenes.mjs';
import { rulesFor, cartExpectations } from './allowances.mjs';
import { installFixtures, items, gameItems } from './fixtures.mjs';

const [reference, candidate, out, profile = 'full', only] = process.argv.slice(2);
if (!out || !['full', 'quick'].includes(profile))
  throw Error('Usage: node measure.mjs REFERENCE_URL CANDIDATE_URL OUTPUT_DIR [full|quick] [case name]');
for (const url of [reference, candidate])
  assert.equal(new URL(url).hostname, '127.0.0.1', 'Requires local fixture origins');
const [sceneFilter, sizeFilter] = only?.split('@') ?? [];
const allTasks = matrix(profile).filter(
  (s) => (!sceneFilter || s.name === sceneFilter) && (!sizeFilter || s.w + 'x' + s.h === sizeFilter),
);
const selections = process.env.PARITY_CASE_IDS
  ? new Set(JSON.parse(await readFile(process.env.PARITY_CASE_IDS, 'utf8')))
  : null;
if (selections) {
  const ids = new Set(allTasks.map(s => s.name + '-' + s.w + 'x' + s.h));
  for (const id of selections) assert(ids.has(id), 'Unknown case: ' + id);
}
const eligible = selections ? allTasks.filter(s => selections.has(s.name + '-' + s.w + 'x' + s.h)) : allTasks;
const [shard, total] = (process.env.PARITY_SHARD ?? '1/1').split('/').map(Number);
assert(Number.isInteger(shard) && Number.isInteger(total) && shard >= 1 && shard <= total);
const tasks = eligible.filter((_, i) => i % total === shard - 1);
assert(tasks.length, 'No matching cases');
const jobs = Number(process.env.PARITY_JOBS ?? 2);
assert(Number.isInteger(jobs) && jobs >= 1 && jobs <= 8);
const browser = await chromium.launch({ args: ['--force-color-profile=srgb'] });
const results = [];
const summary = {
  reference,
  candidate,
  referenceCommit: process.env.PARITY_REF,
  candidateHeadAtCopy: process.env.PARITY_HEAD,
  harnessHead: process.env.PARITY_HARNESS_HEAD,
  chromium: browser.version(),
  platform: process.platform,
  profile,
  shard,
  total,
  planned: tasks.length,
  results,
};
const sameArchive =
  reference === candidate ||
  Boolean(
    process.env.PARITY_CANDIDATE_REF &&
    process.env.PARITY_REF &&
    process.env.PARITY_REF === process.env.PARITY_HEAD,
  );
async function capture(url, s, dir, role, inspectPaint = false) {
  const intro = s.motionTime !== undefined,
    reveal = s.revealTime !== undefined,
    motion = intro || reveal;
  const rules = rulesFor(s, items[0].priceMinor),
    expected = {
      ...cartExpectations(s, items[0].priceMinor),
      totalMinor: s.cart ? items[0].priceMinor : 0,
      // The catalog DTO fixtures expose no measured wear for either compared item.
      comparisonFloats: [null, null],
    };
  const errors = [];
  let frame;
  const context = await browser.newContext({
    viewport: { width: s.w, height: s.h },
    deviceScaleFactor: 1,
    hasTouch: s.touch,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    reducedMotion: motion ? 'no-preference' : 'reduce',
    colorScheme: 'dark',
    serviceWorkers: 'block',
  });
  try {
    await installFixtures(context, url, s, errors);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    if (reveal)
      await page.addInitScript((time) => {
        // A short catalog loader can expose the footer for a single frame. Start
        // visibility effects on the fixture's loaded grid on both navigations.
        const Native = window.IntersectionObserver;
        let pending = new Map();
        window.IntersectionObserver = class extends Native {
          observe(target) {
            if (!pending) return super.observe(target);
            if (!pending.has(this)) pending.set(this, new Set());
            pending.get(this).add(target);
          }
          unobserve(target) {
            pending?.get(this)?.delete(target);
            super.unobserve(target);
          }
          disconnect() {
            pending?.delete(this);
            super.disconnect();
          }
        };
        window.__visualObserveCatalog = () => {
          const waiting = pending;
          pending = null;
          for (const [observer, targets] of waiting)
            for (const target of targets) if (target.isConnected) observer.observe(target);
        };
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
          const a = animate.apply(this, args);
          a.pause();
          a.currentTime = time;
          return a;
        };
      }, s.revealTime);
    if (intro) {
      // JS canvas and intro cleanup run on a deterministic RAF/timer clock. Native
      // animation effects are sampled separately through their own currentTime.
      await page.clock.install({ time: new Date('2026-01-02T12:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-02T12:05:00Z'));
    }
    if (intro)
      await page.addInitScript(() => {
        // Headless RAF otherwise starts at a different fractional frame on each
        // navigation. Drive the app's real callbacks on one explicit frame clock.
        let now = 1000,
          id = 0,
          queue = new Map();
        Object.defineProperty(performance, 'now', { configurable: true, value: () => now });
        window.requestAnimationFrame = (callback) => {
          queue.set(++id, callback);
          return id;
        };
        window.cancelAnimationFrame = (key) => queue.delete(key);
        window.__visualStep = (time) => {
          now = 1000 + time;
          const ready = queue;
          queue = new Map();
          for (const callback of ready.values()) callback(now);
        };
        const Native = window.IntersectionObserver;
        window.IntersectionObserver = class extends Native {
          constructor(callback, options) {
            super((entries, observer) => {
              callback(entries, observer);
              if (entries.some((entry) => entry.target.matches('canvas.orbital-field') && entry.isIntersecting))
                window.__visualCanvasStarted = true;
            }, options);
          }
        };
      });
    const response = await page.goto(url + s.route, { waitUntil: 'load' });
    assert.equal(await page.evaluate(() => matchMedia('(hover:none)').matches), Boolean(s.touch));
    assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), Boolean(s.touch));
    assert(response?.ok(), 'HTTP ' + response?.status());
    await page.locator(s.ready).first().waitFor({ state: 'attached' });
    if (s.fixtureCount) assert.equal(await page.locator('.product-card').count(), s.fixtureCount);
    if (s.cart)
      assert(
        (await page.locator('.cart-item').first().innerText()).includes(items[0].finish),
        'Wrong cart item',
      );
    const fixture = gameItems[s.game ?? 'cs2'][0];
    if (s.fixtureCount)
      assert(
        (await page.locator('.product-card').first().innerText()).includes(fixture.finish),
        'Wrong catalog game',
      );
    if (s.name === 'item' || s.name.startsWith('item-'))
      assert((await page.locator('.detail-content h1').innerText()).includes(fixture.finish), 'Wrong item');
    if (intro) {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => document.querySelector('[data-motion-state]'), null, { polling: 25 });
      await page.waitForFunction(
        () =>
          window.__visualCanvasStarted &&
          document.querySelector('canvas.orbital-field')?.width ===
            document.querySelector('canvas.orbital-field').clientWidth,
        null,
        { polling: 25 },
      );
      await page.evaluate(() => window.__visualStep(0));
      assert.equal(await page.locator('.brand-intro').getAttribute('data-state'), 'playing');
      // Run emulated JS time, then pin native timelines; intro starts on first RAF.
      await page.evaluate((time) => {
        for (let t = 16; t < time; t += 16) window.__visualStep(t);
        if (time) window.__visualStep(time);
      }, s.motionTime);
      if (s.motionTime) await page.clock.runFor(s.motionTime);
      const n = await page.evaluate((time) => {
        const animations = document.getAnimations();
        for (const a of animations) {
          a.pause();
          a.currentTime = time;
        }
        return animations.filter((a) => a.effect?.target?.closest('.brand-intro')).length;
      }, s.motionTime);
      assert(n >= 2, 'Missing native intro animations');
    } else if (reveal) {
      await page.waitForLoadState('networkidle');
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.__visualObserveCatalog();
      });
      // Capture the native page-entry animations as they are created, including those
      // that run on pseudo-elements. Hold the identical local effect time on both pages.
      await page.waitForFunction(
        () => document.getAnimations().some((a) => a.effect?.target?.closest('.catalog-page')),
        null,
        { polling: 25 },
      );
      const n = await page.evaluate((time) => {
        const animations = document.getAnimations();
        for (const a of animations) {
          a.pause();
          a.currentTime = time;
        }
        return animations.length;
      }, s.revealTime);
      assert(n > 0, 'Missing catalog reveal');
    } else {
      await page.waitForLoadState('networkidle');
      if (s.transition) {
        // Both documents start the interaction from a fully revealed, hydrated page.
        // This removes the variable visibility of the footer behind the async loader.
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        frame = await interactionFrame(page, s);
      }
      if (s.anchor)
        await page
          .locator(s.anchor)
          .evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      const first = page.locator('.product-card').first();
      if (['hover', 'focus', 'modal', 'dismiss'].includes(s.action)) {
        const trigger = first.locator('.product-image-button');
        await trigger.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        if (s.action === 'hover') {
          await trigger.hover();
          assert(await first.evaluate((el) => el.matches(':hover')));
        } else if (s.action === 'focus') {
          await first.locator('.favorite-button').focus();
          await page.keyboard.press('Tab');
          assert(await trigger.evaluate((el) => el.matches(':focus-visible')));
        } else {
          if (s.touch) await trigger.tap();
          else await trigger.click();
          await page.locator('dialog[open] .quick-detail').waitFor();
          if (s.action === 'dismiss') {
            await page.keyboard.press('Escape');
            await page.locator('dialog[open]').waitFor({ state: 'detached' });
          }
        }
      } else if (s.action === 'menu') {
        if (s.touch) await page.locator('.mobile-toggle').tap();
        else await page.locator('.mobile-toggle').click();
        await page.locator('.mobile-toggle[aria-expanded=true]').waitFor();
        await page.locator('.main-nav').waitFor({ state: 'visible' });
      } else if (s.action === 'filter') {
        if (s.touch) await page.locator('.filter-toggle').tap();
        else await page.locator('.filter-toggle').click();
        await page.locator('.filters-open').waitFor();
      } else if (s.action === 'balance') {
        await page.locator('.account-sidebar').getByRole('button', { name: 'Пополнить баланс' }).click();
        await page.locator('.account-topup').waitFor();
      }
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      const visible = [...document.images].filter((img) => {
        const r = img.getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight && r.width > 0;
      });
      await Promise.all(visible.map((img) => img.decode()));
    });
    if (!motion) {
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      if (s.name === 'home')
        assert.equal(await page.locator('.brand-intro').getAttribute('data-state'), 'done');
    }
    assert.deepEqual(errors, [], 'Browser/fixture error: ' + errors.join(', '));
    async function read(label) {
      const data = await page.evaluate(snapshot, rules);
      data.frame = frame;
      data.pseudoBounds = await pseudoBounds(page, data);
      const png = await page.screenshot({
        path: join(dir, label + '.png'),
        animations: 'allow',
        caret: 'hide',
        timeout: 12000,
      });
      await writeFile(join(dir, label + '.json.gz'), gzipSync(JSON.stringify(data)));
      return { data, png };
    }
    async function paintProof(result) {
      if (!inspectPaint) return result;
      const initial = result.control ?? result;
      await repaint(page);
      const fresh = await read(role + '-repaint');
      const unchanged = compare(initial.data, fresh.data, initial.png, fresh.png, [], true);
      return { ...result, fresh, repaintDrift: unchanged.report.differences.length };
    }
    const original = await read(role);
    if (sameArchive) return await paintProof({ ...original, control: original });
    if (role === 'candidate') {
      try {
        await page.evaluate(approvedUI, { scene: s, expected });
        return await paintProof(original);
      } catch (error) {
        if (!error.message.includes('Approved UI:')) throw error;
        return { ...original, violation: error.message.split('\n')[0] };
      }
    }
    // The replay constructs the expected DOM only from the archive and fixed
    // fixture. A candidate validation failure cannot relax the reference oracle.
    const changed = await page.evaluate(approvedUI, { scene: s, expected, plan: {} });
    if (!changed) return await paintProof({ ...original, control: original });
    if (s.anchor)
      await page.locator(s.anchor).evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    if (intro) {
      // Allow the original storefront's MutationObserver to register the appended
      // FAQ nodes. Moving a section can restart its CSS animations in Chromium.
      // Sample those native effects at the same checkpoint as the untouched page.
      await page.evaluate(time => {
        window.__visualStep(time);
        for (const animation of document.getAnimations()) {
          animation.pause();
          animation.currentTime = time;
        }
      }, s.motionTime);
    }
    if (!motion)
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
    return await paintProof({ ...original, control: await read('control') });
  } finally {
    await context.close();
  }
}
try {
  await mkdir(out, { recursive: true });
  async function measureScene(scene) {
    const id = scene.name + '-' + scene.w + 'x' + scene.h;
    const dir = join(out, id);
    await mkdir(dir, { recursive: true });
    const row = { id };
    async function capturePair(destination, inspectPaint = false) {
      const pair = await Promise.allSettled([
        capture(reference, scene, destination, 'reference', inspectPaint),
        capture(candidate, scene, destination, 'candidate', inspectPaint),
      ]);
      for (const [idx, result] of pair.entries())
        if (result.status === 'rejected')
          throw Error(['reference', 'candidate'][idx] + ' ' + result.reason.message);
      return pair.map((r) => r.value);
    }
    try {
      const [a, b] = await capturePair(dir);
      const scoped = rulesFor(scene, items[0].priceMinor);
      const raw = compare(a.data, b.data, a.png, b.png, scoped, sameArchive);
      await writeFile(join(dir, 'raw.json.gz'), gzipSync(JSON.stringify(raw.report)));
      if (raw.diff) await writeFile(join(dir, 'raw.png'), raw.diff);
      const { report, diff } =
        a.control === a || a.control.data === a.data
          ? raw
          : compare(a.control.data, b.data, a.control.png, b.png, scoped, true);
      if (b.violation) report.differences.push({ kind: 'approved-ui', key: scene.route, after: b.violation });
      if (diff) await writeFile(join(dir, 'diff.png'), diff);
      await writeFile(join(dir, 'diff.json.gz'), gzipSync(JSON.stringify(report)));
      Object.assign(row, {
        ...report.stats,
        rawPixels: raw.report.pixels,
        pixels: report.pixels,
        allowed: raw.report.allowed.length,
        differences: report.differences.length,
        status: report.differences.length || report.pixels ? 'diff' : 'pass',
      });
      if (report.pixels && !report.differences.length) {
        // The original strict verdict is final. The second navigation supplies
        // diagnostic evidence only, even when every repainted pixel matches.
        try {
          const destination = join(dir, 'repaint');
          await mkdir(destination, { recursive: true });
          const [left, right] = await capturePair(destination, true);
          const first = compare(left.control.data, right.data, left.control.png, right.png, [], true);
          const fresh = compare(left.fresh.data, right.fresh.data, left.fresh.png, right.fresh.png, [], true);
          const proof = {
            repeatPixels: first.report.pixels,
            repeatDifferences: first.report.differences.length,
            repaintPixels: fresh.report.pixels,
            repaintDifferences: fresh.report.differences.length,
            referenceStateChanges: left.repaintDrift,
            candidateStateChanges: right.repaintDrift,
          };
          await writeFile(join(destination, 'proof.json'), JSON.stringify(proof, null, 2));
          row.paint = proof;
        } catch (error) {
          row.paint = { error: error.message };
        }
      }
    } catch (error) {
      Object.assign(row, { status: 'error', error: error.message });
    }
    console.log(JSON.stringify(row));
    return row;
  }
  for (let i = 0; i < tasks.length; i += jobs) {
    results.push(...(await Promise.all(tasks.slice(i, i + jobs).map(measureScene))));
    const file = process.env.PARITY_PART_SUMMARY ? 'shard-' + shard + '.json' : 'summary.json';
    await writeFile(join(out, file), JSON.stringify(summary, null, 2));
  }
} finally {
  await browser.close();
}
process.exitCode = results.some((r) => r.status === 'error')
  ? 2
  : results.some((r) => r.status === 'diff')
    ? 1
    : 0;
