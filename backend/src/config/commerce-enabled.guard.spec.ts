import {describe,expect,it} from 'vitest';
import type {ExecutionContext} from '@nestjs/common';
import {CommerceEnabledGuard} from './commerce-enabled.guard';
import {loadAppConfig} from './app-config';
const context=(method:string,path:string)=>({switchToHttp:()=>({getRequest:()=>({method,path})})}) as ExecutionContext;
it('does not accept direct Steam payments while new fulfillment is disabled',()=>{
 const guard=new CommerceEnabledGuard(loadAppConfig({CHIPS_PAYMENTS_ENABLED:'true',CHIPS_CHECKOUT_ENABLED:'true',CHIPS_FULFILLMENT_ENABLED:'false'}));
 expect(()=>guard.canActivate(context('POST','/payments/steam-refill/sessions'))).toThrow();
 expect(()=>guard.canActivate(context('POST','/checkout/cart'))).toThrow();
 expect(()=>guard.canActivate(context('POST','/payments/top-up/sessions'))).toThrow();
 expect(guard.canActivate(context('POST','/payments/webhooks/arco-pay'))).toBe(true);
 expect(guard.canActivate(context('GET','/payments/sessions/id'))).toBe(true);
});

describe('new operations gate', () => {
  it('blocks new checkout and payment sessions until explicitly enabled', () => {
    const gate = new CommerceEnabledGuard(loadAppConfig({}));
    for (const path of ['/checkout/cart','/checkout','/payments/top-up/sessions','/payments/steam-refill/sessions']) {
      expect(() => gate.canActivate(context('POST',path))).toThrow();
    }
  });
  it('keeps callbacks and status reads operational when new submissions are disabled', () => {
    const gate = new CommerceEnabledGuard(loadAppConfig({}));
    expect(gate.canActivate(context('POST','/payments/webhooks/arco-pay'))).toBe(true);
    expect(gate.canActivate(context('GET','/payments/sessions/example'))).toBe(true);
  });
});

it('blocks quotes and sessions even when all switches are on without credentials', () => {
  const config = loadAppConfig({
    DATABASE_URL: 'postgres://localhost/chips',
    CHIPS_PAYMENTS_ENABLED: 'true', CHIPS_CHECKOUT_ENABLED: 'true',
    CHIPS_FULFILLMENT_ENABLED: 'true', GUEST_STEAM_REFILL_ENABLED: 'true',
    SIH_API_KEY_FILE: '/does-not-exist/sih', SIH_STEAM_REFILL_API_KEY_FILE: '/does-not-exist/refill',
  });
  const guard = new CommerceEnabledGuard(config);
  for (const path of ['/checkout/quotes', '/checkout/cart', '/payments/top-up/quotes',
    '/payments/top-up/sessions', '/payments/guest/steam-refill/sessions']) {
    expect(() => guard.canActivate(context('POST',path))).toThrow();
  }
});
