// ============================================================
// 页面 4：网形仿真 —— WebGPU 水下 3D 网形、张力着色、
// 工况实时调控、网口高/宽自动测量、性能与导出。
// ============================================================
import { h, button, toast, sliderRow, selectField, badge } from '../ui/dom';
import { drawLineChart, type LineSeries } from '../ui/charts';
import { createSimView, type SimViewHandle, type SimViewMetrics } from '../render/simView';
import { store } from '../state';
import { exportSimReport } from '../io/report';
import { DEFAULT_TUNING, resolveFlow } from '../net/rigging';
import type { ColorMode, ConditionLike, GearSpec } from '../core/types';

export async function mountSim(root: HTMLElement): Promise<() => void> {
  root.innerHTML = '';
  const gear0 = store.gear() ?? store.data?.gears[0];
  const board0 = store.board() ?? store.data?.boards[0];
  const cond0 = store.condition() ?? store.data?.conditions[0];
  const liveCond: ConditionLike = cond0
    ? { shipSpeedKn: cond0.shipSpeedKn, warpLengthM: cond0.warpLengthM, depthM: cond0.depthM, netDepthM: cond0.netDepthM, currentSpeedMs: cond0.currentSpeedMs, currentDirDeg: cond0.currentDirDeg }
    : { shipSpeedKn: 3.6, warpLengthM: 1300, depthM: 220, netDepthM: 0, currentSpeedMs: 0.35, currentDirDeg: 15 };

  root.append(
    h('div', { class: 'page-head' },
      h('div', null,
        h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '🎣'), '网形仿真'),
        h('p', { class: 'page-desc' }, '6 万+ 网衣质点的 XPBD 质点-弹簧与自研水流阻力实时求解；网线颜色表示张力，网口高度/宽度自动测量。拖拽旋转、滚轮缩放。'),
      ),
      h('div', { class: 'page-actions' },
        badge('验收：结点 ≥50,000 · 30fps 目标', 'green'),
      ),
    ),
  );

  // ---------- 左侧控制栏 ----------
  const gearSel = selectField<string>('网具', (store.data?.gears ?? []).map((g) => ({ value: g.id, label: g.name })), gear0?.id ?? '', (v) => {
    const g = store.gear(v);
    if (g) { store.select({ gearId: v }); void reloadGear(g, boardNow(), liveCond); }
  });
  const boardSel = selectField<string>('网板', (store.data?.boards ?? []).map((b) => ({ value: b.id, label: b.name })), board0?.id ?? '', (v) => {
    const b = store.board(v);
    if (b) { store.select({ boardId: v }); void reloadGear(gearNow(), b, liveCond); }
  });
  const condPreset = selectField<string>('工况预设', (store.data?.conditions ?? []).map((c) => ({ value: c.id, label: c.name })), cond0?.id ?? '', (v) => {
    const c = store.condition(v);
    if (!c) return;
    store.select({ conditionId: v });
    liveCond.shipSpeedKn = c.shipSpeedKn; liveCond.warpLengthM = c.warpLengthM; liveCond.depthM = c.depthM;
    liveCond.netDepthM = c.netDepthM; liveCond.currentSpeedMs = c.currentSpeedMs; liveCond.currentDirDeg = c.currentDirDeg;
    syncSliders();
    view?.setCondition({ ...liveCond });
    toast(`已载入工况「${c.name}」`, 'info');
  });

  const speedSl = sliderRow({ label: '船速', value: liveCond.shipSpeedKn, min: 0.5, max: 6, step: 0.1, unit: 'kn', digits: 1, onChange: (v) => { liveCond.shipSpeedKn = v; view?.setCondition({ ...liveCond }); updateFlowReadout(); } });
  const warpSl = sliderRow({ label: '曳纲长度', value: liveCond.warpLengthM, min: 200, max: 2600, step: 50, unit: 'm', onChange: (v) => { liveCond.warpLengthM = v; view?.setCondition({ ...liveCond }); updateFlowReadout(); } });
  const depthSl = sliderRow({ label: '水深', value: liveCond.depthM, min: 20, max: 600, step: 10, unit: 'm', onChange: (v) => { liveCond.depthM = v; view?.setCondition({ ...liveCond }); updateFlowReadout(); } });
  const curSl = sliderRow({ label: '海流速度', value: liveCond.currentSpeedMs, min: 0, max: 2, step: 0.05, unit: 'm/s', digits: 2, onChange: (v) => { liveCond.currentSpeedMs = v; view?.setCondition({ ...liveCond }); updateFlowReadout(); } });
  const dirSl = sliderRow({ label: '海流方向', value: liveCond.currentDirDeg, min: -180, max: 180, step: 5, unit: '°', digits: 0, onChange: (v) => { liveCond.currentDirDeg = v; view?.setCondition({ ...liveCond }); updateFlowReadout(); } });
  const flowReadout = h('div', { class: 'flow-note mono', style: { marginBottom: '6px' } });
  function updateFlowReadout(): void {
    const f = resolveFlow(liveCond);
    flowReadout.textContent = `相对来流 ${f.speed.toFixed(2)} m/s（船速 ${(liveCond.shipSpeedKn * 0.514444).toFixed(2)} + 海流分量）`;
  }
  updateFlowReadout();
  const sliderRefs = [speedSl, warpSl, depthSl, curSl, dirSl];
  function syncSliders(): void {
    speedSl.set(liveCond.shipSpeedKn); warpSl.set(liveCond.warpLengthM); depthSl.set(liveCond.depthM);
    curSl.set(liveCond.currentSpeedMs); dirSl.set(liveCond.currentDirDeg);
    updateFlowReadout();
  }

  // ---------- 视口 ----------
  const canvas = h('canvas', { class: 'webgl' }) as HTMLCanvasElement;
  const fpsChip = h('b', null, '—');
  const backendChip = h('span', null, '…');
  const nodeChip = h('b', null, '—');
  const physChip = h('b', null, '—');
  const loadingText = h('div', { style: { marginBottom: '6px', fontWeight: 700 } }, '正在构建 5 万+ 结点网具并松弛网形…');
  const progressFill = h('div', { class: 'progress-fill', style: { width: '0%' } });
  const loadingMask = h('div', { class: 'loading-mask' },
    h('div', { class: 'loading-box' }, h('div', { class: 'spinner' }), loadingText, h('div', { class: 'progress-track' }, progressFill)));

  const modeButtons: Record<ColorMode, HTMLButtonElement> = {
    tension: button('张力', () => setMode('tension'), 'ghost', '🌈'),
    panel: button('网片', () => setMode('panel'), 'ghost', '🧩'),
    depth: button('深度', () => setMode('depth'), 'ghost', '🌊'),
  };
  Object.values(modeButtons).forEach((b) => b.classList.add('active'));
  function setMode(m: ColorMode): void {
    (Object.keys(modeButtons) as ColorMode[]).forEach((k) => modeButtons[k].classList.toggle('active', k === m));
    view?.setColorMode(m);
  }
  const presetBtns: Array<[string, 'side' | 'top' | 'mouth' | 'follow' | 'free']> = [
    ['侧视', 'side'], ['俯视', 'top'], ['正视网口', 'mouth'], ['跟网', 'follow'], ['自由', 'free'],
  ];
  const toolbar = h('div', { class: 'view-toolbar' },
    button('⏸ 暂停', () => toggleRunning(), 'ghost', '⏸'),
    button('↻ 重新稳定', () => { void reloadGear(gearNow(), boardNow(), liveCond, true); }, 'ghost', '↻'),
    ...presetBtns.map(([label, name]) => button(label, () => view?.setPreset(name), 'ghost')),
    modeButtons.tension, modeButtons.panel, modeButtons.depth,
    button('🔄 自转', () => { autoRot = !autoRot; view?.setAutoRotate(autoRot); }, 'ghost'),
    button('⚡ 性能基准', () => { void runBench(); }, 'ghost'),
    button('📄 导出报告', () => doExport(), 'primary', '📄'),
  );

  const legend = h('div', { class: 'legend-bar' },
    h('span', { class: 'small muted', style: { fontWeight: 700 } }, '张力'),
    h('div', null, h('div', { class: 'legend-gradient' }), h('div', { class: 'legend-labels' }, h('span', null, '低'), h('span', null, '高'))),
  );

  const viewport = h('div', { class: 'viewport' },
    canvas, toolbar,
    h('div', { class: 'viewport-hud hud-topleft' },
      h('div', { class: 'hud-chip' }, 'FPS ', fpsChip),
      h('div', { class: 'hud-chip' }, '后端 ', backendChip),
      h('div', { class: 'hud-chip' }, '结点 ', nodeChip),
      h('div', { class: 'hud-chip' }, '物理轮 ', physChip),
    ),
    h('div', { class: 'viewport-hud hud-bottomleft' }, legend),
    loadingMask,
  );

  // ---------- 指标条 ----------
  const statDefs: Array<{ key: keyof SimViewMetrics; label: string; unit: string; digits: number; big?: boolean }> = [
    { key: 'mouthHeightM', label: '网口高度（自动测）', unit: 'm', digits: 2, big: true },
    { key: 'mouthWidthM', label: '网口宽度', unit: 'm', digits: 2, big: true },
    { key: 'sweepWidthM', label: '扫海宽度（网板距）', unit: 'm', digits: 1 },
    { key: 'wingspanM', label: '翼端间距', unit: 'm', digits: 1 },
    { key: 'resistanceKn', label: '总拖曳阻力', unit: 'kN', digits: 1, big: true },
    { key: 'maxTensionN', label: '最大网线张力', unit: 'N', digits: 0 },
    { key: 'p95TensionN', label: 'P95 张力', unit: 'N', digits: 0 },
    { key: 'mouthAreaM2', label: '网口面积', unit: 'm²', digits: 0 },
  ];
  const statValues: Partial<Record<keyof SimViewMetrics, HTMLElement>> = {};
  const statGrid = h('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(4,minmax(0,1fr))' } });
  for (const s of statDefs) {
    const v = h('div', { class: 'stat-value' }, '—', h('span', { class: 'unit' }, s.unit));
    statValues[s.key] = v;
    statGrid.appendChild(h('div', { class: 'stat' }, h('div', { class: 'stat-label' }, s.label), v));
  }
  const sparkCanvas = h('canvas', { style: { width: '100%', height: '130px', display: 'block' } }) as HTMLCanvasElement;
  const sparkCard = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '实时网口高度 / 阻力趋势（最近 ~20s）')),
    h('div', { class: 'card-body', style: { padding: '10px 14px' } }, sparkCanvas),
  );

  const leftCol = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '网具 / 网板 / 工况')),
      h('div', { class: 'card-body' }, gearSel, boardSel, condPreset,
        h('hr', { class: 'sep' }),
        speedSl.row, warpSl.row, depthSl.row, curSl.row, dirSl.row, flowReadout,
        h('div', { class: 'btn-row', style: { marginTop: '6px' } },
          button('🧭 工况页详细编辑', () => { location.hash = '#/conditions'; }, 'ghost', '→'),
          button('📡 去航次回放对比', () => { location.hash = '#/voyage'; }, 'ghost', '→'),
        ),
      ),
    ),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '显示与视角')),
      h('div', { class: 'card-body' },
        h('p', { class: 'flow-note', style: { margin: '0 0 10px' } }, '着色模式：张力（蓝→红）/ 网片角色 / 水深；视角可拖拽、滚轮缩放、右键平移。'),
        h('div', { class: 'btn-row' },
          button('侧视', () => view?.setPreset('side'), 'ghost'),
          button('俯视', () => view?.setPreset('top'), 'ghost'),
          button('正视网口', () => view?.setPreset('mouth'), 'ghost'),
          button('跟网', () => view?.setPreset('follow'), 'ghost'),
        ),
      ),
    ),
  );

  const centerCol = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: '0' } },
    viewport,
    h('div', { class: 'card' }, h('div', { class: 'card-body' }, statGrid)),
    sparkCard,
  );

  const layout = h('div', { class: 'layout-sim' }, leftCol, centerCol);
  root.appendChild(layout);

  // ---------- 视图控制器 ----------
  let view: SimViewHandle | null = null;
  let autoRot = false;
  let running = true;
  let currentGear: GearSpec | undefined = gear0;
  let currentBoard = board0;
  const hHist: number[] = [];
  const rHist: number[] = [];
  let chartTick = 0;

  function gearNow(): GearSpec { return currentGear ?? store.gear() ?? store.data!.gears[0]; }
  function boardNow() { return currentBoard ?? store.board() ?? store.data!.boards[0]; }

  function setLoading(show: boolean, text?: string, pct?: number): void {
    loadingMask.style.display = show ? 'grid' : 'none';
    if (text) loadingText.textContent = text;
    if (pct !== undefined) progressFill.style.width = `${Math.round(pct * 100)}%`;
  }

  async function reloadGear(g: GearSpec, b: NonNullable<ReturnType<typeof boardNow>>, cond: ConditionLike, fullSettle = false): Promise<void> {
    if (!view) return;
    currentGear = g; currentBoard = b;
    setLoading(true, `正在构建「${g.name}」拓扑并松弛网形…`, 0);
    try {
      await view.setGear(g, b, cond, g.tuning ?? DEFAULT_TUNING, {
        settleRounds: fullSettle ? 260 : 160,
        liveK: 4,
        onProgress: (done, total) => {
          progressFill.style.width = `${Math.round((done / total) * 100)}%`;
          loadingText.textContent = `网形松弛中 ${done}/${total} 轮（${currentGear?.name ?? g.name}）…`;
        },
      });
      window.dispatchEvent(new CustomEvent('trawl-backend', { detail: view.backend }));
      backendChip.textContent = view.backend === 'webgpu' ? 'WebGPU' : 'Canvas2D';
      nodeChip.textContent = `${(view.getMetrics()?.netNodeCount ?? 0).toLocaleString()}`;
      setLoading(false);
      toast(`「${g.name}」网形就绪（${(view.getMetrics()?.netNodeCount ?? 0).toLocaleString()} 结点 / ${view.getMetrics()?.edgeCount.toLocaleString()} 约束）`, 'ok');
    } catch (e) {
      setLoading(false);
      toast('网具加载失败：' + (e as Error).message, 'err');
    }
  }

  function toggleRunning(): void {
    running = !running;
    view?.setRunning(running);
    const btn = toolbar.querySelector('button');
    if (btn) { btn.innerHTML = running ? '⏸ 暂停' : '▶ 继续'; }
  }

  async function runBench(): Promise<void> {
    if (!view) return;
    toast('正在执行浏览器内性能基准（30 轮 K=5）…', 'info', 5000);
    const r = await view.benchmark(30);
    toast(`物理单轮 ${r.roundMs} ms → 约 ${r.fpsEstimate} 轮/s（5 万+ 结点）`, r.roundMs <= 24 ? 'ok' : 'warn', 5000);
  }

  function doExport(): void {
    const m = view?.getMetrics();
    const g = gearNow(); const b = boardNow();
    if (!m) { toast('仿真尚未就绪', 'err'); return; }
    exportSimReport({
      gear: g, board: b, cond: { ...liveCond },
      metrics: {
        mouthHeightM: m.mouthHeightM, mouthWidthM: m.mouthWidthM, wingspanM: m.wingspanM,
        sweepWidthM: m.sweepWidthM, mouthAreaM2: m.mouthAreaM2, resistanceKn: m.resistanceKn,
        maxTensionN: m.maxTensionN, p95TensionN: m.p95TensionN,
        netNodeCount: m.netNodeCount, edgeCount: m.edgeCount, fps: m.fps, backend: m.backend,
      },
    });
    toast('报告与 CSV 已导出', 'ok');
  }

  view = await createSimView(canvas, {
    onMetrics: (m: SimViewMetrics) => {
      (window as unknown as { __TRAWL_LIVE_METRICS__?: SimViewMetrics }).__TRAWL_LIVE_METRICS__ = m;
      fpsChip.textContent = String(m.fps);
      physChip.textContent = `${m.physicsMs.toFixed(1)}ms`;
      for (const s of statDefs) {
        const el = statValues[s.key];
        if (!el) continue;
        const val = m[s.key] as number;
        const txt = s.digits === 0 ? Math.round(val).toLocaleString() : val.toFixed(s.digits);
        el.firstChild!.textContent = txt + ' ';
        el.className = 'stat-value' + (s.key === 'mouthHeightM' && m.mouthHeightM > 0 ? ' good' : '');
      }
      hHist.push(m.mouthHeightM); rHist.push(m.resistanceKn);
      if (hHist.length > 120) { hHist.shift(); rHist.shift(); }
      chartTick++;
      if (chartTick % 2 === 0) {
        const xs = hHist.map((_, i) => i);
        const series: LineSeries[] = [
          { name: '网口高(m)', color: '#34d399', points: xs.map((x, i) => [x, hHist[i]]), width: 2, dots: false },
          { name: '阻力(kN)', color: '#fbbf24', points: xs.map((x, i) => [x, rHist[i]]), width: 2 },
        ];
        drawLineChart(sparkCanvas, series, { height: 130, legend: true, xLabel: '采样帧', yLabel: '', xTickCount: 4, yTickCount: 3 });
      }
    },
  });
  window.dispatchEvent(new CustomEvent('trawl-backend', { detail: view.backend }));
  backendChip.textContent = view.backend === 'webgpu' ? 'WebGPU' : 'Canvas2D';

  if (gear0 && board0) {
    await reloadGear(gear0, board0, liveCond);
  } else {
    setLoading(false);
  }

  // 页面卸载清理
  return () => {
    view?.dispose();
  };
}
