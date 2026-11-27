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
