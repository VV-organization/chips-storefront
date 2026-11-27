import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DatabaseService } from './common/database/database.service';
import { configureSkinPricing } from './modules/catalog/pricing-policy';

async function main() {
  const [rateFlag, rate, markupFlag, markup, ...extra] = process.argv.slice(2);
  if (rateFlag !== '--usd-rub-kopecks' || markupFlag !== '--markup-bps' || extra.length ||
    !rate || !/^\d+$/.test(rate) || !markup || !/^\d+$/.test(markup)) {
    throw new Error('Usage: pricing-configure --usd-rub-kopecks INTEGER --markup-bps INTEGER');
  }
  const app = await NestFactory.createApplicationContext(AppModule, {logger:false});
  try {
    const version = await configureSkinPricing(app.get(DatabaseService), Number(rate), Number(markup));
    process.stdout.write(JSON.stringify({version,usdRubKopecks:Number(rate),markupBps:Number(markup)})+'\n');
  } finally { await app.close(); }
}
void main().catch((error:unknown) => {
  process.stderr.write((error instanceof Error ? error.message : 'Pricing configuration failed')+'\n');
  process.exitCode=1;
});
