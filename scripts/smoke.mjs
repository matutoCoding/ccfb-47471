// 浏览器冒烟 / 验收脚本（playwright-core + 系统 Chrome）
// 用法：node scripts/smoke.mjs
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SHOT = resolve(__dirname, 'shots');
mkdirSync(SHOT, { recursive: true });
const URL = process.env.SMOKE_URL || 'http://127.0.0.1:4173/';
const EXE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const errors = [];
const consoleLogs = [];

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=WebGPU',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
});
const context = await browser.newContext({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('console', (m) => {
  const text = m.text();
  consoleLogs.push(`[${m.type()}] ${text}`);
  if (m.type() === 'error') errors.push(text);
});
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

const report = { startedAt: new Date().toISOString(), routes: {}, errors };

async function shot(name) {
  await page.screenshot({ path: resolve(SHOT, name + '.png') }).catch(() => {});
}

try {
  console.log('goto', URL);
  await page.goto(URL + '#/sim', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForFunction(() => !!window.__TRAWL__, { timeout: 30000 });
  console.log('__TRAWL__ ready');

  // 等待仿真页实时指标（首启 IDB 种子 + 220 轮松弛）
  let live = null;
  try {
    await page.waitForFunction(() => !!window.__TRAWL_LIVE_METRICS__, { timeout: 120000 });
    await page.waitForTimeout(6000); // 采样稳态帧率
    live = await page.evaluate(() => window.__TRAWL__.getLiveMetrics());
  } catch (e) {
    errors.push('等待实时指标超时: ' + e.message);
  }
  const backend = await page.evaluate(() => window.__TRAWL__.backend());
  report.sim = { backend, live };
  console.log('SIM backend=', backend, 'live=', JSON.stringify(live));
  await shot('01-sim');

  const selfCheck = await page.evaluate(async () => await window.__TRAWL__.selfCheck());
  report.selfCheck = selfCheck;
  console.log('SELFCHECK', JSON.stringify(selfCheck, null, 1));

  // 遍历其余路由
  const routes = [
    ['gears', '#/gears', 2500, '02-gears'],
    ['boards', '#/boards', 2000, '03-boards'],
    ['conditions', '#/conditions', 2000, '04-conditions'],
    ['voyage', '#/voyage', 12000, '05-voyage'],
    ['compare', '#/compare', 45000, '06-compare'],
  ];
  for (const [id, hash, wait, shotName] of routes) {
    const t0 = Date.now();
    await page.goto(URL + hash, { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => errors.push(`goto ${id}: ${e.message}`));
    await page.waitForTimeout(wait);
    const info = await page.evaluate((rid) => {
      const txt = document.body.innerText;
      const canvases = [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height, cls: c.className }));
      return {
        hasGear: txt.includes('远洋中层拖网 YT-520'),
        hasBoard: txt.includes('V型曲面网板'),
        hasVoyage: txt.includes('北太平洋拖网航次'),
        hasCompareStatus: txt.includes('对比完成') || txt.includes('已载入标定缓存'),
        hasStats: txt.includes('平均误差') || txt.includes('验收通过'),
        canvases: canvases.slice(0, 8),
        bodyLen: txt.length,
      };
    }, id);
    report.routes[id] = { ms: Date.now() - t0, ...info };
    console.log(`ROUTE ${id}:`, JSON.stringify(info).slice(0, 400));
    await shot(shotName);
  }

  // 航次页图表数据检查
  const voyageChart = await page.evaluate(() => {
    const c = document.querySelector('#chartCanvas') || document.querySelectorAll('canvas')[3];
    return c ? { w: c.width, h: c.height } : null;
  }).catch(() => null);
  report.voyageChart = voyageChart;

  // 控制台错误汇总（过滤 WebGPU 回退警告类）
  report.consoleErrorCount = errors.length;
} catch (e) {
  report.fatal = e.message;
  errors.push('FATAL: ' + e.message);
  await shot('99-fatal');
} finally {
  report.consoleTail = consoleLogs.slice(-40);
  writeFileSync(resolve(__dirname, 'smoke-report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log('report written scripts/smoke-report.json; errors=', errors.length);
  await browser.close();
}
