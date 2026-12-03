import {test, expect} from './browser.mjs';
import {email} from './data.mjs';

for (const scenario of ['empty funding methods', 'disabled guest capabilities']) {
  test(`${scenario}: show unavailable actions and validate locally before login or payment`, async ({page, fixture}) => {
    if (scenario === 'empty funding methods') {
      fixture.config.paymentMethods = [];
    } else {
      fixture.config.capabilities.walletTopUpEnabled = false;
      fixture.config.capabilities.guestSteamRefillEnabled = false;
    }
    await page.goto('/#topups');
    const wallet = page.locator('#balance form');
    const steam = page.locator('#steam form');
    const walletSubmit = wallet.getByRole('button', {name:/Пополнить баланс/});
    const steamSubmit = steam.getByRole('button', {name:/Пополнить Steam/});
    await expect(walletSubmit).toHaveAccessibleName(/недоступно/i);
    await expect(steamSubmit).toHaveAccessibleName(/недоступно/i);
    if (scenario === 'empty funding methods') {
      await expect(wallet.locator('.payment-choice')).toHaveText(/нет доступных способов оплаты/i);
    }
    await wallet.getByLabel('Сколько Chips зачислить').fill('16');
    await walletSubmit.click();
    await expect(wallet.getByRole('status')).toContainText('Минимальное пополнение');
    await wallet.getByLabel('Сколько Chips зачислить').fill('34');
    await expect(wallet.locator('.topup-total strong')).toHaveText('20 ₽');
    await walletSubmit.click();
    await expect(wallet.getByRole('status')).toContainText('Пополнение временно недоступно');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await steam.getByLabel('Логин Steam').fill('fixture_player');
    await steam.getByLabel('Почта для чека').fill(email);
    await steam.getByLabel('На баланс Steam').fill('49');
    await steamSubmit.click();
    await expect(steam.getByRole('status')).toContainText(/от 50/);
    await steam.getByLabel('На баланс Steam').fill('100');
    await expect(steam.locator('.topup-total strong')).toHaveText('105 ₽');
    await steamSubmit.click();
    await expect(steam.getByRole('status')).toContainText('Пополнение временно недоступно');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(fixture.calls.filter(c => c.path.startsWith('/auth/') || c.path.startsWith('/payments/'))).toEqual([]);
  });
}

test('enabled guest sees both funding methods and can open Steam sign-in for a wallet top-up', async ({page,fixture}) => {
  fixture.config.paymentMethods = ['card','sbp'];
  await page.goto('/#topups');
  const wallet = page.locator('#balance form');
  await expect(wallet.locator('.payment-choice')).toHaveText('Банковская карта или СБП');
  await expect(page.locator('#steam form').getByRole('button',{name:'Пополнить Steam',exact:true})).toBeVisible();
  await wallet.getByRole('button',{name:'Пополнить баланс',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('link',{name:'Войти через Steam'})).toBeVisible();
});

test('Steam amount and login align with each other and the adjacent Chips form', async ({page}) => {
  await page.goto('/#topups');
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 1024, 768, 601, 390, 320]) {
    await page.setViewportSize({width, height: 900});
    const fields = await page.locator('#steam .money-input, #steam .steam-fields .text-input, #balance .money-input')
      .evaluateAll(nodes => nodes.map(node => {
        const {bottom, left, right} = node.getBoundingClientRect();
        return {bottom, left, right};
      }));
    const [amount, login, chips] = fields;
    expect(login.left, `Steam fields at ${width}px`).toBeGreaterThan(amount.right);
    expect(Math.abs(amount.bottom - login.bottom)).toBeLessThan(1);
    if (width > 600) expect(Math.abs(amount.bottom - chips.bottom)).toBeLessThan(1);
  }
});
