import { createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isArcoPayConfigured, type AppConfig } from './app-config';

function secret(path?: string): string | undefined {
  try { return path ? readFileSync(path, 'utf8').trim() || undefined : undefined; }
  catch { return undefined; }
}

function paymentConfigured(config: AppConfig): boolean {
  const provider = config.arcoPay;
  if (config.nodeEnv === 'test' && provider.providerMode === 'fake') return true;
  if (!isArcoPayConfigured(provider) || !secret(provider.apiKeyFile) || !secret(provider.bearerTokenFile)) return false;
  const key = secret(provider.publicKeyFile);
  if (!key) return false;
  try { return createPublicKey(key.replaceAll('\\n', '\n')).asymmetricKeyType === 'rsa'; }
  catch { return false; }
}

export function commerceCapabilities(config: AppConfig) {
  const payments = Boolean(config.databaseUrl && config.commerce?.paymentsEnabled && paymentConfigured(config));
  const fulfillment = Boolean(config.databaseUrl && config.commerce?.fulfillmentEnabled);
  const skins = Boolean(fulfillment && secret(config.sih.apiKeyFile));
  const steamRefillEnabled = Boolean(payments && fulfillment && secret(config.sih.steamRefillApiKeyFile));
  return {
    checkoutEnabled: Boolean(config.commerce?.checkoutEnabled && skins),
    walletTopUpEnabled: payments,
    steamRefillEnabled,
    guestSteamRefillEnabled: Boolean(steamRefillEnabled && config.commerce?.guestSteamRefillEnabled),
  };
}
