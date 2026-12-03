import {test, expect, seedCustomer} from './browser.mjs';
import {email, otp, products, steamId, tradeUrl} from './data.mjs';
import {frontend, upstream} from './server.mjs';

test('three games survive reload, OpenID return and one atomic guest-cart merge', async ({page,fixture}) => {
  for (const product of products) {
    await page.goto('/catalog?game=' + product.game);
    const card = page.locator('.product-card').filter({has:page.getByRole('button',{name:'В корзину: ' + product.title,exact:true})});
    await card.getByRole('button',{name:'В корзину: ' + product.title,exact:true}).click();
    await expect(page.getByRole('link',{name:'Перейти в корзину: ' + product.title})).toBeVisible();
  }
  await page.goto('/cart');
  await expect(page.locator('.cart-item')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('.cart-item')).toHaveCount(3);
  expect(fixture.slugs).toEqual([]);
  await page.locator('.order-summary').getByRole('button',{name:/Войти/}).click();
  await page.getByRole('dialog').getByRole('link',{name:'Войти через Steam'}).click();
  await expect(page).toHaveURL(new RegExp('^' + upstream + '/issuer'));
  await page.getByRole('link',{name:'Return as fixture Steam customer'}).click();
  await expect(page).toHaveURL(frontend + '/cart');
  await expect.poll(()=>fixture.slugs).toEqual(products.map(p=>p.slug));
  await expect(page.locator('.cart-item')).toHaveCount(3);
  const merges = fixture.reads('POST','/cart/items/merge');
  expect(merges).toHaveLength(1);
  expect(merges[0].body).toEqual({expectedCartVersion:0,items:products.map(p=>({productSlug:p.slug,priceRevision:p.priceRevision}))});
  expect(fixture.reads('GET','/auth/steam/start')[0].params.get('returnTo')).toBe('/cart');
  expect(fixture.reads('GET','/auth/steam/callback')).toHaveLength(1);
  await page.reload();
  await expect(page.locator('.cart-item')).toHaveCount(3);
  expect(fixture.reads('POST','/cart/items/merge')).toHaveLength(1);
});

test('email binding and owned trade URL require successful server responses; logout closes the session', async ({context,page,fixture}) => {
  await seedCustomer(context);
  await page.goto('/account');
  await expect(page.getByText(steamId,{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Подтвердить почту'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Электронная почта').fill(email);
  await dialog.getByRole('button',{name:'Получить код'}).click();
  await dialog.getByLabel('Код из письма').fill('000000');
  await dialog.getByRole('button',{name:'Подтвердить',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('Не удалось');
  expect(fixture.linkedEmail).toBeNull();
  await dialog.getByLabel('Код из письма').fill(otp);
  await dialog.getByRole('button',{name:'Подтвердить',exact:true}).click();
  await expect(page.getByText(email,{exact:true})).toBeVisible();
  expect(fixture.reads('POST','/auth/email/challenges')[0].body).toEqual({email,purpose:'link_email'});
  const trade = page.getByLabel('Ссылка на обмен Steam');
  await trade.fill(tradeUrl.replace('partner=42','partner=43'));
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(page.locator('.trade-form').getByRole('alert')).toContainText('Не удалось сохранить');
  expect(fixture.trade).toBe(false);
  await trade.fill(tradeUrl);
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(page.getByText(/Trade-URL сохранён/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(email,{exact:true})).toBeVisible();
  await expect(page.getByText(/Trade-URL сохранён/)).toBeVisible();
  await page.getByRole('navigation',{name:'Разделы кабинета'}).getByRole('button',{name:'Выйти'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Выйти',exact:true}).click();
  await expect(page.locator('main').getByRole('button',{name:'Войти через Steam'})).toBeVisible();
  expect(fixture.reads('POST','/session/logout')).toHaveLength(1);
});

test('balance-only purchase survives double click, lost receipt and reload; order lines expose mixed fulfillment', async ({context,page,fixture}) => {
  fixture.available = 10200;
  fixture.trade = true;
  fixture.slugs = products.map(p=>p.slug);
  await seedCustomer(context);
  await page.goto('/cart');
  const cart = page.locator('.order-summary');
  await expect(cart.getByText('Оплата с баланса Chips')).toBeVisible();
  await expect(cart.getByText(/Карта|СБП/)).toHaveCount(0);
  const buy = cart.getByRole('button',{name:'Купить предметы'});
  await expect(buy).toBeEnabled();
  fixture.failOnce('/checkout/cart',503,true);
  const gate = fixture.holdNext('/checkout/cart');
  try {
    await buy.dblclick();
    await gate.entered;
    expect(fixture.reads('POST','/checkout/quotes')).toHaveLength(1);
    expect(fixture.reads('POST','/checkout/cart')).toHaveLength(1);
  } finally { gate.release(); }
  await expect(page.getByText(/Не удалось получить результат покупки/)).toBeVisible();
  expect(fixture.orders).toHaveLength(1);
  await page.reload();
  await page.getByRole('button',{name:'Проверить результат покупки'}).click();
  await expect(page).toHaveURL(frontend + '/account?tab=orders');
  await expect(page.getByRole('listitem').filter({hasText:'Ожидает отправки'})).toHaveCount(3);
  const commits = fixture.reads('POST','/checkout/cart');
  expect(commits).toHaveLength(2);
  expect(commits[1].key).toBe(commits[0].key);
  expect(commits[1].body).toEqual(commits[0].body);
  expect(Object.keys(commits[0].body).sort()).toEqual(['cartVersion','quoteId']);
  expect(fixture.held).toBe(10200);
  expect(fixture.orders).toHaveLength(1);
  expect(fixture.payments).toHaveLength(0);

  const order = fixture.orders[0];
  order.status = 'partially_fulfilled';
  ['delivered','failed','needs_review'].forEach((stage,i)=>{order.lines[i].fulfillmentStage = stage;});
  await page.reload();
  for (const [i,stage] of ['Доставлен','Не выполнен','На проверке'].entries()) {
    await expect(page.getByRole('listitem').filter({hasText:products[i].title})).toContainText(stage);
  }
});

test('a checkout price change shows the new amount until the buyer confirms', async ({context,page,fixture})=>{
  const product=products[0];
  fixture.trade=true;
  fixture.slugs=[product.slug];
  fixture.available=10000;
  await seedCustomer(context);
  await page.goto('/cart');
  const buy=page.getByRole('button',{name:'Купить предметы'});
  await page.route('**/api/checkout/cart',async route=>{
    const current=fixture.quotes.get(route.request().postDataJSON().quoteId);
    const quote={...current,id:fixture.id(),items:[{...product,price:{...product.price,amountMinor:3400}}],totalCoinMinor:3400,totalRubMinor:2000};
    fixture.quotes.set(quote.id,quote);
    await route.fulfill({status:409,json:{code:'CHECKOUT_PRICE_CHANGED',message:'CHECKOUT_PRICE_CHANGED',quote}});
  },{times:1});
  await buy.click();
  await expect(page.locator('.order-summary').getByRole('status')).toContainText('Цена изменилась');
  await expect(page.locator('.order-total strong')).toHaveText('34 Chips');
  await expect(page.locator('.cart-item .price-main')).toHaveText('34 Chips');
  expect(fixture.held).toBe(0);
  expect(fixture.orders).toHaveLength(0);
  await buy.click();
  await expect(page).toHaveURL(/tab=orders/);
  expect(fixture.orders).toHaveLength(1);
  expect(fixture.held).toBe(3400);
});

test('a sold-out checkout item is named in the cart before funds are reserved', async ({context,page,fixture})=>{
  const product=products[1];
  fixture.trade=true;
  fixture.slugs=[product.slug];
  fixture.available=10000;
  await seedCustomer(context);
  await page.goto('/cart');
  await page.route('**/api/checkout/cart',route=>route.fulfill({
    status:409,json:{code:'PRODUCT_UNAVAILABLE',message:'PRODUCT_UNAVAILABLE',productTitle:product.title},
  }));
  await page.getByRole('button',{name:'Купить предметы'}).click();
  await expect(page.locator('.order-summary').getByRole('status')).toContainText(`Предмет «${product.title}» больше недоступен`);
  expect(fixture.held).toBe(0);
  expect(fixture.orders).toHaveLength(0);
});

test('concurrent removal invalidates the first tab’s quote and leaves its wallet untouched', async ({context,page,fixture}) => {
  fixture.available = 10200;
  fixture.trade = true;
  fixture.slugs = products.slice(0,2).map(p=>p.slug);
  await seedCustomer(context);
  const second = await context.newPage();
  await second.goto('/cart');
  await expect(second.locator('.cart-item')).toHaveCount(2);
  await page.goto('/cart');
  const gate = fixture.holdNext('/checkout/cart');
  try {
    await page.getByRole('button',{name:'Купить предметы'}).click();
    await gate.entered;
    await second.getByRole('button',{name:'Удалить ' + products[1].title}).click();
    await expect(second.locator('.cart-item')).toHaveCount(1);
  } finally { gate.release(); }
  await expect(page.getByText(/Условия изменились/)).toBeVisible();
  await expect(page.locator('.cart-item')).toHaveCount(1);
  expect(fixture.orders).toHaveLength(0);
  expect(fixture.held).toBe(0);
  expect(fixture.available).toBe(10200);
});

test('late cart read cannot overwrite the newer add receipt', async ({context,page,fixture}) => {
  await seedCustomer(context);
  const gate = fixture.holdNext('/cart', true);
  const item = products[1];
  const added = page.getByRole('link',{name:'Перейти в корзину: ' + item.title});
  try {
    await page.goto('/catalog?game=rust');
    await gate.entered;
    await page.getByRole('button',{name:'В корзину: ' + item.title}).click();
    await expect(added).toBeVisible();
    expect(fixture.version).toBe(1);
    const staleRead = page.waitForResponse(response => response.url() === frontend + '/api/cart');
    gate.release();
    expect(await (await staleRead).json()).toMatchObject({version:0,items:[]});
    // Let the response handler render before inspecting the header and card.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(added).toBeVisible();
    await expect(page.getByRole('link',{name:'Корзина, товаров: 1',exact:true})).toBeVisible();
  } finally { gate.release(); }
});

test('disabled commerce cannot create an order or a payment', async ({context,page,fixture}) => {
  fixture.config.capabilities.checkoutEnabled = false;
  fixture.config.capabilities.walletTopUpEnabled = false;
  fixture.trade = true;
  fixture.available = 1700;
  fixture.slugs = [products[0].slug];
  await seedCustomer(context);
  await page.goto('/cart');
  await page.getByRole('button',{name:'Купить предметы'}).click();
  await expect(page.getByText(/Покупка временно недоступна/)).toBeVisible();
  expect(fixture.reads('POST','/checkout/quotes')).toHaveLength(0);
  await page.goto('/account?tab=balance');
  const form = page.locator('main form');
  await form.getByRole('button',{name:'Пополнить баланс'}).click();
  await expect(form.getByText(/Пополнение временно недоступно/)).toBeVisible();
  expect(fixture.reads('POST','/payments/top-up/quotes')).toHaveLength(0);
  expect(fixture.held).toBe(0);
  expect(fixture.orders).toHaveLength(0);
  expect(fixture.payments).toHaveLength(0);
});
