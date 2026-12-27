import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./browser-tests',timeout:45000,retries:0,workers:1,
 reporter:[['list'],['html',{open:'never'}]],
 use:{browserName:'chromium',headless:true,launchOptions:{executablePath:process.env.PPMS_PLAYWRIGHT_CHROMIUM},trace:'retain-on-failure',screenshot:'only-on-failure'},
 webServer: {
   command: 'node browser-tests/build-billing-fixture.mjs && node preview/serve.mjs --browser-tests',
   url: 'http://127.0.0.1:4175',
   reuseExistingServer: false,
   timeout: 60_000,
 }
});
