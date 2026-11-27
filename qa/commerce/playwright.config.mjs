import {defineConfig, devices} from 'playwright/test';
import {frontend} from './server.mjs';

export default defineConfig({
  testDir: '.', testMatch: '*.spec.mjs', workers: 1, fullyParallel: false, retries: 0,
  timeout: 60_000, expect: {timeout:10_000},
  reporter: [['list'], ['json', {outputFile:'test-results/report.json'}]],
  use: {baseURL:frontend, serviceWorkers:'block', reducedMotion:'reduce', locale:'ru-RU', timezoneId:'Europe/Moscow',
    actionTimeout:10_000, trace:'retain-on-failure', screenshot:'only-on-failure'},
  projects: [
    {name:'desktop', use:{...devices['Desktop Chrome'], viewport:{width:1440,height:900}}},
    {name:'mobile', use:{...devices['Pixel 7'], defaultBrowserType:'chromium'}},
  ],
});
