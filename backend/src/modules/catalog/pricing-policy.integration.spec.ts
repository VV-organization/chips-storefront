import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../common/database/database.service';
import { loadAppConfig } from '../../config/app-config';
import { StorefrontService } from '../storefront/storefront.service';
import { configureSkinPricing, hasConfirmedPricing } from './pricing-policy';

const url=process.env.CHIPS_TEST_DATABASE_URL;
describe.skipIf(!url)('production skin pricing activation', () => {
  let database: DatabaseService;
  let storefront: StorefrontService;
  beforeAll(() => {
    if (!url) throw new Error('Fixture database missing');
    database = new DatabaseService({enabled:true,databaseUrl:url});
    const config=loadAppConfig({ NODE_ENV:'production',DATABASE_URL:url,
      COOKIE_HMAC_SECRET:'a'.repeat(32), DATA_ENCRYPTION_SECRET:'b'.repeat(32),
      CHIPS_CHECKOUT_ENABLED:'true',CHIPS_FULFILLMENT_ENABLED:'true',SIH_API_KEY_FILE:__filename,
    });
    storefront = new StorefrontService(config, database);
  });
  afterAll(async () => {await database.onModuleDestroy();});
  it('requires explicit terms, replays identical updates, and preserves superseded versions', async () => {
    expect(await hasConfirmedPricing(database)).toBe(false);
    expect((await storefront.getConfig()).capabilities.checkoutEnabled).toBe(false);
    await expect(configureSkinPricing(database,0,100)).rejects.toThrow();
    const [a,b]=await Promise.all([configureSkinPricing(database,8754,1250), configureSkinPricing(database,8754,1250)]);
    expect(a).toBe(b);
    expect((await storefront.getConfig()).capabilities.checkoutEnabled).toBe(true);
    const updated=await configureSkinPricing(database,9000,0);
    expect(updated).not.toBe(a);
    expect((await database.query<{id:string}>("SELECT id FROM pricing_settings WHERE scope='sih-skins' AND superseded_at IS NULL")).rows).toEqual([{id:updated}]);
    expect((await database.query<{rate:number}>('SELECT supplier_to_fiat_rate_minor::int AS rate FROM pricing_settings WHERE id=$1 AND superseded_at IS NOT NULL',[a])).rows[0]?.rate).toBe(8754);
  });
});
