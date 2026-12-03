// ============================================================
// 页面 6：方案对比 —— 不同网具在同一工况下并排仿真，
// 3D 视口并排 + 几何/阻力指标表 + 柱状图 + 对比报告导出。
// ============================================================
import { h, button, toast, clear, sliderRow, badge } from '../ui/dom';
import { drawBarChart } from '../ui/charts';
import { createSimView, type SimViewHandle, type SimViewMetrics } from '../render/simView';
import { store } from '../state';
import { exportCompareReport, type CompareRow } from '../io/report';
import { SEED_BUNDLE } from '../db/seed';
import type { ConditionLike } from '../core/types';

const PREFERRED_BOARD: Record<string, string> = {
  'gear-yt520': 'board-v65',
  'gear-dw380': 'board-r42',
  'gear-xy260': 'board-e50',
};

const DEFAULT_COND: ConditionLike = { shipSpeedKn: 3.6, warpLengthM: 1300, depthM: 200, netDepthM: 0, currentSpeedMs: 0.35, currentDirDeg: 15 };

export async function mountCompare(root: HTMLElement): Promise<() => void> {
  root.innerHTML = '';
  root.append(
    h('div', { class: 'page-head' },
      h('div', null,
        h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '⚖️'), '网具方案对比'),
        h('p', { class: 'page-desc' }, '不同网具在完全相同的拖曳工况下并行稳态求解，并排查看水下网形与张力，对比网口高度、扫海宽度与拖曳阻力。'),
      ),
      h('div', { class: 'page-actions' },
        button('📊 导出对比报告', () => doExport(), 'success'),
      ),
    ),
  );

  // ---------- 控制条 ----------
  const cond: ConditionLike = { ...DEFAULT_COND };
  const speedSl = sliderRow({ label: '船速', value: cond.shipSpeedKn, min: 0.5, max: 6, step: 0.1, unit: 'kn', digits: 1, onChange: (v) => { cond.shipSpeedKn = v; } });
  const warpSl = sliderRow({ label: '曳纲长度', value: cond.warpLengthM, min: 200, max: 2600, step: 50, unit: 'm', onChange: (v) => { cond.warpLengthM = v; } });
  const depthSl = sliderRow({ label: '水深', value: cond.depthM, min: 20, max: 600, step: 10, unit: 'm', onChange: (v) => { cond.depthM = v; } });
  const curSl = sliderRow({ label: '海流速度', value: cond.currentSpeedMs, min: 0, max: 2, step: 0.05, unit: 'm/s', digits: 2, onChange: (v) => { cond.currentSpeedMs = v; } });
  const dirSl = sliderRow({ label: '海流方向', value: cond.currentDirDeg, min: -180, max: 180, step: 5, unit: '°', digits: 0, onChange: (v) => { cond.currentDirDeg = v; } });

  const gearChips = h('div', { class: 'pill-row', id: 'gear-chips' });
  const selected = new Set<string>((store.data?.gears ?? []).slice(0, 3).map((g) => g.id));
  function renderChips(): void {
    clear(gearChips);
    for (const g of store.data?.gears ?? []) {
      const on = selected.has(g.id);
      const chip = h('button', {
        class: 'btn btn-sm ' + (on ? 'btn-primary' : 'btn-ghost'),
        attrs: { type: 'button' },
        on: { click: () => { if (selected.has(g.id)) { if (selected.size > 1) selected.delete(g.id); else toast('至少保留一套网具', 'err'); } else selected.add(g.id); renderChips(); } },
      }, `${on ? '✓ ' : ''}${g.name}`);
      gearChips.appendChild(chip);
    }
  }
  renderChips();

  const runBtn = button('🚀 开始并排对比', () => { void runComparison(); }, 'primary');
  const runStatus = h('span', { class: 'small muted', id: 'compare-status' }, '已载入标定缓存结果，点击按钮可按当前参数重新求解');

  const controlCard = h('div', { class: 'card' },
    h('div', { class: 'card-body' },
      h('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: '0 14px' } },
        speedSl.row, warpSl.row, depthSl.row, curSl.row, dirSl.row,
      ),
      h('hr', { class: 'sep' }),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
        h('strong', { style: { fontSize: '13px' } }, '参与对比的网具：'), gearChips,
      ),
      h('div', { class: 'btn-row', style: { marginTop: '12px', alignItems: 'center' } }, runBtn, runStatus),
    ),
  );
  root.appendChild(controlCard);

  // ---------- 并排视口 ----------
  const viewsGrid = h('div', { class: 'split-views', id: 'compare-views', style: { marginTop: '16px' } });
  root.appendChild(viewsGrid);

  // ---------- 结果表 + 图表 ----------
  const tableSlot = h('div', { style: { marginTop: '16px' } });
  const chartGeo = h('canvas', { style: { width: '100%', height: '280px', display: 'block' } }) as HTMLCanvasElement;
  const chartRes = h('canvas', { style: { width: '100%', height: '280px', display: 'block' } }) as HTMLCanvasElement;
  const chartsGrid = h('div', { class: 'grid grid-2', style: { marginTop: '16px' } },
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '几何指标对比（m）')), h('div', { class: 'card-body' }, chartGeo)),
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '拖曳阻力对比（kN）')), h('div', { class: 'card-body' }, chartRes)),
  );
  root.append(tableSlot, chartsGrid);

  let rows: CompareRow[] = [];
  const handles: SimViewHandle[] = [];
  let disposed = false;

  function cacheRows(): CompareRow[] {
    const out: CompareRow[] = [];
    for (const g of store.data?.gears ?? []) {
      const c = (SEED_BUNDLE.gearSteady as Record<string, typeof SEED_BUNDLE.gearSteady[keyof typeof SEED_BUNDLE.gearSteady]>)[g.id];
      if (!c) continue;
      const b = store.board(c.boardId ?? PREFERRED_BOARD[g.id] ?? '') ?? store.data?.boards[0];
      out.push({
        gearName: g.name, boardName: b?.name ?? '—',
        h: c.h, w: c.w, wingspan: c.wingspan ?? c.w, sweep: c.sweep, area: c.area,
        resistanceKn: c.resistanceKn, maxTensionN: c.maxTensionN, netNodeCount: c.netNodeCount,
      });
    }
    return out;
  }

  function renderResults(rs: CompareRow[]): void {
    rows = rs;
    clear(tableSlot);
    const t = h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '对比结果表')),
      h('div', { class: 'card-body', style: { padding: 0 } }, h('div', { class: 'table-wrap' },
        h('table', { class: 'data-table' },
          h('thead', null, h('tr', null,
            h('th', null, '网具'), h('th', null, '网板'),
            h('th', { class: 'num' }, '网口高 m'), h('th', { class: 'num' }, '网口宽 m'), h('th', { class: 'num' }, '翼端距 m'),
            h('th', { class: 'num' }, '扫海宽 m'), h('th', { class: 'num' }, '网口面积 m²'),
            h('th', { class: 'num' }, '阻力 kN'), h('th', { class: 'num' }, '最大张力 N'), h('th', { class: 'num' }, '结点数'),
          )),
          h('tbody', null, ...rs.map((r) => h('tr', null,
            h('td', { style: { fontWeight: 700 } }, r.gearName),
            h('td', { class: 'small' }, r.boardName),
            h('td', { class: 'num', style: { color: '#6ee7b7', fontWeight: 700 } }, r.h.toFixed(2)),
            h('td', { class: 'num' }, r.w.toFixed(2)),
            h('td', { class: 'num' }, r.wingspan.toFixed(1)),
            h('td', { class: 'num', style: { color: '#7dd3fc', fontWeight: 700 } }, r.sweep.toFixed(1)),
            h('td', { class: 'num' }, r.area.toFixed(0)),
            h('td', { class: 'num', style: { color: '#fcd34d', fontWeight: 700 } }, r.resistanceKn.toFixed(1)),
            h('td', { class: 'num' }, Math.round(r.maxTensionN).toLocaleString()),
            h('td', { class: 'num' }, r.netNodeCount.toLocaleString()),
          ))),
        ),
      )),
    );
    tableSlot.appendChild(t);

    const labels = rs.map((r) => r.gearName.replace(/^(远洋中层拖网|底层拖网|变水层拖网)/, '').slice(0, 10));
    drawBarChart(chartGeo,
      rs.map((r, i) => ({ label: labels[i], values: [r.h, r.w, r.sweep] })),
      [{ name: '网口高', color: '#34d399' }, { name: '网口宽', color: '#38bdf8' }, { name: '扫海宽', color: '#a78bfa' }],
      { height: 280, yLabel: '米' });
    drawBarChart(chartRes,
      rs.map((r, i) => ({ label: labels[i], values: [r.resistanceKn] })),
      [{ name: '总阻力 kN', color: '#fbbf24' }],
      { height: 280, yLabel: 'kN' });
  }

  function doExport(): void {
    if (rows.length === 0) { toast('暂无对比结果', 'err'); return; }
    exportCompareReport({ ...cond }, rows);
    toast('对比报告与 CSV 已导出', 'ok');
  }

  async function runComparison(): Promise<void> {
    const ids = [...selected];
    if (ids.length === 0) { toast('请至少选择一套网具', 'err'); return; }
    runBtn.disabled = true;
    runStatus.textContent = '正在构建并排视口…';
    // 销毁旧视图
    for (const hdl of handles) hdl.dispose();
    handles.length = 0;
    clear(viewsGrid);
    viewsGrid.style.gridTemplateColumns = `repeat(${Math.min(ids.length, 3)}, minmax(0,1fr))`;
    if (ids.length === 2) viewsGrid.style.gridTemplateColumns = 'repeat(2,minmax(0,1fr))';

    const resultRows: CompareRow[] = [];
    for (let vi = 0; vi < ids.length; vi++) {
      const g = store.gear(ids[vi]);
      if (!g) continue;
      const b = store.board(PREFERRED_BOARD[g.id] ?? store.selection.boardId) ?? store.data?.boards[0];
      if (!b) continue;
      const box = h('div', { class: 'compare-canvas-box' });
      const cv = h('canvas', { class: 'webgl' }) as HTMLCanvasElement;
      const labelTag = h('div', { class: 'view-label-tag' }, badge(g.name, 'blue'));
      const hud = h('div', { class: 'viewport-hud hud-bottomleft' }, h('div', { class: 'hud-chip' }, 'H ', h('b', { id: `cmp-h-${vi}` }, '—'), ' m｜扫海 ', h('b', { id: `cmp-s-${vi}` }, '—'), ' m'));
      const mask = h('div', { class: 'loading-mask' }, h('div', { class: 'loading-box' }, h('div', { class: 'spinner' }), h('div', { class: 'small', id: `cmp-load-${vi}` }, `正在松弛 ${g.netLengthM}m 网形…`)));
      box.append(cv, labelTag, hud, mask);
      viewsGrid.appendChild(box);

      let handle: SimViewHandle | null = null;
      try {
        handle = await createSimView(cv, {});
        if (disposed) { handle.dispose(); return; }
        handles.push(handle);
        window.dispatchEvent(new CustomEvent('trawl-backend', { detail: handle.backend }));
        const loadTxt = box.querySelector<HTMLElement>(`#cmp-load-${vi}`)!;
        await handle.setGear(g, b, { ...cond }, g.tuning ?? SEED_BUNDLE.tuning, {
          settleRounds: 170, liveK: 4,
          onProgress: (d, t) => { loadTxt.textContent = `${g.name} 松弛 ${d}/${t} 轮…`; },
        });
        if (disposed) { handle.dispose(); return; }
        handle.setRunning(false); // 对比为稳态并排查看（仍可旋转视角）
        const m: SimViewMetrics | null = handle.getMetrics();
        if (m) {
          box.querySelector<HTMLElement>(`#cmp-h-${vi}`)!.textContent = m.mouthHeightM.toFixed(2);
          box.querySelector<HTMLElement>(`#cmp-s-${vi}`)!.textContent = m.sweepWidthM.toFixed(1);
          resultRows.push({
            gearName: g.name, boardName: b.name,
            h: m.mouthHeightM, w: m.mouthWidthM, wingspan: m.wingspanM, sweep: m.sweepWidthM,
            area: m.mouthAreaM2, resistanceKn: m.resistanceKn, maxTensionN: m.maxTensionN,
            netNodeCount: m.netNodeCount,
          });
        }
        mask.style.display = 'none';
      } catch (e) {
        mask.innerHTML = `<div style="color:#fca5a5">视图失败：${(e as Error).message}</div>`;
      }
      runStatus.textContent = `已完成 ${vi + 1}/${ids.length}`;
      renderResults([...resultRows]);
      await new Promise((r) => setTimeout(r, 60));
    }
    renderResults(resultRows);
    runBtn.disabled = false;
    runStatus.textContent = `对比完成：${resultRows.length} 套网具 · 同工况 ${cond.shipSpeedKn}kn / ${cond.warpLengthM}m 曳纲`;
    toast(`对比完成：${resultRows.length} 套网具`, 'ok');
    if (disposed) return;
  }

  // 初始：标定缓存表 + 自动并排（默认 3 套内置网具）
  renderResults(cacheRows());
  void runComparison();

  return () => {
    disposed = true;
    for (const hdl of handles) hdl.dispose();
  };
}
