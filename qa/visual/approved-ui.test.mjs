import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { approvedUI } from './approved-ui.mjs';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });

// Small archive-shaped documents run in a real browser, including label.control,
// live form values, native disabled states, URL targets and text beside SVGs.
const shell = '<nav class="main-nav"><a href="/catalog">Скины</a><a href="/#blind-choice">Слепой выбор</a><a href="/#steam">Steam</a><a href="/#arsenal">Конструктор</a></nav><nav class="footer-index"><a href="/catalog"><span>01</span>Скины</a></nav>';
const arrow = '<svg width="20" height="20"><path d="M5 12h14"/></svg>';
async function verify(html, scene, expected, check) {
  const page = await browser.newPage();
  try {
    await page.setContent(shell + html);
    const args = { scene, expected };
    const count = await page.evaluate(approvedUI, { ...args, plan: {} });
    assert.ok(count > 0, 'archive was transformed');
    const before = await page.content();
    const plan = await page.evaluate(approvedUI, args);
    assert.ok(Object.keys(plan).length > 0);
    assert.ok(Object.values(plan).every(value => value === true));
    assert.equal(await page.content(), before, 'inspection is read-only');
    async function rejects(selector, change) {
      const previous = await page.content();
      await page.locator(selector).evaluate(change);
      await assert.rejects(page.evaluate(approvedUI, args), /Approved UI/);
      await page.setContent(previous);
    }
    await check(page, rejects);
  } finally {
    await page.close();
  }
}
const cart = (label) => `<div class="cart-page"><div class="delivery-note"><a class="text-link" href="/account">Добавить trade-URL ${arrow}</a></div><aside class="order-summary"><fieldset class="checkout-method"><legend>Способ оплаты</legend><label>Баланс Chips</label><label>Банковская карта</label><label>СБП</label></fieldset><div class="order-total"><span>Итого</span><strong>18,25 <small>Chips</small></strong><span>≈ 10,74 ₽</span><small class="total-rounding">Рублёвый итог рассчитан по общей сумме Chips.</small></div><button class="button primary full">${label}${arrow}</button><div class="payment-row"><span>К оплате</span><b>Карта</b><b>СБП</b></div></aside></div>`;
for (const [name, auth, funds, balance, shortfall, href] of [
  ['guest', false, 0, '', '', ''],
  ['funded', true, 500000, 'Ваш баланс: 5\u00a0000 Chips', '', ''],
  ['shortfall', true, 0, 'Ваш баланс: 0 Chips', 'Не хватает 18,25 Chips (≈ 10,74 ₽)', '/account?tab=balance&returnTo=cart&amount=18.25'],
  ['minimum', true, 1000, 'Ваш баланс: 10 Chips', 'Не хватает 8,25 Chips (≈ 4,85 ₽)', '/account?tab=balance&returnTo=cart&amount=17'],
]) {
  test('exact cart controls for ' + name, async () => {
    const scene = { route: '/cart', cart: true, auth, funds };
    const expected = { totalMinor: 1825, balance, shortfall, topupHref: href };
    await verify(cart(auth ? 'Купить предметы' : 'Войти и продолжить'), scene, expected, async (page, rejects) => {
      const action = page.locator('.order-summary > .button');
      assert.equal(await action.textContent(), shortfall ? 'Пополнить баланс ' : auth ? 'Купить предметы' : 'Войти через Steam');
      assert.equal(await action.locator('svg path').count(), 1);
      assert.equal(await page.locator('.order-summary .payment-row,fieldset').count(), 0);
      assert.equal(await page.locator('.delivery-note a').getAttribute('href'), '/account?trade=1&returnTo=cart');
      await rejects('.order-total strong', e => { e.firstChild.data = '18,24 '; });
      if (auth) await rejects('.checkout-method > .fine-print', e => { e.textContent = 'Ваш баланс: 1 Chips'; });
      if (shortfall) {
        assert.equal(await action.getAttribute('href'), href);
        await rejects('.order-summary > a', e => { e.href = '/account?tab=balance'; });
        await rejects('.total-rounding', e => { e.textContent += '0'; });
      } else {
        assert.equal(await action.isEnabled(), true);
        await rejects('.order-summary > button', e => { e.disabled = true; });
      }
    });
  });
}
for (const [name, scene] of [
  ['full', { route: '/item?id=fixture' }], ['quick', { route: '/catalog', action: 'modal' }],
]) {
  test(name + ' item shows Chips as its only payment method', async () => {
    const html = '<div class="product-detail"><div class="payment-row"><span>Способы оплаты</span><b>Карта</b><b>СБП</b></div></div>';
    await verify(html, scene, {}, async (page, rejects) => {
      assert.deepEqual(await page.locator('.payment-row > *').allTextContents(), ['Оплата', 'с баланса Chips']);
      await rejects('.payment-row b', e => { e.textContent = 'Карта'; });
    });
  });
}

const wallet = `<form><div class="topup-form-body"><div class="topup-amount">
  <label for="chips">Сколько Chips зачислить</label><div class="money-input"><input id="chips" value="1 000" required></div></div>
  <fieldset class="payment-choice topup-options"><legend>Способ оплаты</legend><label><input type="radio">Карта</label></fieldset></div>
  <div class="topup-total"><strong>588,24 ₽</strong></div><div class="topup-form-action"><button type="submit">Пополнить баланс ${arrow}</button></div></form>`;
const steam = `<article id="steam"><p class="muted">Зачисление на аккаунт Steam.<br>Комиссия 5% включена в итог.</p>
  <form><div class="topup-form-body"><div class="steam-fields"><div><label for="amount">На баланс Steam</label>
  <div class="money-input"><input id="amount" value="1 000" required></div></div><div><label class="field-label" for="recipient">Steam ID <span>17 цифр</span></label>
  <input id="recipient" class="text-input" inputmode="numeric" maxlength="17" required></div></div><div class="topup-options"><dl class="steam-summary"></dl></div></div>
  <div class="topup-total"><strong>1&nbsp;050 ₽</strong></div><div class="topup-form-action"><button type="submit">Проверить Steam ID${arrow}</button></div></form></article>`;
const readout = '<article><dl><div><dt>Float</dt><dd>0.140247</dd></div></dl></article>';
const home = `<main class="home"><section id="blind-choice"></section><section id="categories"></section>
  <div class="converter-heading"><p>Меняй любую сумму — ответ уже рядом.</p></div>${steam}<article id="balance">${wallet}</article>
  <section id="compare"><div class="compare-readout">${readout.repeat(2)}</div></section>
  <section id="faq"><div class="faq-articles">${Array.from({length:5}, (_, i) => '<article><span class="micro-label">0' + (i + 1) + '</span><h3>Архив</h3><p>Архив</p></article>').join('')}</div></section></main>`;
test('home replays seven ordered answers, receipt fields and the two guaranteed offer values', async () => {
  await verify(home, {route:'/'}, {comparisonFloats:[null, 0.121]}, async (page, rejects) => {
    assert.deepEqual(await page.locator('#faq h3').allTextContents(), [
      'Что такое Chips?', 'Как получить скин?', 'Чем пополнение Steam отличается от Chips?',
      'Как оплатить покупку?', 'Нужна ли регистрация?', 'Что указывать для пополнения Steam?', 'Скин не пришёл, что делать?',
    ]);
    assert.deepEqual(await page.locator('.compare-readout dd').allTextContents(), ['—', '0.121000']);
    assert.equal(await page.getByLabel('Логин Steam').count(), 1);
    assert.equal(await page.getByLabel('Почта для чека').count(), 1);
    assert.equal(await page.locator('#categories + #blind-choice').count(), 1);
    assert.equal(await page.locator('.footer-index span').textContent(), '01');
    await rejects('#faq article:nth-child(4) p', e => { e.textContent += ' ₽'; });
    await rejects('#faq article:nth-child(3)', e => { e.parentElement.append(e); });
    await rejects('#faq article:last-child a', e => { e.href = 'mailto:wrong@example.org'; });
    await rejects('.compare-readout article:last-child dd', e => { e.textContent = '—'; });
    await rejects('#steam input[type=email]', e => { e.required = false; });
    await rejects('#steam input[type=email]', e => { e.value = 'other@example.org'; });
    await rejects('#steam .topup-options label', e => { e.htmlFor = 'recipient'; });
    await rejects('#recipient', e => { e.maxLength = 17; });
    await rejects('#steam .topup-total strong', e => { e.textContent = '1 000 ₽'; });
    await rejects('#balance .money-input input', e => { e.value = '10'; });
    await rejects('.payment-choice p', e => { e.textContent = 'Карта'; });
    await rejects('.main-nav a[href="/catalog"]', e => { e.textContent = 'Скины'; });
  });
});
const sidebar = '<aside class="account-sidebar"><span class="steam-id">Не подключён</span></aside>';
test('account overview binds the Steam identity, available balance, email action and trade link', async () => {
  const html = sidebar + `<div class="account-tab-overview"><section class="account-balance"><span class="price-main">0 <small>Chips</small></span><small class="price-rub">≈ <!-- -->0<!-- --> ₽</small></section>
    <section class="account-panel trade-panel"><form class="trade-form"><a class="text-link" href="https://steamcommunity.com/my/tradeoffers/privacy">Где найти trade-URL</a></form></section>
    <section class="account-panel recent-panel"><div class="panel-heading"><button class="text-link">Все покупки ${arrow}</button></div></section></div>`;
  await verify(html, {route:'/account', auth:true, funds:1700}, {}, async (page, rejects) => {
    assert.equal(await page.locator('.steam-id').textContent(), '76561198000000001');
    assert.equal(await page.locator('.price-main').textContent(), '17 Chips');
    assert.deepEqual(await page.locator('.price-rub').evaluate(el => [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.data)), ['≈ ', '10', ' ₽']);
    assert.equal(await page.getByRole('button', {name:'Подтвердить почту'}).count(), 1);
    await rejects('.trade-form a', e => { e.href = '/cart'; });
    await rejects('.trade-panel + section button', e => { e.disabled = true; });
    await rejects('.steam-id', e => { e.textContent = '76561198000000002'; });
    await rejects('.price-main', e => { e.firstChild.data = '16 '; });
  });
});
test('account top-up requires the 17 Chips minimum at the fixed exchange rate', async () => {
  const html = sidebar + '<section class="account-topup"><p class="muted">1 ₽ = 1,7 Chips. Пополнение Steam находится в отдельном разделе.</p>' + wallet + '</section>';
  await verify(html, {route:'/account', auth:true, action:'balance'}, {}, async (page, rejects) => {
    assert.equal(await page.locator('.account-topup > p').textContent(), '1 ₽ = 1,7 Chips. Минимальное пополнение — 17 Chips (10 ₽).');
    await rejects('.account-topup > p', e => { e.textContent = e.textContent.replace('17', '10'); });
  });
});
test('guest account keeps the original arrow and provides an enabled Steam sign-in', async () => {
  await verify('<div class="account-guest"><button class="button primary">Открыть кабинет ' + arrow + '</button></div>', {route:'/account'}, {}, async (page, rejects) => {
    assert.equal(await page.getByRole('button', {name:'Войти через Steam'}).count(), 1);
    assert.equal(await page.locator('.account-guest button svg path').count(), 1);
    await rejects('.account-guest button', e => { e.disabled = true; });
  });
});
