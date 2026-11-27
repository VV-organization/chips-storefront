import {test,expect,seedCustomer} from './browser.mjs';
import {products} from './data.mjs';

test('guest cart hydrates across hard navigations and retries a failed atomic transfer',async({context,page,fixture})=>{
  const [product]=products;
  await page.goto('/catalog?game=cs2');
  await page.getByRole('button',{name:'В корзину: '+product.title,exact:true}).click();
  await expect(page.getByRole('link',{name:'Перейти в корзину: '+product.title,exact:true})).toBeVisible();
  await page.goto('/cart');
  await expect(page.locator('.cart-item')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.cart-item')).toHaveCount(1);
  fixture.failOnce('/cart/items/merge',503);
  await seedCustomer(context);
  await page.reload();
  const error=page.getByRole('dialog',{name:'Корзина'});
  await expect(error.getByRole('alert')).toBeVisible();
  await error.getByRole('button',{name:'Закрыть',exact:true}).last().click();
  expect(fixture.slugs).toEqual([]);
  await page.getByRole('button',{name:'Повторить перенос'}).click();
  await expect.poll(()=>fixture.slugs).toEqual([product.slug]);
  await expect(page.locator('.cart-item')).toHaveCount(1);
  expect(fixture.reads('POST','/cart/items/merge')).toHaveLength(2);
});

test('a signed-in cart receives additions and removals made in a second tab',async({context,page,fixture})=>{
  await seedCustomer(context);
  await page.goto('/cart');
  await expect(page.locator('.cart-item')).toHaveCount(0);
  await expect.poll(()=>fixture.reads('GET','/cart').length).toBeGreaterThan(0);
  const second=await context.newPage();
  const [product]=products;
  await second.goto('/catalog?game=cs2');
  await second.getByRole('button',{name:'В корзину: '+product.title,exact:true}).click();
  await expect(page.locator('.cart-item')).toHaveCount(1);
  await second.goto('/cart');
  await second.getByRole('button',{name:'Удалить '+product.title,exact:true}).click();
  await expect(page.locator('.cart-item')).toHaveCount(0);
  await expect.poll(()=>fixture.slugs).toEqual([]);
});

test('a historical phase-specific skin cannot migrate to a generic item with the same hash name',async({page,fixture})=>{
  const id='swap-8d1c7a992820';
  await page.addInitScript(id=>{
    localStorage.setItem('chips:cart',JSON.stringify([id]));
  },id);
  await page.goto('/cart');
  const missing=page.locator('.cart-item').filter({hasText:'Glock-18 | Gamma Doppler Phase 1'});
  await expect(missing).toContainText('Недоступен');
  const lookups=fixture.reads('POST','/catalog/by-hash').filter(call=>call.body.marketHashNames.length===1);
  expect(lookups).toHaveLength(0);
  await missing.getByRole('button',{name:/Удалить/}).click();
  await expect(page.locator('.cart-item')).toHaveCount(0);
});

test('session renewal preserves the original key after an ambiguous purchase',async({context,page,fixture})=>{
  await seedCustomer(context);
  fixture.available=1700;
  fixture.slugs=[products[0].slug];
  fixture.trade=true;
  await page.goto('/cart');
  fixture.failOnce('/checkout/cart',503,true);
  await page.getByRole('button',{name:'Купить предметы'}).click();
  await expect(page.getByText(/Не удалось получить результат покупки/)).toBeVisible();
  expect(fixture.orders).toHaveLength(1);
  fixture.failOnce('/checkout/cart',403);
  const retry=page.getByRole('button',{name:'Проверить результат покупки'});
  await retry.click();
  await expect.poll(()=>fixture.reads('POST','/checkout/cart').length).toBe(2);
  await expect(retry).toBeEnabled();
  await page.reload();
  await retry.click();
  await expect(page.getByRole('heading',{name:'Мои покупки'})).toBeVisible();
  const attempts=fixture.reads('POST','/checkout/cart');
  expect(attempts).toHaveLength(3);
  expect(new Set(attempts.map(attempt=>attempt.key)).size).toBe(1);
  expect(fixture.orders).toHaveLength(1);
});

test('an interrupted session read recovers the cart without a page reload',async({context,page,fixture})=>{
  await seedCustomer(context);
  fixture.slugs=[products[0].slug];
  fixture.failOnce('/session/csrf',503);
  await page.goto('/cart');
  await expect(page.locator('.cart-item')).toHaveCount(1);
  expect(fixture.reads('GET','/session/csrf').length).toBeGreaterThanOrEqual(2);
  expect(fixture.reads('POST','/cart/items/merge')).toHaveLength(0);
});

for(const signedIn of [false,true]){
  test('a catalog click waits for a slow '+(signedIn?'customer':'guest')+' identity and adds exactly once',async({context,page,fixture})=>{
    if(signedIn)await seedCustomer(context);
    const gate=Promise.withResolvers();
    await context.route('**/api/session/csrf',async route=>{await gate.promise;await route.continue();});
    const [product]=products;
    try{
      await page.goto('/catalog?game=cs2',{waitUntil:'domcontentloaded'});
      const add=page.getByRole('button',{name:'В корзину: '+product.title,exact:true});
      await add.click();
      await expect(page.getByRole('status').getByText('Проверяем сессию…',{exact:true})).toBeVisible();
      await add.click();
      await expect(page.getByRole('dialog',{name:'Корзина'})).toHaveCount(0);
      expect(await page.evaluate(()=>localStorage.getItem('chips:guest-basket:v1'))).toBeNull();
      expect(fixture.reads('POST','/cart/items/merge')).toHaveLength(0);
    }finally{gate.resolve();}
    await expect(page.getByRole('link',{name:'Перейти в корзину: '+product.title,exact:true})).toBeVisible();
    await expect(page.getByText('Добавлено в корзину',{exact:true})).toBeVisible();
    expect(fixture.slugs).toEqual(signedIn?[product.slug]:[]);
    expect(fixture.reads('POST','/cart/items/merge')).toHaveLength(signedIn?1:0);
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('chips:guest-basket:v1')??'[]'));
    expect(saved.map(p=>p.slug)).toEqual(signedIn?[]:[product.slug]);
  });
}

test('a failed identity read can retry the pending add without writing to a guest cart',async({context,page,fixture})=>{
  await seedCustomer(context);
  let offline=true;
  await context.route('**/api/session/csrf',route=>offline?route.fulfill({status:503,body:'{}'}):route.continue());
  const [product]=products;
  await page.goto('/catalog?game=cs2');
  await page.getByRole('button',{name:'В корзину: '+product.title,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Корзина'});
  await expect(dialog.getByRole('alert')).toContainText('Не удалось проверить сессию');
  expect(fixture.reads('POST','/cart/items/merge')).toHaveLength(0);
  expect(await page.evaluate(()=>localStorage.getItem('chips:guest-basket:v1'))).toBeNull();
  offline=false;
  await dialog.getByRole('button',{name:'Повторить'}).click();
  await expect(page.getByRole('link',{name:'Перейти в корзину: '+product.title,exact:true})).toBeVisible();
  expect(fixture.slugs).toEqual([product.slug]);
  expect(fixture.reads('POST','/cart/items/merge')).toHaveLength(1);
});
