import assert from 'node:assert/strict';

export async function interactionFrame(page, s) {
  const card = page.locator('.product-card').first();
  const trigger =
    s.transition === 'filter'
      ? page.locator('.filter-toggle')
      : s.transition === 'menu'
        ? page.locator('.mobile-toggle')
        : card.locator('.product-image-button');
  await trigger.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (const a of document.getAnimations())
      if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
  });
  const timeline = await page.context().newCDPSession(page);
  await timeline.send('Animation.enable');
  await timeline.send('Animation.setPlaybackRate', { playbackRate: 0 });
  // Pin dynamic WAAPI reveals at creation. CSS transitions are paused synchronously
  // on the following capture, while the real native transition object still exists.
  await page.evaluate((time) => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const a = animate.apply(this, args);
      a.pause();
      a.currentTime = time;
      return a;
    };
  }, s.sample);
  const border = s.transition === 'hover' || s.transition === 'focus';
  if (border) {
    if (s.transition === 'hover') await trigger.hover();
    else {
      await page.locator('.saved-filter').focus();
      await page.keyboard.press('Tab');
      assert(await card.locator('.favorite-button').evaluate((el) => el.matches(':focus-visible')));
    }
    if (s.exit) {
      await page.evaluate(() => {
        for (const a of document.getAnimations()) if (a.constructor.name === 'CSSTransition') a.finish();
      });
      if (s.transition === 'hover') await page.mouse.move(1, 1);
      else await page.keyboard.press('Shift+Tab');
    }
  } else if (s.transition === 'hold') {
    const box = await trigger.boundingBox();
    await page.evaluate(() =>
      document.addEventListener(
        'touchstart',
        (event) => {
          window.__visualHeld =
            event.isTrusted && event.touches.length === 1 && !!event.target.closest('.product-image-button');
        },
        { once: true, passive: true, capture: true },
      ),
    );
    await timeline.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    assert(await page.evaluate(() => window.__visualHeld), 'Missing trusted touchstart on product');
    // The page context closes after the sample; the finger stays down throughout it.
  } else {
    if (s.touch) await trigger.tap();
    else await trigger.click();
    if (s.transition === 'modal') await page.locator('dialog[open]').waitFor();
    if (s.transition === 'filter') await page.locator('.filters-open').waitFor();
    if (s.transition === 'menu') await page.locator('.main-nav.is-open').waitFor();
    if (s.exit) {
      if (s.transition === 'modal') await page.keyboard.press('Escape');
      else if (s.touch) await trigger.tap();
      else await trigger.click();
    }
  }
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const info = await page.evaluate(
    ({ time, mode }) => {
      const all = document.getAnimations();
      for (const a of all) {
        a.pause();
        a.currentTime = time;
      }
      return {
        native: all.length,
        active: document.activeElement?.className,
        dialog: !!document.querySelector('dialog[open]'),
        filters: !!document.querySelector('.filters-open'),
        menu: !!document.querySelector('.main-nav.is-open'),
        phase: mode,
        heldTouch: !!window.__visualHeld,
        cssActive: !!document.querySelector('.product-image-button:active'),
      };
    },
    { time: s.sample, mode: s.exit ? 'exit' : 'entry' },
  );
  if (border) {
    assert(
      await card.evaluate(
        (el, { exit, mode }) => el.matches(mode === 'hover' ? ':hover' : ':focus-within') !== !!exit,
        { exit: s.exit, mode: s.transition },
      ),
    );
    info.opacity = await card.evaluate((el) => Number(getComputedStyle(el, '::after').opacity));
    assert(info.opacity > 0 && info.opacity < 1, 'Missing intermediate card border opacity: ' + info.opacity);
    info.borderFrames = await card.evaluate((el, time) => {
      const effect = el
        .getAnimations({ subtree: true })
        .find((a) => a.transitionProperty === 'opacity' && a.effect.pseudoElement === '::after');
      if (!effect) throw Error('Missing native opacity transition on ::after');
      const frames = [0, 55, 110, 165, 220].map((t) => {
        effect.currentTime = t;
        const css = getComputedStyle(el, '::after');
        return { time: t, opacity: css.opacity, color: css.borderColor, width: css.borderWidth };
      });
      effect.currentTime = time;
      return frames;
    }, s.sample);
  }
  if (s.transition === 'modal') assert.equal(info.dialog, !s.exit);
  if (s.transition === 'filter') assert.equal(info.filters, !s.exit);
  if (s.transition === 'menu') assert.equal(info.menu, !s.exit);
  return info;
}
