import {test as base, expect} from 'playwright/test';
import {CommerceFixture, frontend, hosted, upstream} from './server.mjs';

export {expect};
export const test = base.extend({
  fixture: [async ({context, request}, use, info) => {
    const fixture = new CommerceFixture();
    const stop = await fixture.start();
    const pageErrors = [];
    const destinations = [];
    const providerPosts = [];
    context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)));
    try {
      const probe = await request.get(frontend + '/api/__fixture/ready', {maxRedirects:0});
      expect(await probe.text(), 'Start a dedicated local Chips frontend pointing at ' + upstream).toContain('chips-commerce-v1');
      expect(fixture.reads('GET','/__fixture/ready')).toHaveLength(1);
      await context.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === frontend || url.origin === upstream) return route.continue();
        if (url.origin === hosted && url.pathname === '/hosted') {
          const id = url.searchParams.get('session');
          const expected = frontend + '/payments/return?session=' + id;
          const fields = new URLSearchParams(req.postData());
          const form = {method:req.method(), successUrl:fields.get('successUrl'), failUrl:fields.get('failUrl')};
          providerPosts.push(form);
          if (form.method !== 'POST' || form.successUrl !== expected + '&payment=success' || form.failUrl !== expected + '&payment=failed') return route.fulfill({status:400,body:'Invalid hosted return contract'});
          const response = await request.get(upstream + url.pathname + url.search);
          return route.fulfill({response});
        }
        if (req.resourceType() !== 'image') destinations.push(req.method() + ' ' + url.origin + url.pathname);
        return route.abort('blockedbyclient');
      });
      await context.routeWebSocket('**/*', ws => {
        // Production builds need no sockets. Permit only Next development HMR on the test frontend.
        if (ws.url().startsWith(frontend.replace('http:', 'ws:') + '/_next/')) ws.connectToServer();
        else ws.close();
      });
      await use(fixture);
      expect(fixture.unknown).toEqual([]);
      expect(destinations).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await info.attach('fixture-evidence', {contentType:'application/json',body:Buffer.from(JSON.stringify({
        frontend,upstream, calls:fixture.calls.map(({params,...c})=>({...c,query:Object.fromEntries(params)})),
        heldCoinMinor:fixture.held,availableCoinMinor:fixture.available,orders:fixture.orders,payments:fixture.payments,
        transactions:fixture.transactions,providerPosts,unknown:fixture.unknown,destinations,pageErrors
      },null,2))});
      await stop();
    }
  },{auto:true}],
});

export async function seedCustomer(context) {
  await context.addCookies([{url:frontend, name:'chips_qa_customer', value:'local', httpOnly:true, sameSite:'Lax'}]);
}
