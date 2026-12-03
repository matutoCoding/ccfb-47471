// ============================================================
// 页面 5：航次回放与对比
//  - 内置 24 点演示航次（IndexedDB 种子，含标定仿真轨迹与网位仪记录）；
//  - 时间轴驱动 3D 网形按工况插值回放；
//  - 网位仪记录导入（CSV/JSON）→ 逐点稳态仿真 → 误差统计与图表；
//  - 导出比对报告（MD + CSV）。
// ============================================================
import { h, button, badge, toast, clear, downloadText, paintSlider } from '../ui/dom';
import { drawLineChart } from '../ui/charts';
import { createSimView, type SimViewHandle } from '../render/simView';
import { store, uid } from '../state';
import { parseRecordsText, sampleCsvTemplate } from '../io/records';
import { exportVoyageReport } from '../io/report';
import { runRelaxSteady } from '../net/steady';
import { SEED_BUNDLE } from '../db/seed';
import type { CompareStats, ConditionLike, SimPoint, Voyage } from '../core/types';

const FALLBACK_COND: ConditionLike = { shipSpeedKn: 3.6, warpLengthM: 1300, depthM: 220, netDepthM: 0, currentSpeedMs: 0.35, currentDirDeg: 15 };

export async function mountVoyage(root: HTMLElement): Promise<() => void> {
  root.innerHTML = '';
  root.append(
    h('div', { class: 'page-head' },
      h('div', null,
        h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '📡'), '航次回放与网位仪对比'),
        h('p', { class: 'page-desc' }, '回放航次工况时间线与水下网形；导入网位仪记录（CSV/JSON）与仿真网口高度逐点比对，自动统计误差并判定 ≤10% 验收线。'),
      ),
      h('div', { class: 'page-actions' },
        button('⬇ 下载 CSV 模板', () => downloadText('网位仪记录模板.csv', sampleCsvTemplate(), 'text/csv'), 'ghost'),
        button('📥 导入网位仪记录', () => fileInput.click(), 'primary', '📥'),
      ),
    ),
  );

  // ---------- 航次选择 + 回放控制 ----------
  const voyageList = h('div', { class: 'item-list', id: 'voyage-list', style: { maxHeight: '210px', overflowY: 'auto' } });
  const playBtn = button('▶ 播放', () => togglePlay(), 'primary');
  const scrub = h('input', { class: 'slider', attrs: { type: 'range', min: 0, max: 345, step: 1, value: 0 } }) as HTMLInputElement;
  paintSlider(scrub);
  const timeLabel = h('span', { class: 'timeline-time' }, '0 min');
  const speedSel = h('select', { class: 'text-input select', style: { width: '86px' } },
    h('option', { attrs: { value: '0.5' } }, '0.5×'),
    h('option', { attrs: { value: '1', selected: true } }, '1×'),
    h('option', { attrs: { value: '2' } }, '2×'),
  ) as HTMLSelectElement;
  const condReadout = h('div', { class: 'flow-note mono', style: { minHeight: '32px' } });

  const canvas = h('canvas', { class: 'webgl' }) as HTMLCanvasElement;
  const loadingMask = h('div', { class: 'loading-mask' }, h('div', { class: 'loading-box' }, h('div', { class: 'spinner' }), h('div', { id: 'voyage-loading-text', style: { fontWeight: 700 } }, '正在装载航次网形…')));
  const viewport = h('div', { class: 'compare-canvas-box', style: { height: '460px' } }, canvas,
    h('div', { class: 'viewport-hud hud-topleft' }, h('div', { class: 'hud-chip' }, '回放 ', h('b', { id: 'replay-voyage-name' }, '—'))),
    loadingMask,
  );

  const replayCard = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '3D 网形回放')),
    h('div', { class: 'card-body', style: { padding: '12px' } }, viewport),
    h('div', { class: 'card-body', style: { paddingTop: '0' } },
      h('div', { class: 'timeline' }, playBtn, scrub, timeLabel, speedSel),
      condReadout,
    ),
  );

  const sideCard = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '航次与数据')),
    h('div', { class: 'card-body' },
      voyageList,
      h('hr', { class: 'sep' }),
      h('div', { class: 'upload-drop', id: 'upload-drop' },
        h('div', { style: { fontSize: '26px', marginBottom: '6px' } }, '📄'),
        h('div', { style: { fontWeight: 700, marginBottom: '4px' } }, '点击或拖拽导入网位仪记录'),
        h('div', { class: 'small muted' }, '支持 CSV（中英文表头）/ JSON；需含「网口高度(m)」列'),
      ),
      h('input', { id: 'record-file', style: { display: 'none' }, attrs: { type: 'file', accept: '.csv,.json,text/csv,application/json' } }),
      h('div', { class: 'btn-row', style: { marginTop: '12px' } },
        button('📊 导出比对报告', () => doExport(), 'success'),
        button('↻ 重新计算仿真', () => { void recomputeCurrent(); }, 'ghost'),
      ),
      h('div', { id: 'import-progress', style: { marginTop: '10px' } }),
    ),
  );

  const topGrid = h('div', { class: 'grid', style: { gridTemplateColumns: 'minmax(0,1fr) 380px', alignItems: 'start' } }, replayCard, sideCard);

  // ---------- 比对图表 + 统计 ----------
  const statsRow = h('div', { class: 'grid grid-4', id: 'voyage-stats' });
  const chartCanvas = h('canvas', { style: { width: '100%', height: '320px', display: 'block' } }) as HTMLCanvasElement;
  const chartCard = h('div', { class: 'card', style: { marginTop: '16px' } },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '网口高度：网位仪实测 vs 仿真（绿色带为 ±10% 验收区间）')),
    h('div', { class: 'card-body' }, chartCanvas),
  );
  const tableSlot = h('div', { style: { marginTop: '16px' } });

  root.append(topGrid, statsRow, chartCard, tableSlot);

  const fileInput = root.querySelector<HTMLInputElement>('#record-file')!;
  const dropZone = root.querySelector<HTMLElement>('#upload-drop')!;
  const progressSlot = root.querySelector<HTMLElement>('#import-progress')!;
  const loadingText = root.querySelector<HTMLElement>('#voyage-loading-text')!;
  const voyageNameChip = root.querySelector<HTMLElement>('#replay-voyage-name')!;

  // ---------- 视图 ----------
  let view: SimViewHandle | null = null;
  try {
    view = await createSimView(canvas, {});
    window.dispatchEvent(new CustomEvent('trawl-backend', { detail: view.backend }));
  } catch (e) {
    loadingMask.style.display = 'none';
    toast('3D 视图初始化失败：' + (e as Error).message, 'err');
  }

  let current: Voyage | null = store.voyage() ?? store.data?.voyages[0] ?? null;
  let playT = 0;
  let playing = false;
  let playTimer: number | null = null;
  let boundVoyageId: string | null = null;

  function renderVoyageList(): void {
    clear(voyageList);
    for (const v of store.data?.voyages ?? []) {
      const st = v.stats;
      voyageList.appendChild(h('button', {
        class: 'item-card' + (current?.id === v.id ? ' active' : ''),
        attrs: { type: 'button' },
        on: { click: () => { current = v; store.select({ voyageId: v.id }); renderVoyageList(); void bindVoyage(v); renderComparison(); } },
      },
        h('div', { class: 'ic-top' }, h('span', { class: 'ic-name', style: { fontSize: '13px' } }, v.name),
          v.builtin ? badge('示例航次', 'blue') : badge('导入', 'purple')),
        h('div', { class: 'ic-meta' },
          h('span', null, `${v.samples.length} 点`),
          st ? h('span', null, `最大误差 ${st.maxErrPct}%`) : h('span', { class: 'muted' }, '未计算'),
          st?.within10 ? badge('≤10% ✓', 'green') : st ? badge('超差', 'red') : null,
        ),
      ));
    }
  }

  function renderStats(stats: CompareStats | undefined): void {
    clear(statsRow);
    const cards: Array<[string, string, string, string?]> = stats ? [
      ['采样点数', String(stats.n), ''],
      ['平均误差', stats.meanErrPct.toFixed(2), '%', stats.meanErrPct <= 4 ? 'good' : 'warn'],
      ['最大误差', stats.maxErrPct.toFixed(2), '%', stats.maxErrPct <= 10 ? 'good' : 'bad'],
      ['RMSE', stats.rmseM.toFixed(2), 'm', ''],
    ] : [['采样点数', String(current?.samples.length ?? 0), ''], ['平均误差', '—', ''], ['最大误差', '—', ''], ['RMSE', '—', '']];
    for (const [label, value, unit, tone] of cards) {
      statsRow.appendChild(h('div', { class: 'card card-pad' },
        h('div', { class: 'stat-label' }, label),
        h('div', { class: 'stat-value ' + (tone ?? ''), style: { fontSize: '24px', marginTop: '4px' } }, value, h('span', { class: 'unit' }, unit)),
      ));
    }
    if (stats?.within10) {
      statsRow.appendChild(h('div', { class: 'card card-pad', style: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '10px', borderColor: 'rgba(52,211,153,0.4)' } },
        badge('验收通过', 'green'), h('span', { style: { color: '#a7f3d0', fontWeight: 700 } }, `网口高度与网位仪实测最大偏差 ${stats.maxErrPct}% ≤ 10%（平均 ${stats.meanErrPct}%，RMSE ${stats.rmseM} m）`)));
    } else if (stats) {
      statsRow.appendChild(h('div', { class: 'card card-pad', style: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '10px', borderColor: 'rgba(248,113,113,0.4)' } },
        badge('未达标', 'red'), h('span', { style: { color: '#fecaca', fontWeight: 700 } }, `最大偏差 ${stats.maxErrPct}% 超过 10%，可尝试「重新计算仿真」或调整标定。`)));
    }
  }

  function renderComparison(): void {
    if (!current) return;
    const v = current;
    renderStats(v.stats);
    const measured: Array<[number, number]> = v.samples.map((s) => [s.tMin, s.mouthHeightM]);
    const simulated: Array<[number, number]> = (v.simTrace ?? []).map((p) => [p.tMin, p.h]);
    const series = [
      { name: '网位仪实测', color: '#34d399', points: measured, width: 2.5, dots: true },
      { name: '仿真网口高', color: '#38bdf8', points: simulated, width: 2.5, dash: [7, 5] },
    ];
    drawLineChart(chartCanvas, series, {
      height: 320, xLabel: '航次时间 (min)', yLabel: '网口高度 (m)',
      tolerance: { refIndex: 0, pct: 10 }, legend: true, xTickCount: 12, yTickCount: 6,
    });
    // 明细表
    clear(tableSlot);
    const rows = v.samples.map((s, i) => {
      const sim = v.simTrace?.[i];
      const err = sim ? Math.abs(sim.h - s.mouthHeightM) / s.mouthHeightM * 100 : undefined;
      return h('tr', null,
        h('td', { class: 'num' }, String(s.tMin)),
        h('td', { class: 'num' }, s.mouthHeightM.toFixed(2)),
        h('td', { class: 'num' }, sim ? sim.h.toFixed(2) : '—'),
        h('td', { class: 'num' }, err !== undefined ? h('span', { class: err <= 10 ? 'badge badge-green' : 'badge badge-red' }, err.toFixed(2) + '%') : '—'),
        h('td', { class: 'num' }, sim ? sim.w.toFixed(2) : '—'),
        h('td', { class: 'num' }, sim ? sim.sweep.toFixed(1) : '—'),
        h('td', { class: 'num' }, sim ? sim.resistanceKn.toFixed(1) : '—'),
      );
    });
    const table = h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), `逐点比对明细（${v.samples.length} 点）`)),
      h('div', { class: 'card-body', style: { padding: 0 } }, h('div', { class: 'table-wrap' },
        h('table', { class: 'data-table' },
          h('thead', null, h('tr', null,
            h('th', { class: 'num' }, '时间 min'), h('th', { class: 'num' }, '实测 H m'), h('th', { class: 'num' }, '仿真 H m'),
            h('th', { class: 'num' }, '误差'), h('th', { class: 'num' }, '仿真 W m'), h('th', { class: 'num' }, '扫海宽 m'), h('th', { class: 'num' }, '阻力 kN'),
          )),
          h('tbody', null, ...rows),
        ),
      )),
    );
    tableSlot.appendChild(table);
    voyageNameChip.textContent = v.name.length > 22 ? v.name.slice(0, 22) + '…' : v.name;
    scrub.max = String(Math.max(...v.samples.map((s) => s.tMin), 1));
    paintSlider(scrub);
  }

  /** 按播放头插值工况并驱动 3D 视图 */
  function applyPlayhead(t: number): void {
    if (!current) return;
    const ts = current.samples.map((s) => s.tMin);
    const conds = current.conditions;
    if (conds.length === 0) return;
    let i = 0;
    while (i < ts.length - 1 && ts[i + 1] < t) i++;
    const t0 = ts[i] ?? 0;
    const t1 = ts[i + 1] ?? t0 + 15;
    const k = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
    const a = conds[i] ?? FALLBACK_COND;
    const b = conds[Math.min(i + 1, conds.length - 1)] ?? a;
    const interp: ConditionLike = {
      shipSpeedKn: a.shipSpeedKn + (b.shipSpeedKn - a.shipSpeedKn) * k,
      warpLengthM: a.warpLengthM + (b.warpLengthM - a.warpLengthM) * k,
      depthM: a.depthM + (b.depthM - a.depthM) * k,
      netDepthM: a.netDepthM + (b.netDepthM - a.netDepthM) * k,
      currentSpeedMs: a.currentSpeedMs + (b.currentSpeedMs - a.currentSpeedMs) * k,
      currentDirDeg: a.currentDirDeg + (b.currentDirDeg - a.currentDirDeg) * k,
    };
    view?.setCondition(interp);
    timeLabel.textContent = `${t.toFixed(0)} min`;
    condReadout.textContent = `t=${t.toFixed(0)}min｜船速 ${interp.shipSpeedKn.toFixed(2)} kn｜曳纲 ${interp.warpLengthM.toFixed(0)} m｜水深 ${interp.depthM.toFixed(0)} m｜海流 ${interp.currentSpeedMs.toFixed(2)} m/s @ ${interp.currentDirDeg.toFixed(0)}°`;
  }

  function togglePlay(): void {
    playing = !playing;
    playBtn.innerHTML = playing ? '⏸ 暂停' : '▶ 播放';
    if (playing) {
      if (playT >= Number(scrub.max) - 0.5) { playT = 0; scrub.value = '0'; }
      playTimer = window.setInterval(() => {
        const rate = Number(speedSel.value);
        playT += 1.2 * rate; // 1× = 12 仿真分钟/秒
        if (playT >= Number(scrub.max)) {
          playT = Number(scrub.max);
          scrub.value = String(playT);
          paintSlider(scrub);
          applyPlayhead(playT);
          togglePlay();
          return;
        }
        scrub.value = String(Math.round(playT));
        paintSlider(scrub);
        applyPlayhead(playT);
      }, 100);
    } else if (playTimer !== null) {
      clearInterval(playTimer);
      playTimer = null;
    }
  }
  scrub.addEventListener('input', () => { playT = Number(scrub.value); paintSlider(scrub); applyPlayhead(playT); });
  speedSel.addEventListener('change', () => { /* 下一个 tick 生效 */ });

  async function bindVoyage(v: Voyage): Promise<void> {
    if (!view || boundVoyageId === v.id) { applyPlayhead(0); return; }
    boundVoyageId = v.id;
    loadingMask.style.display = 'grid';
    loadingText.textContent = `正在装载「${v.name}」网形…`;
    try {
      const g = store.gear(v.gearId) ?? store.data?.gears[0];
      const b = store.board(v.boardId) ?? store.data?.boards[0];
      const tuning = v.tuning ?? g?.tuning ?? SEED_BUNDLE.tuning;
      const c0 = v.conditions[0] ?? FALLBACK_COND;
      if (g && b) {
        await view.setGear(g, b, c0, tuning, { settleRounds: 150, onProgress: (d, t) => { loadingText.textContent = `网形松弛 ${d}/${t}…`; } });
      }
      loadingMask.style.display = 'none';
      playT = 0; scrub.value = '0';
      applyPlayhead(0);
    } catch (e) {
      loadingMask.style.display = 'none';
      toast('航次网形装载失败：' + (e as Error).message, 'err');
    }
  }

  function doExport(): void {
    if (!current?.stats) { toast('该航次尚无比对统计，请先重新计算', 'err'); return; }
    exportVoyageReport(current, current.stats);
    toast('航次报告与 CSV 已导出', 'ok');
  }

  async function recomputeCurrent(): Promise<void> {
    if (!current) return;
    const v = current;
    const g = store.gear(v.gearId) ?? store.data?.gears[0];
    const b = store.board(v.boardId) ?? store.data?.boards[0];
    if (!g || !b) { toast('缺少航次引用的网具/网板', 'err'); return; }
    progressSlot.innerHTML = '';
    const bar = h('div', { class: 'progress-track', style: { width: '100%' } }, h('div', { class: 'progress-fill', id: 'recomp-fill', style: { width: '0%' } }));
    const txt = h('div', { class: 'small muted', id: 'recomp-txt', style: { marginTop: '6px' } }, '开始计算…');
    progressSlot.append(bar, txt);
    const fill = bar.querySelector<HTMLElement>('#recomp-fill')!;
    const points: SimPoint[] = [];
    const perPoint: CompareStats['perPoint'] = [];
    const tuning = v.tuning ?? g.tuning ?? SEED_BUNDLE.tuning;
    for (let i = 0; i < v.samples.length; i++) {
      const cond = v.conditions[i] ?? FALLBACK_COND;
      txt.textContent = `仿真计算 ${i + 1}/${v.samples.length}（${v.samples[i].tMin} min）…`;
      fill.style.width = `${((i) / v.samples.length) * 100}%`;
      await new Promise((r) => setTimeout(r, 30));
      const r = runRelaxSteady(g, b, cond, tuning, { rounds: 170, averageLast: 30, iterations: 5, maxMove: 0.05 });
      const m = r.avg;
      points.push({ tMin: v.samples[i].tMin, h: round2(m.mouthHeightM), w: round2(m.mouthWidthM), sweep: round2(m.sweepWidthM), resistanceKn: round2(m.resistanceKn), maxTensionN: Math.round(m.maxTensionN), meanTensionN: Math.round(m.meanTensionN) });
      const err = Math.abs(m.mouthHeightM - v.samples[i].mouthHeightM) / v.samples[i].mouthHeightM * 100;
      perPoint.push({ tMin: v.samples[i].tMin, measured: v.samples[i].mouthHeightM, simulated: round2(m.mouthHeightM), errPct: round2(err) });
    }
    fill.style.width = '100%';
    const errs = perPoint.map((p) => p.errPct);
    const stats: CompareStats = {
      n: perPoint.length, meanErrPct: round2(errs.reduce((a, b2) => a + b2, 0) / errs.length), maxErrPct: round2(Math.max(...errs)),
      rmseM: round2(Math.sqrt(perPoint.reduce((s, p) => s + (p.simulated - p.measured) ** 2, 0) / perPoint.length)),
      within10: Math.max(...errs) <= 10, perPoint,
    };
    v.simTrace = points;
    v.stats = stats;
    await store.saveVoyage(structuredClone(v));
    txt.textContent = `计算完成：平均误差 ${stats.meanErrPct}%，最大 ${stats.maxErrPct}%`;
    toast(`重新计算完成：最大误差 ${stats.maxErrPct}%`, stats.within10 ? 'ok' : 'warn', 5000);
    renderVoyageList(); renderComparison();
  }

  // ---------- 文件导入 ----------
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void handleFile(file);
    fileInput.value = '';
  });
  dropZone.addEventListener('click', () => fileInput.click());
  for (const ev of ['dragover', 'dragenter']) dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.add('drag'); });
  for (const ev of ['dragleave', 'drop']) dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.remove('drag'); });
  dropZone.addEventListener('drop', (e) => {
    const f = (e as DragEvent).dataTransfer?.files?.[0];
    if (f) void handleFile(f);
  });

  async function handleFile(file: File): Promise<void> {
    try {
      const text = await file.text();
      const fallback = (store.condition() ? {
        shipSpeedKn: store.condition()!.shipSpeedKn, warpLengthM: store.condition()!.warpLengthM,
        depthM: store.condition()!.depthM, netDepthM: store.condition()!.netDepthM,
        currentSpeedMs: store.condition()!.currentSpeedMs, currentDirDeg: store.condition()!.currentDirDeg,
      } : FALLBACK_COND);
      const res = parseRecordsText(text, fallback);
      if (res.samples.length === 0) { toast('未解析到有效记录', 'err'); return; }
      const v: Voyage = {
        id: uid('voyage'), name: '导入航次 · ' + file.name.replace(/\.[^.]+$/, ''),
        vessel: '导入数据', date: new Date().toISOString().slice(0, 10),
        gearId: store.selection.gearId, boardId: store.selection.boardId,
        conditions: res.conditions, samples: res.samples,
        tuning: store.gear()?.tuning ?? SEED_BUNDLE.tuning,
        note: `从 ${file.name} 导入 ${res.samples.length} 条记录${res.warnings.length ? '；' + res.warnings.join('；') : ''}`,
      };
      await store.saveVoyage(v);
      current = store.voyage(v.id) ?? v;
      renderVoyageList();
      renderComparison();
      await bindVoyage(current);
      toast(`已导入 ${res.samples.length} 条记录，开始逐点仿真计算…`, 'ok', 4000);
      await recomputeCurrent();
    } catch (e) {
      toast('导入失败：' + (e as Error).message, 'err', 6000);
    }
  }

  // ---------- 初始化 ----------
  renderVoyageList();
  renderComparison();
  if (current) await bindVoyage(current);
  const unsub = store.subscribe(() => renderVoyageList());

  return () => {
    unsub();
    if (playTimer !== null) clearInterval(playTimer);
    view?.dispose();
  };
}

function round2(v: number): number { return Math.round(v * 100) / 100; }
