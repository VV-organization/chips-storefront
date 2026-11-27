import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { cartDto, config, createdAt, csrf, email, expiresAt, otp, products, rubMinor, steamId, tradeUrl, userId } from './data.mjs';

export function localOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.href !== url.origin + '/') {
    throw new Error('Use a bare http://127.0.0.1:PORT loopback origin');
  }
  return url.origin;
}
export const frontend = localOrigin(process.env.CHIPS_QA_FRONTEND || 'http://127.0.0.1:5391');
export const upstream = localOrigin(process.env.CHIPS_QA_UPSTREAM || 'http://127.0.0.1:5392');
export const hosted = 'https://hosted.chips-qa.invalid';
const sessionCookie = 'chips_qa_customer=local; HttpOnly; Path=/; SameSite=Lax';
const buyer = { id: userId, steam: { connected: true, steamId64: steamId } };

function requireValue(ok, code, status = 400) {
  if (!ok) throw Object.assign(new Error(code), {status});
}
function json(value, status = 200, headers = {}) { return {status, headers, value}; }
function redirect(location, cookie) { return {status: 302, headers: {location, ...(cookie && {'set-cookie':cookie})}}; }
function fixturePage(title, path, label) {
  return {status: 200, headers: {'content-type':'text/html; charset=utf-8'}, html:
    '<!doctype html><meta charset="utf-8"><title>Local fixture</title><h1>' + title + '</h1><a href="' +
    path.replaceAll('&','&amp;').replaceAll('"','&quot;') + '">' + label + '</a>'};
}

export class CommerceFixture {
  calls = [];
  unknown = [];
  config = structuredClone(config);
  sequence = 0;
  responseSequence = 0;
  slugs = [];
  version = 0;
  available = 0;
  held = 0;
  trade = false;
  linkedEmail = null;
  steamConnected = true;
  favorites = [];
  orders = [];
  payments = [];
  transactions = [];
  quotes = new Map();
  receipts = new Map();
  attempts = new Map();
  // Inject a failure before a mutation, or after committing to simulate a lost response.
  faults = new Map();
  gates = new Map();
  holdNext(path, afterResponse = false) {
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    this.gates.set(path, {entered, release, afterResponse});
    return { entered:entered.promise, release:release.resolve };
  }
  failOnce(path, status, after = false) { this.faults.set(path, {status, after}); }
  id() { return '30000000-0000-4000-8000-' + String(++this.sequence).padStart(12,'0'); }
  reads(method, path) { return this.calls.filter(c => c.method === method && c.path === path); }
  get cart() { return cartDto(this.slugs, this.version); }

  settleWallet(id) {
    const p = this.payments.find(row => row.id === id && row.purpose === 'wallet_topup');
    requireValue(p, 'UNKNOWN_PAYMENT', 404);
    if (p.paymentStatus === 'paid') return;
    Object.assign(p, { paymentStatus:'paid', canPay:false, checkoutUrl:null });
    this.available += p.coinAmountMinor;
    this.transactions.push({ id:this.id(), createdAt, amountCoinMinor:p.coinAmountMinor, balanceAfterCoinMinor:this.available,
      reason:'top_up', direction:'credit', status:'completed' });
  }

  commit(call, makeReceipt) {
    requireValue(typeof call.key === 'string' && call.key.length >= 8, 'IDEMPOTENCY_KEY_REQUIRED');
    const key = call.path + ':' + call.key;
    const fingerprint = JSON.stringify(call.body);
    const existing = this.receipts.get(key);
    if (existing) {
      requireValue(existing.fingerprint === fingerprint, 'IDEMPOTENCY_CONFLICT', 409);
      return existing.receipt;
    }
    const receipt = makeReceipt();
    this.receipts.set(key, {receipt:structuredClone(receipt), fingerprint});
    return receipt;
  }

  dispatch(call, req) {
    const {method, path, body, params} = call;
    const route = method + ' ' + path;
    const cookies = (req.headers.cookie || '').split(/;\s*/);
    const signed = cookies.includes('chips_qa_customer=local');
    const guest = path.startsWith('/payments/guest/');
    if (route === 'GET /__fixture/ready') return json({fixture:'chips-commerce-v1'});
    if (route === 'GET /auth/steam/start') {
      const returnTo = new URL(params.get('returnTo') || '/account', frontend);
      requireValue(returnTo.origin === frontend, 'LOCAL_RETURN_REQUIRED');
      const state = this.id();
      this.attempts.set(state, returnTo.href);
      return redirect(upstream + '/issuer?state=' + state, 'chips_qa_attempt=' + state + '; HttpOnly; Path=/; SameSite=Lax');
    }
    if (route === 'GET /issuer') {
      const state = params.get('state');
      requireValue(this.attempts.has(state),'INVALID_ATTEMPT');
      return fixturePage('Fixture Steam OpenID', frontend + '/api/auth/steam/callback?state=' + state, 'Return as fixture Steam customer');
    }
    if (route === 'GET /auth/steam/callback') {
      const state = params.get('state');
      requireValue(this.attempts.has(state) && cookies.includes('chips_qa_attempt=' + state), 'INVALID_ATTEMPT');
      const destination = this.attempts.get(state);
      this.attempts.delete(state);
      this.steamConnected = true;
      return redirect(destination, sessionCookie);
    }
    if (route === 'GET /hosted') {
      const id = params.get('session');
      requireValue(this.payments.some(p => p.id === id), 'UNKNOWN_PAYMENT', 404);
      return fixturePage('Fixture hosted checkout', frontend + '/payments/return?session=' + id + '&payment=success', 'Return to Chips');
    }
    if (route === 'GET /storefront/config') return json(this.config);
    if (route === 'POST /catalog/by-hash') return json({items: products.filter(p => p.game === body.game && body.marketHashNames.includes(p.marketHashName))});
    if (route === 'POST /catalog/lookup') return json({items: products.filter(p => body.slugs.includes(p.slug))});
    if (route === 'GET /catalog/comparison-weapons') return json({weapons: ['AK-47']});
    if (route === 'GET /catalog' || route === 'GET /catalog/preview') {
      const rows = products.filter(p => !params.get('game') || p.game === params.get('game'));
      const offset = Number(params.get('offset') || 0), limit = Number(params.get('limit') || 24);
      const items = rows.slice(offset, offset + limit);
      return json({items, categoryCounts:{all:rows.length, byCategory:Object.fromEntries(rows.map(p=>[p.categoryId,1]))},
        pagination:{limit, offset, total:rows.length, hasMore:offset+items.length<rows.length},
        facets:{kinds:[],games:[],productTypes:[],conditions:[],fulfillmentModes:[],availability:[]},
        pricing:{coinRate:{...config.rate,fiatCurrency:'RUB',display:'1 ₽ = 1,7 Chips'}}});
    }
    if (method === 'GET' && path.startsWith('/catalog/')) {
      const product = products.find(p => path === '/catalog/' + p.slug);
      requireValue(product, 'PRODUCT_NOT_FOUND', 404);
      return json(product);
    }

    if (route === 'POST /payments/guest/context' || route === 'GET /payments/guest/context') {
      if (method === 'GET') requireValue(cookies.includes('chips_qa_guest=local'), 'NO_GUEST_CONTEXT', 401);
      return json({id:'fixture-guest', csrfToken:csrf}, method === 'POST' ? 201 : 200, {'set-cookie':'chips_qa_guest=local; Path=/; HttpOnly; SameSite=Lax'});
    }
    if (guest) requireValue(cookies.includes('chips_qa_guest=local'), 'NO_GUEST_CONTEXT', 401);
    else if (!path.startsWith('/auth/email/')) requireValue(signed, 'UNAUTHORIZED', 401);
    if (method !== 'GET' && (guest || signed)) requireValue(req.headers['x-csrf-token'] === csrf, 'CSRF_REQUIRED', 403);

    if (route === 'GET /session/me') return json({...buyer,steam:this.steamConnected?buyer.steam:{connected:false}, ...(this.linkedEmail && {email:{address:this.linkedEmail, verified:true}})});
    if (route === 'GET /session/csrf') return json({token:csrf});
    if (route === 'POST /session/logout') return json(null, 204, {'set-cookie':'chips_qa_customer=; Max-Age=0; Path=/; HttpOnly'});
    if (route === 'POST /auth/email/challenges') {
      requireValue(body.email === email && body.purpose === (signed?'link_email':'sign_in'), 'INVALID_CHALLENGE');
      this.challenge = this.id();
      return json({id:this.challenge, resendAvailableAt:expiresAt}, 202);
    }
    if (route === 'POST /auth/email/challenges/' + this.challenge + '/verify') {
      requireValue(this.challenge && body.code === otp, 'INVALID_CODE');
      this.linkedEmail = email;
      this.challenge = null;
      this.steamConnected = signed;
      return json({email,userId}, 200, {'set-cookie':sessionCookie});
    }
    if (route === 'GET /me/steam-trade-url/status') return json({configured:this.trade});
    if (route === 'PUT /me/steam-trade-url') {
      requireValue(body.tradeUrl === tradeUrl, 'TRADE_URL_OWNER_MISMATCH');
      this.trade = true;
      return json({configured:true});
    }
    if (route === 'GET /wallet/me') return json({availableCoinMinor:this.available, heldCoinMinor:this.held, postedCoinMinor:this.available + this.held});
    if (route === 'GET /wallet/me/transactions') return json({transactions:this.transactions});
    if (route === 'GET /orders/me') return json({orders:this.orders});
    if (route === 'GET /fulfillment/me/trades') return json({events:[]});
    if (route === 'GET /inventory/me') return json({items:[]});
    if (route === 'GET /payments/me/history') return json({payments:this.payments.map(p => ({id:p.id, kind:p.purpose==='wallet_topup'?'coins_top_up':'steam_refill',
      status:p.paymentStatus,amountMinor:p.fiatAmountMinor,currency:'RUB',orderId:p.orderId,fulfillmentStatus:null,createdAt,expiresAt:p.expiresAt,failureReason:p.failureReason,canPay:p.canPay}))});
    if (path.startsWith('/favorites')) {
      if (route === 'POST /favorites/merge' || route === 'PUT /favorites/item') {
        requireValue(body.ownerId === userId, 'FAVORITES_OWNER_CHANGED', 409);
        if (method === 'POST') this.favorites = [...new Set([...this.favorites,...body.ids])];
        else if (body.saved) this.favorites = [...new Set([...this.favorites,body.id])];
        else this.favorites = this.favorites.filter(id => id !== body.id);
      } else requireValue(route === 'GET /favorites', 'INVALID_FAVORITES_ROUTE', 404);
      return json({ownerId:userId, ids:this.favorites});
    }
    if (route === 'GET /cart') return json(this.cart);
    if (route === 'POST /cart/items/merge' || (method === 'DELETE' && path.startsWith('/cart/items/'))) {
      return json(this.commit(call, () => {
        requireValue(body.expectedCartVersion === this.version, 'CART_VERSION_CHANGED', 409);
        const changedFrom = this.slugs.join(',');
        if (method === 'DELETE') this.slugs = this.slugs.filter(s => path !== '/cart/items/' + s);
        else {
          requireValue(body.items.length && body.items.every(row => products.some(p => p.slug === row.productSlug && p.priceRevision === row.priceRevision)), 'CART_PRICE_CHANGED', 409);
          this.slugs = [...new Set([...this.slugs, ...body.items.map(i=>i.productSlug)])];
        }
        if (changedFrom !== this.slugs.join(',')) this.version++;
        return this.cart;
      }));
    }
    if (route === 'POST /checkout/quotes') {
      requireValue(this.trade && this.cart.canCheckout && body.cartVersion === this.version, 'CART_VERSION_CHANGED', 409);
      const quote = {id:this.id(),expiresAt,cartVersion:this.version,totalCoinMinor:this.cart.totalCoinMinor,totalRubMinor:rubMinor(this.cart.totalCoinMinor),
        items:this.cart.items.map(row=>row.product),recipient:{steamId64:steamId,partner:'42'}};
      this.quotes.set(quote.id, quote);
      return json(quote);
    }
    if (route === 'POST /checkout/cart') return json(this.commit(call, () => {
      const quote = this.quotes.get(body.quoteId);
      requireValue(quote && quote.cartVersion === body.cartVersion && body.cartVersion === this.version,'CART_VERSION_CHANGED',409);
      requireValue(this.available >= quote.totalCoinMinor, 'CHECKOUT_INSUFFICIENT_BALANCE', 402);
      const order = {id:this.id(), userId, createdAt, status:'held', totalCoinMinor:quote.totalCoinMinor, recipientSnapshots:[quote.recipient],
        lines:this.cart.items.map(i=>({id:this.id(),title:i.title,productSlug:i.productSlug,kind:'skins',quantity:1,unitPriceCoinMinor:i.unitPriceCoinMinor,
          recipientSnapshot:quote.recipient,fulfillmentStage:'pending'}))};
      this.held += quote.totalCoinMinor;
      this.available -= quote.totalCoinMinor;
      this.orders.push(order);
      this.slugs = [];
      this.version++;
      return order;
    }),201);

    const paymentPath = path.replace('/payments/guest/', '/payments/');
    if (method === 'POST' && ['/payments/top-up/quotes','/payments/steam-refill/quotes'].includes(paymentPath)) {
      const wallet = paymentPath.includes('top-up');
      if (wallet) requireValue(!guest && Number.isSafeInteger(body.coinAmountMinor) && body.coinAmountMinor >= 1700,'INVALID_TOP_UP_AMOUNT');
      else requireValue(Number.isInteger(body.amountRub) && body.amountRub >= 50 && body.amountRub <= 9433 && /^[A-Za-z0-9_-]{3,64}$/.test(body.steamLogin)
        && (body.email || this.linkedEmail) === email, 'INVALID_STEAM_REFILL');
      const quote = {quoteId:this.id(),purpose:wallet?'wallet_topup':'steam_refill',currency:'RUB',expiresAt,
        termsVersion:wallet?'chips-wallet-17-10-v1':'steam-rub-500-v1',fiatAmountMinor:wallet?rubMinor(body.coinAmountMinor):body.amountRub*105,
        ...(wallet?{coinAmountMinor:body.coinAmountMinor}:{amountRub:body.amountRub,feeRubMinor:body.amountRub*5,steamLogin:body.steamLogin,contactEmail:email})};
      this.quotes.set(quote.quoteId, quote);
      return json(quote);
    }
    if (method === 'POST' && ['/payments/top-up/sessions','/payments/steam-refill/sessions'].includes(paymentPath)) return json(this.commit(call, () => {
      const q = this.quotes.get(body.quoteId);
      requireValue(q?.purpose === (paymentPath.includes('top-up')?'wallet_topup':'steam_refill') && q.fiatAmountMinor === body.acceptedFiatMinor, 'PAYMENT_TERMS_CHANGED', 409);
      const id = this.id(), checkoutUrl = hosted + '/hosted?session=' + id;
      this.payments.push({id, purpose:q.purpose, guest, paymentStatus:'checkout_pending',fulfillmentStatus:q.purpose==='wallet_topup'?'not_applicable':'not_started',
        fiatAmountMinor:q.fiatAmountMinor,currency:'RUB',checkoutUrl,orderId:null,coinAmountMinor:q.coinAmountMinor??null,steamLogin:q.steamLogin??null,
        amountRubMinor:q.amountRub?q.amountRub*100:null,refundStatus:null,expiresAt,failureReason:null,canPay:true});
      return {id,userId,status:'checkout_pending',provider:'arco_pay',fiatCurrency:'RUB',fiatAmountMinor:q.fiatAmountMinor,checkoutUrl,
        ...(q.purpose==='wallet_topup'?{coinAmountMinor:q.coinAmountMinor,rate:config.rate}:{amountRubMinor:q.amountRub*100,feeRubMinor:q.feeRubMinor,steamLogin:q.steamLogin})};
    }));
    const statusMatch = path.match(/^\/payments\/(guest\/steam-refill\/)?sessions\/([a-f0-9-]+)(\/check)?$/);
    if (statusMatch && method === (statusMatch[3]?'POST':'GET')) {
      const payment = this.payments.find(p => p.id === statusMatch[2] && p.guest === guest);
      requireValue(payment, 'PAYMENT_NOT_FOUND', 404);
      return json(payment);
    }
    this.unknown.push(route);
    return json({code:'UNHANDLED_FIXTURE_ROUTE',path},501);
  }

  async start() {
    const server = createServer(async (req, res) => {
      let reply, call;
      try {
        const url = new URL(req.url,upstream);
        let input = '';
        for await (const chunk of req) input += chunk;
        call = {method:req.method, path:url.pathname, params:url.searchParams,
          body:input ? JSON.parse(input) : null, key:req.headers['idempotency-key']};
        this.calls.push(call);
        const gate = this.gates.get(call.path);
        if (gate) {
          this.gates.delete(call.path);
          if (!gate.afterResponse) {
            gate.entered.resolve();
            await gate.release.promise;
          }
        }
        const fault = this.faults.get(call.path);
        if (fault) this.faults.delete(call.path);
        if (!fault || fault.after) reply = this.dispatch(call, req);
        if (gate?.afterResponse) {
          reply = structuredClone(reply);
          gate.entered.resolve();
          await gate.release.promise;
        }
        if (fault) reply = json({code:'FIXTURE_UNAVAILABLE'}, fault.status);
      } catch (error) {
        reply = json({code:error.message}, error.status || 500);
      }
      if (call) { call.status = reply.status; call.responseOrder = ++this.responseSequence; }
      res.writeHead(reply.status, {'cache-control':'no-store','content-type':'application/json',...reply.headers});
      res.end(reply.html ?? (reply.status === 204 ? '' : JSON.stringify(reply.value)));
    });
    await new Promise((resolve,reject) => server.once('error',reject).listen(Number(new URL(upstream).port),'127.0.0.1',resolve));
    return async () => {
      const closed = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      await closed;
    };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixture = new CommerceFixture();
  await fixture.start();
  console.log('Chips commerce fixture listening on ' + upstream + ' for ' + frontend);
}
