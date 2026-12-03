// ============================================================
// 浏览器控制台 / 自动化校验接口：window.__TRAWL__
// 提供网具列表、实时指标、稳态评估、性能基准与一键自检
// （结点规模 / 标定误差 / 帧率 / 渲染后端）。
// ============================================================
import { SEED_BUNDLE } from './db/seed';
import { store } from './state';
import { buildGear } from './net/gearBuilder';
import { RelaxSolver } from './net/relax';
import { runRelaxSteady } from './net/steady';
import { DEFAULT_BOARDS } from './data/catalog';
import type { ConditionLike, TrawlDebugApi } from './core/types';

const DEFAULT_COND: ConditionLike = {
  shipSpeedKn: 3.6, warpLengthM: 1300, depthM: 220, netDepthM: 0,
  currentSpeedMs: 0.35, currentDirDeg: 15,
};

export function installDebugApi(): void {
  const api: TrawlDebugApi = {
    version: '1.0.0',
    async listGears() {
      await store.ready;
      return store.data?.gears ?? [];
    },
    getLiveMetrics() {
      return (window as unknown as { __TRAWL_LIVE_METRICS__?: never }).__TRAWL_LIVE_METRICS__ ?? null;
    },
    backend() {
      return (window as unknown as { __TRAWL_BACKEND__?: string }).__TRAWL_BACKEND__ ?? 'unknown';
    },
    async evaluate(gearId: string, cond: ConditionLike, tuning?) {
      await store.ready;
      const g = store.gear(gearId) ?? store.data?.gears[0];
      const b = store.data?.boards[0] ?? DEFAULT_BOARDS[0];
      const t = tuning ?? g?.tuning ?? SEED_BUNDLE.tuning;
      if (!g) throw new Error('no gear');
      const r = runRelaxSteady(g, b, cond ?? DEFAULT_COND, t, { rounds: 200, averageLast: 30, iterations: 6 });
      return { metrics: r.avg, steps: r.rounds, elapsedMs: Math.round(r.elapsedMs) };
    },
    async benchmark(gearId = 'gear-yt520', steps = 30) {
      await store.ready;
      const g = store.gear(gearId) ?? store.data?.gears[0];
      if (!g) throw new Error('no gear');
      const built = buildGear(g, DEFAULT_BOARDS[0], DEFAULT_COND);
      const sim = new RelaxSolver(built, DEFAULT_COND, SEED_BUNDLE.tuning, { iterations: 5, maxMove: 0.05 });
      for (let i = 0; i < 6; i++) sim.iterate();
      const t0 = performance.now();
      for (let i = 0; i < steps; i++) sim.iterate();
      const avgStepMs = (performance.now() - t0) / steps;
      return {
        gearId: g.id,
        netNodeCount: built.netNodeCount,
        nodeCount: built.count,
        edgeCount: built.springCount,
        steps,
        avgStepMs: Math.round(avgStepMs * 100) / 100,
        physicsFps: Math.round(1000 / avgStepMs),
      };
    },
    async selfCheck() {
      const gate = SEED_BUNDLE.gates;
      const bench = await api.benchmark('gear-yt520', 24).catch(() => null);
      const live = api.getLiveMetrics();
      return {
        gearNodeCounts: Object.fromEntries(
          Object.entries(SEED_BUNDLE.gears).map(([id, info]) => [id, info.netNodeCount]),
        ),
        minNetNodes: gate.minNetNodes,
        voyageMaxErrPct: SEED_BUNDLE.voyage.stats.maxErrPct,
        voyageMeanErrPct: SEED_BUNDLE.voyage.stats.meanErrPct,
        within10: SEED_BUNDLE.voyage.stats.within10,
        benchmark: bench,
        backend: api.backend(),
        liveFps: live?.fps ?? null,
      };
    },
  };
  (window as unknown as { __TRAWL__: TrawlDebugApi }).__TRAWL__ = api;
}
