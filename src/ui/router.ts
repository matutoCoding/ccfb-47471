// ============================================================
// Hash 路由：#/sim #/gears #/boards #/conditions #/voyage #/compare
// ============================================================

export type RouteId = 'sim' | 'gears' | 'boards' | 'conditions' | 'voyage' | 'compare';

export const ROUTES: Array<{ id: RouteId; hash: string; label: string; icon: string }> = [
  { id: 'gears', hash: '#/gears', label: '网具库', icon: '🕸️' },
  { id: 'boards', hash: '#/boards', label: '网板', icon: '🪵' },
  { id: 'conditions', hash: '#/conditions', label: '拖曳工况', icon: '🌊' },
  { id: 'sim', hash: '#/sim', label: '网形仿真', icon: '🎣' },
  { id: 'voyage', hash: '#/voyage', label: '航次回放', icon: '📡' },
  { id: 'compare', hash: '#/compare', label: '方案对比', icon: '⚖️' },
];

export function routeFromHash(): RouteId {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  const found = ROUTES.find((r) => r.id === h);
  return found?.id ?? 'sim';
}

export function navigate(id: RouteId): void {
  const target = `#/${id}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

export function startRouter(onChange: (r: RouteId) => void): () => void {
  const handler = (): void => onChange(routeFromHash());
  window.addEventListener('hashchange', handler);
  handler();
  return () => window.removeEventListener('hashchange', handler);
}

/** 渲染顶部导航（返回清理函数） */
export function renderTopbar(container: HTMLElement, onNavigate?: (r: RouteId) => void): { setActive: (r: RouteId) => void; setBackend: (b: string) => void } {
  container.innerHTML = '';
  const brand = document.createElement('div');
  brand.className = 'brand';
  brand.innerHTML = `
    <div class="brand-logo">
      <svg viewBox="0 0 24 24" fill="none" stroke="#e0f2fe" stroke-width="1.7" stroke-linecap="round">
        <path d="M3 12c3-4 6-4 9 0s6 4 9 0"/>
        <path d="M3 17c3-4 6-4 9 0s6 4 9 0" opacity="0.55"/>
        <circle cx="12" cy="6.5" r="1.6" fill="#e0f2fe" stroke="none"/>
        <path d="M12 8v3.5"/>
      </svg>
    </div>
    <div class="brand-text">
      <div class="brand-title">远洋拖网水下网形仿真系统</div>
      <div class="brand-sub">TrawlNet · TypeScript + WebGPU · 质点弹簧</div>
    </div>`;
  const nav = document.createElement('nav');
  nav.className = 'nav';
  const links = new Map<RouteId, HTMLAnchorElement>();
  for (const r of ROUTES) {
    const a = document.createElement('a');
    a.href = r.hash;
    a.dataset.route = r.id;
    a.innerHTML = `<span class="nav-ico">${r.icon}</span>${r.label}`;
    a.addEventListener('click', () => {
      if (onNavigate) onNavigate(r.id);
    });
    nav.appendChild(a);
    links.set(r.id, a);
  }
  const badge = document.createElement('span');
  badge.className = 'backend-badge';
  badge.textContent = '渲染后端检测中…';
  container.append(brand, nav, badge);

  return {
    setActive(r: RouteId) {
      for (const [id, a] of links) a.classList.toggle('active', id === r);
    },
    setBackend(b: string) {
      badge.textContent = `后端 · ${b === 'webgpu' ? 'WebGPU' : 'Canvas2D'}`;
      badge.classList.toggle('fallback', b !== 'webgpu');
    },
  };
}
