// ============================================================
// 稳态评估：给定网具/网板/工况/标定系数，运行求解器至准稳态，
// 返回口部指标（航次比对、方案对比、离线标定共用同一路径）。
// ============================================================
import { buildGear, type BuiltGear } from './gearBuilder';
import { NetSim } from './simulator';
import { RelaxSolver } from './relax';
import type { BoardSpec, ConditionLike, GearSpec, Tuning } from '../core/types';
import type { MouthMetrics } from './measure';

export interface SteadyOptions {
  /** 总步数（1 步 = 1/60 s） */
  steps?: number;
  /** 取最后若干步的平均指标 */
  averageLast?: number;
  iterations?: number;
  dt?: number;
  /** Verlet 阻尼保留率（默认 0.992） */
  verletDamping?: number;
  /** 已构建拓扑缓存（标定循环复用可选；注意条件变化会改变索具初始布局） */
  gear?: BuiltGear;
  onStep?: (done: number, total: number) => void;
  /** 每跑 yieldEvery 步让出事件循环（浏览器用） */
  yieldEvery?: number;
}

export interface SteadyResult {
  metrics: MouthMetrics;
  /** 末段平均指标（更稳） */
  avg: MouthMetrics;
  steps: number;
  elapsedMs: number;
  sim: NetSim;
  built: BuiltGear;
}

function avgMetrics(sims: MouthMetrics[]): MouthMetrics {
  const keys: (keyof MouthMetrics)[] = [
    'mouthHeightM', 'mouthWidthM', 'wingspanM', 'sweepWidthM', 'mouthAreaM2',
    'resistanceKn', 'netDragKn', 'maxTensionN', 'meanTensionN', 'p95TensionN',
    'centerY', 'centerZ', 'netDepthM',
  ];
  const out = {} as MouthMetrics;
  for (const k of keys) {
    let s = 0;
    for (const m of sims) s += m[k];
    (out[k] as number) = s / sims.length;
  }
  return out;
}

/** 同步稳态评估（Node 标定脚本 / 基准用） */
export function runSteady(
  gearSpec: GearSpec,
  board: BoardSpec,
  cond: ConditionLike,
  tuning: Tuning,
  opts: SteadyOptions = {},
): SteadyResult {
  const steps = opts.steps ?? 360;
  const averageLast = opts.averageLast ?? 60;
  const t0 = performance.now();
  const built = opts.gear ?? buildGear(gearSpec, board, cond);
  const sim = new NetSim(built, cond, tuning, {
    dt: opts.dt ?? 1 / 60,
    iterations: opts.iterations ?? 5,
    verletDamping: opts.verletDamping ?? 0.992,
  });
  const tail: MouthMetrics[] = [];
  for (let i = 0; i < steps; i++) {
    sim.step();
    if (i >= steps - averageLast) tail.push(sim.getMetrics());
    opts.onStep?.(i + 1, steps);
  }
  const elapsedMs = performance.now() - t0;
  return { metrics: sim.getMetrics(), avg: avgMetrics(tail), steps, elapsedMs, sim, built };
}

/** 浏览器异步稳态评估（分块让出主线程，带进度） */
export async function evaluateSteadyAsync(
  gearSpec: GearSpec,
  board: BoardSpec,
  cond: ConditionLike,
  tuning: Tuning,
  opts: SteadyOptions = {},
): Promise<SteadyResult> {
  const steps = opts.steps ?? 300;
  const yieldEvery = opts.yieldEvery ?? 24;
  const t0 = performance.now();
  const built = buildGear(gearSpec, board, cond);
  const sim = new NetSim(built, cond, tuning, {
    dt: opts.dt ?? 1 / 60,
    iterations: opts.iterations ?? 5,
    verletDamping: opts.verletDamping ?? 0.992,
  });
  const averageLast = opts.averageLast ?? 45;
  const tail: MouthMetrics[] = [];
  for (let i = 0; i < steps; i++) {
    sim.step();
    if (i >= steps - averageLast) tail.push(sim.getMetrics());
    opts.onStep?.(i + 1, steps);
    if (yieldEvery && (i % yieldEvery === yieldEvery - 1)) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { metrics: sim.getMetrics(), avg: avgMetrics(tail), steps, elapsedMs: performance.now() - t0, sim, built };
}

export interface RelaxSteadyResult {
  metrics: MouthMetrics;
  avg: MouthMetrics;
  rounds: number;
  elapsedMs: number;
  solver: RelaxSolver;
  built: BuiltGear;
}

/** 同步静力松弛稳态评估（Node 标定 / 脚本用；协议确定可复现） */
export function runRelaxSteady(
  gearSpec: GearSpec,
  board: BoardSpec,
  cond: ConditionLike,
  tuning: Tuning,
  opts: { rounds?: number; averageLast?: number; iterations?: number; maxMove?: number; gear?: BuiltGear } = {},
): RelaxSteadyResult {
  const rounds = opts.rounds ?? 300;
  const averageLast = opts.averageLast ?? 40;
  const t0 = performance.now();
  const built = opts.gear ?? buildGear(gearSpec, board, cond);
  const solver = new RelaxSolver(built, cond, tuning, {
    iterations: opts.iterations ?? 6,
    maxMove: opts.maxMove ?? 0.05,
  });
  const tail: MouthMetrics[] = [];
  for (let i = 0; i < rounds; i++) {
    solver.iterate();
    if (i >= rounds - averageLast) tail.push(solver.getMetrics());
  }
  return {
    metrics: solver.getMetrics(),
    avg: avgMetrics(tail),
    rounds,
    elapsedMs: performance.now() - t0,
    solver,
    built,
  };
}

/** 浏览器异步静力松弛评估（分块让出主线程，带进度） */
export async function evaluateRelaxAsync(
  gearSpec: GearSpec,
  board: BoardSpec,
  cond: ConditionLike,
  tuning: Tuning,
  opts: { rounds?: number; averageLast?: number; iterations?: number; maxMove?: number; onProgress?: (done: number, total: number) => void; chunk?: number } = {},
): Promise<RelaxSteadyResult> {
  const rounds = opts.rounds ?? 260;
  const averageLast = opts.averageLast ?? 40;
  const chunk = opts.chunk ?? 12;
  const t0 = performance.now();
  const built = buildGear(gearSpec, board, cond);
  const solver = new RelaxSolver(built, cond, tuning, {
    iterations: opts.iterations ?? 6,
    maxMove: opts.maxMove ?? 0.05,
  });
  const tail: MouthMetrics[] = [];
  for (let i = 0; i < rounds; i++) {
    solver.iterate();
    if (i >= rounds - averageLast) tail.push(solver.getMetrics());
    opts.onProgress?.(i + 1, rounds);
    if (i % chunk === chunk - 1) await new Promise((r) => setTimeout(r, 0));
  }
  return {
    metrics: solver.getMetrics(),
    avg: avgMetrics(tail),
    rounds,
    elapsedMs: performance.now() - t0,
    solver,
    built,
  };
}
