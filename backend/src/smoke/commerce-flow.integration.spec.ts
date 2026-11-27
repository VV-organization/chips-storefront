import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {commerceFixture,type CommerceFixture,type FixtureIdentity,responseBody} from '../test-support/commerce-fixture';
import {WalletService} from '../modules/wallet/wallet.service';
import {FulfillmentOperationService} from '../modules/fulfillment/fulfillment-operation.service';
const databaseUrl=process.env.CHIPS_TEST_DATABASE_URL;
type Quote={id:string;totalCoinMinor:number};
describe.skipIf(!databaseUrl)('Chips end-to-end commerce with isolated providers',()=>{
 let f:CommerceFixture,owner:FixtureIdentity;
 beforeAll(async()=>{if(!databaseUrl)throw new Error('test database missing');f=await commerceFixture(databaseUrl);owner=await f.identity('smoke-steam');await f.catalog();});
 afterAll(async()=>{await f.close();});
 const version=async()=>responseBody<{version:number}>(await f.http().get('/cart').set('Cookie',owner.cookie).expect(200)).version;
 const quote=async()=>responseBody<Quote>(await f.http().post('/checkout/quotes').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).send({cartVersion:await version()}).expect(200));
 const purchase=async(q:Quote,key:string,cartVersion:number)=>responseBody<{id:string}>(await f.http().post('/checkout/cart').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).set('idempotency-key',key).send({quoteId:q.id,cartVersion}).expect(201));
 it('catalog → Steam session → trade URL → verified wallet credit → explicit quoted buy → delivery survives restart',async()=>{
  await f.http().get('/catalog/fixture-knife').expect(200);
  await f.http().put('/cart/items/fixture-knife').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).set('idempotency-key',f.key()).send({quantity:1,expectedCartVersion:0}).expect(200);
  await f.http().put('/me/steam-trade-url').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).send({tradeUrl:`https://steamcommunity.com/tradeoffer/new/?partner=${BigInt(owner.steamId)-76561197960265728n}&token=fixtureToken`}).expect(200);
  const topQuote=responseBody<{quoteId:string;fiatAmountMinor:number}>(await f.http().post('/payments/top-up/quotes').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).send({coinAmountMinor:100000}).expect(200));
  const payment=responseBody<{id:string}>(await f.http().post('/payments/top-up/sessions').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).set('idempotency-key',f.key()).send({quoteId:topQuote.quoteId,acceptedFiatMinor:topQuote.fiatAmountMinor}).expect(200));
  expect((await f.captured(payment.id,topQuote.fiatAmountMinor)).body).toMatchObject({status:'processed'});expect((await f.pool.query('SELECT * FROM orders')).rowCount).toBe(0);
  const q=await quote(),v=await version(),key=f.key();await f.restart();const order=await purchase(q,key,v);await f.restart();expect(await purchase(q,key,v)).toEqual(order);
  expect(await f.app.get(WalletService).getBalance(owner.userId)).toMatchObject({postedCoinMinor:100000,heldCoinMinor:q.totalCoinMinor});
  expect((await f.app.get(FulfillmentOperationService).submitNext()).status).toBe('submitted');await f.restart();await f.pool.query('UPDATE fulfillment_commands SET available_at=now()');expect((await f.app.get(FulfillmentOperationService).reconcileNext()).status).toBe('completed');
  expect(await f.app.get(WalletService).getBalance(owner.userId)).toEqual({postedCoinMinor:100000-q.totalCoinMinor,heldCoinMinor:0,availableCoinMinor:100000-q.totalCoinMinor});
  const history=await f.http().get('/orders/me').set('Cookie',owner.cookie).expect(200);expect(history.body).toMatchObject({orders:[{id:order.id,status:'fulfilled',lines:[{fulfillmentStage:'delivered'}]}]});expect(JSON.stringify(history.body)).not.toMatch(/ciphertext|fixtureToken/);
 });
 it('atomic guest cart merge → partial delivery captures only one line',async()=>{
  const products=responseBody<{items:{slug:string;priceRevision:string}[]}>(await f.http().post('/catalog/lookup').send({slugs:['fixture-knife','fixture-gloves']}).expect(200)).items;
  await f.http().post('/cart/items/merge').set('Cookie',owner.cookie).set('x-csrf-token',owner.csrf).set('idempotency-key',f.key()).send({items:products.map(p=>({productSlug:p.slug,priceRevision:p.priceRevision})),expectedCartVersion:await version()}).expect(200);
  const before=await f.app.get(WalletService).getBalance(owner.userId),q=await quote(),order=await purchase(q,f.key(),await version()),engine=f.app.get(FulfillmentOperationService);
  await Promise.all([engine.submitNext(),engine.submitNext()]);
  f.provider.getSkinOrder.mockImplementation(({customId})=>{const known=f.known.get(customId);if(!known)throw new Error('missing order');return Promise.resolve({...known,status:known.marketHashName==='fixture-gloves'?'failed' as const:'finished' as const});});
  await f.pool.query('UPDATE fulfillment_commands SET available_at=now()');await Promise.all([engine.reconcileNext(),engine.reconcileNext()]);
  expect((await f.app.get(WalletService).getBalance(owner.userId))).toEqual({postedCoinMinor:before.postedCoinMinor-q.totalCoinMinor/2,availableCoinMinor:before.availableCoinMinor-q.totalCoinMinor/2,heldCoinMinor:0});
  const history=responseBody<{orders:{id:string;status:string;lines:{fulfillmentStage:string}[]}[]}>(await f.http().get('/orders/me').set('Cookie',owner.cookie).expect(200));expect(history.orders.find(item=>item.id===order.id)).toMatchObject({status:'partially_fulfilled'});expect(history.orders.find(item=>item.id===order.id)?.lines.map(item=>item.fulfillmentStage).sort()).toEqual(['delivered','failed']);
  const trades=responseBody<{events:{status:string}[]}>(await f.http().get('/fulfillment/me/trades').set('Cookie',owner.cookie).expect(200));expect(trades.events.some(event=>event.status==='failed')).toBe(true);
 });
});
