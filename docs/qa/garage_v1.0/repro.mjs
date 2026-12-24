import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('.artifacts/neon');
const base = 'http://localhost:4211/';
const browser = await chromium.launch({ channel: 'msedge' });
const results = {};
const issues = [];

const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => { if (!localStorage.getItem('neon-money')) localStorage.setItem('neon-money', '5000'); });
const page = await ctx.newPage();
page.on('pageerror', (e) => issues.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') issues.push(m.text()); });
const info = () => page.evaluate(() => window.NEON.garage.info());
await page.goto(base + '?clear=1', { waitUntil: 'load', timeout: 45000 });
await page.waitForTimeout(1500);
if (await page.locator('#intro').count()) await page.locator('#intro').click();
await page.waitForTimeout(3500);

results.initial = await info();
await page.keyboard.press('KeyG');
await page.waitForTimeout(400);
results.panelOpen = (await info()).panelOpen;
results.balanceText = await page.locator('#garage-panel .gbalance').textContent();
await page.screenshot({ path: path.join(outDir, 'garage-shop.png') });

// 购买跑车
await page.locator('[data-buy="sport"]').click();
await page.waitForTimeout(400);
results.afterBuy = await info();
// 切车库并召唤
await page.locator('[data-tab="garage"]').click();
await page.waitForTimeout(300);
await page.locator('[data-summon="1"]').click();
await page.waitForTimeout(500);
results.afterSummon = await info();

// 上车驾驶
await page.keyboard.press('KeyE');
await page.waitForTimeout(400);
results.enterMsg = await page.locator('#center-msg').textContent();
await page.keyboard.down('KeyW');
await page.waitForTimeout(1500);
await page.keyboard.up('KeyW');
results.driveSpeed = await page.locator('#speed-val').textContent();
await page.screenshot({ path: path.join(outDir, 'garage-summoned.png') });

// 涂装（紫色 0x8a4fd9，作用于第 2 辆）
await page.keyboard.press('KeyG');
await page.waitForTimeout(300);
await page.locator('[data-tab="garage"]').click();
await page.waitForTimeout(300);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('[data-paint]')].find((e) => e.dataset.paint === `1:${0x8a4fd9}`);
  el.click();
});
await page.waitForTimeout(400);
results.afterPaint = await info();
await page.screenshot({ path: path.join(outDir, 'garage-paint.png') });

// 刷新验证持久化
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(2500);
results.afterReload = await info();
await ctx.close();

// 余额不足
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx2.addInitScript(() => { localStorage.setItem('neon-money', '0'); localStorage.removeItem('neon-garage-v1'); });
const p2 = await ctx2.newPage();
p2.on('pageerror', (e) => issues.push('poor: ' + e.message));
await p2.goto(base + '?clear=1', { waitUntil: 'load' });
await p2.waitForTimeout(1500);
if (await p2.locator('#intro').count()) await p2.locator('#intro').click();
await p2.waitForTimeout(3000);
await p2.keyboard.press('KeyG');
await p2.waitForTimeout(300);
results.poorBuyDisabled = await p2.locator('[data-buy="sport"]').isDisabled();
results.poorMoney = await p2.evaluate(() => window.NEON.garage.info().money);
await ctx2.close();

// 触屏入口
const ctx3 = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
const p3 = await ctx3.newPage();
p3.on('pageerror', (e) => issues.push('touch: ' + e.message));
await p3.goto(base + '?clear=1', { waitUntil: 'load' });
await p3.waitForTimeout(1500);
if (await p3.locator('#intro').count()) await p3.locator('#intro').tap();
await p3.waitForTimeout(3000);
results.touchFabVisible = await p3.locator('#garage-fab').isVisible();
await p3.locator('#garage-fab').tap();
await p3.waitForTimeout(400);
results.touchPanelOpen = await p3.evaluate(() => window.NEON.garage.info().panelOpen);
await p3.screenshot({ path: path.join(outDir, 'garage-mobile.png') });
await ctx3.close();

console.log(JSON.stringify({ results, issues }, null, 2));
await browser.close();


