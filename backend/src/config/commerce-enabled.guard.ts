import { hasConfirmedPricing } from '../modules/catalog/pricing-policy';
import { DatabaseService } from '../common/database/database.service';
import { Inject, Injectable, Optional, ServiceUnavailableException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { APP_CONFIG } from './app-config.module';
import type { AppConfig } from './app-config';
import { commerceCapabilities } from './commerce-capabilities';

@Injectable()
export class CommerceEnabledGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig, @Optional() @Inject(DatabaseService) private readonly database?: DatabaseService) {}
  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const request = context.switchToHttp().getRequest<{method: string; path: string}>();
    if (request.method !== 'POST') return true;
    const path = request.path.replace(/\/$/, '');
    const required = /^\/checkout(?:\/(?:cart|quotes))?$/.test(path) ? 'checkoutEnabled'
      : /^\/payments\/top-up\/(?:quotes|sessions)$/.test(path) ? 'walletTopUpEnabled'
      : /^\/payments\/steam-refill\/(?:quotes|sessions)$/.test(path) ? 'steamRefillEnabled'
      : /^\/payments\/guest\/steam-refill\/(?:quotes|sessions)$/.test(path) ? 'guestSteamRefillEnabled'
      : undefined;
    if (required && !commerceCapabilities(this.config)[required]) {
      throw new ServiceUnavailableException({ code: 'COMMERCE_UNAVAILABLE', message: 'Операция временно недоступна' });
    }
    if (required === "checkoutEnabled" && this.config.nodeEnv === "production") {
      return hasConfirmedPricing(this.database).then(confirmed => {
        if (!confirmed) throw new ServiceUnavailableException("PRICING_UNCONFIRMED");
        return true;
      });
    }
    return true;
  }
}
