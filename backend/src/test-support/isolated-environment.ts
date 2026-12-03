// Tests may start from a developer shell that already exports a live .env.
// Suites supply their own provider transports, local SMTP fixtures and Redis URLs.
const liveCatalog = process.env.CHIPS_LIVE_CATALOG_ACCEPTANCE === 'explicit';
for (const name of Object.keys(process.env)) {
  if (liveCatalog && ['SIH_API_KEY_FILE','SIH_MARKET_BASE_URL','SIH_ACCEPT_GAMES'].includes(name)) continue;
  if (/^(VV_ADMIN_|ARCO_PAY_|SIH_|STEAM_(WEB_API|OPENID)_|PURELYMAIL_|SLACK_ORDERS_|CHIPS_(?:CHECKOUT|PAYMENTS|FULFILLMENT)_)/.test(name) ||
    ['DATABASE_URL','DATABASE_URL_FILE','REDIS_URL','GUEST_STEAM_REFILL_ENABLED','COOKIE_HMAC_SECRET',
      'DATA_ENCRYPTION_SECRET','EMAIL_OTP_PEPPER','PUBLIC_BASE_URL','PUBLIC_FRONTEND_ORIGIN','CORS_ORIGINS'].includes(name)) {
    Reflect.deleteProperty(process.env, name);
  }
}
process.env.NODE_ENV = 'test';
