// ============================================================
// 应用入口：样式 → 数据初始化（IndexedDB 种子）→ 外壳 + 路由
// ============================================================
import './styles.css';
import { store } from './state';
import { renderTopbar, startRouter, type RouteId } from './ui/router';
import { installDebugApi } from './debug';
import { mountGears } from './pages/gears';
import { mountBoards } from './pages/boards';
import { mountConditions } from './pages/conditions';
import { mountSim } from './pages/sim';
import { mountVoyage } from './pages/voyage';
import { mountCompare } from './pages/compare';

const app = document.getElementById('app');
if (!app) throw new Error('#app root not found');

const topbarEl = document.createElement('header');
topbarEl.className = 'topbar';
const pageEl = document.createElement('main');
pageEl.className = 'page';
app.appendChild(topbarEl);
app.appendChild(pageEl);

const topbar = renderTopbar(topbarEl);
window.addEventListener('trawl-backend', (e) => {
  const backend = (e as CustomEvent<string>).detail;
  topbar.setBackend(backend);
  (window as unknown as { __TRAWL_BACKEND__?: string }).__TRAWL_BACKEND__ = backend;
});

installDebugApi();

type PageCleanup = (() => void) | void;
const pageMounts: Record<RouteId, (root: HTMLElement) => PageCleanup | Promise<PageCleanup>> = {
  gears: mountGears,
  boards: mountBoards,
  conditions: mountConditions,
  sim: mountSim,
  voyage: mountVoyage,
  compare: mountCompare,
};

let cleanup: (() => void) | null = null;
let routeToken = 0;

async function go(r: RouteId): Promise<void> {
  const token = ++routeToken;
  topbar.setActive(r);
  if (cleanup) { try { cleanup(); } catch (e) { console.warn('cleanup error', e); } cleanup = null; }
  pageEl.innerHTML = '';
  try {
    const ret = await pageMounts[r](pageEl);
    if (token !== routeToken) {
      // 路由已切换，立即清理这个过期页面
      if (typeof ret === 'function') ret();
      return;
    }
    cleanup = typeof ret === 'function' ? ret : null;
  } catch (e) {
    console.error('页面挂载失败', e);
    pageEl.appendChild(
      document.createElement('div')
        ? Object.assign(document.createElement('div'), {
            className: 'card card-pad',
            style: 'margin:24px;color:#fca5a5',
            textContent: '页面加载失败：' + (e as Error).message,
          })
        : document.createTextNode(''),
    );
  }
  window.scrollTo({ top: 0 });
}

// 数据就绪后启动路由（首启会写入种子数据）
store.ready
  .then(() => {
    startRouter((r) => { void go(r); });
  })
  .catch((e) => {
    console.error('数据初始化失败', e);
    startRouter((r) => { void go(r); });
  });
