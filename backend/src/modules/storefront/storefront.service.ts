import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../../config/app-config.module';
import { type AppConfig } from '../../config/app-config';
import { commerceCapabilities } from '../../config/commerce-capabilities';
@Injectable()
export class StorefrontService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}
  getConfig() {
    const capabilities = commerceCapabilities(this.config);
    return Promise.resolve({
      currency: 'Chips' as const,
      rate: { fiatMinor: 100, coinMinor: 170 },
      rateVersion: 'chips-17-10-v1',
      walletTopUp: { minimumCoinMinor: 1700, maximumCoinMinor: 999999999999, stepCoinMinor: 1 },
      steamRefill: { minimumRubMinor: 5000, maximumRubMinor: 943300, stepRubMinor: 100 },
      steamFeeBps: 500,
      paymentMethods: capabilities.walletTopUpEnabled ? this.config.arcoPay.paymentMethods ?? ["sbp"] : [],
      capabilities,
    });
  }
}
