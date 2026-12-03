// ============================================================
// SimViewController：把 RelaxSolver / 渲染器 / 轨道相机 / rAF 循环
// 与页面指标回调组装起来，供「网形仿真」「航次回放」「方案对比」复用。
// ============================================================
import { buildGear, type BuiltGear } from '../net/gearBuilder';
import { RelaxSolver } from '../net/relax';
import { boardHydro } from '../net/rigging';
import { warpDragKn } from '../net/simulator';
import { createRenderer, type AnyRenderer } from './factory';
import { OrbitCamera, attachCameraControls } from './camera';
import type { RenderScene } from './webgpu';
import type { Canvas2dRenderer } from './canvas2d';
import type { BoardSpec, ColorMode, ConditionLike, GearSpec, Tuning } from '../core/types';

export interface SimViewMetrics {
  fps: number;
  physicsMs: number;
  renderMs: number;
  round: number;
  backend: string;
  colorMode: ColorMode;
  running: boolean;
  qualityK: number;
  netNodeCount: number;
  nodeCount: number;
  edgeCount: number;
  mouthHeightM: number;
  mouthWidthM: number;
  wingspanM: number;
  sweepWidthM: number;
  mouthAreaM2: number;
  resistanceKn: number;
  netDragKn: number;
  maxTensionN: number;
  meanTensionN: number;
  p95TensionN: number;
  ringResidualPct: number;
}

export interface SimViewHandle {
  cam: OrbitCamera;
  readonly backend: string;
  setGear: (
    gear: GearSpec,
    board: BoardSpec,
    cond: ConditionLike,
    tuning: Tuning,
    opts?: { settleRounds?: number; liveK?: number; onProgress?: (done: number, total: number) => void },
  ) => Promise<void>;
  setCondition: (cond: ConditionLike) => void;
  setTuning: (t: Tuning) => void;
  setRunning: (running: boolean) => void;
  isRunning: () => boolean;
  setColorMode: (m: ColorMode) => void;
  setPreset: (name: 'side' | 'top' | 'mouth' | 'free' | 'follow') => void;
  setAutoRotate: (on: boolean) => void;
  getMetrics: () => SimViewMetrics | null;
  /** 浏览器内性能基准：额外跑 rounds 轮 K=5 计时 */
  benchmark: (rounds?: number) => Promise<{ roundMs: number; fpsEstimate: number }>;
  dispose: () => void;
}

export async function createSimView(
  canvas: HTMLCanvasElement,
  opts: { onMetrics?: (m: SimViewMetrics) => void } = {},
): Promise<SimViewHandle> {
  const renderer: AnyRenderer = await createRenderer(canvas);
  const cam = new OrbitCamera();
  const detachControls = attachCameraControls(canvas, cam);

  let built: BuiltGear | null = null;
  let solver: RelaxSolver | null = null;
  let cond: ConditionLike | null = null;
  let tuning: Tuning | null = null;
  let colorMode: ColorMode = 'tension';
  let running = true;
  let settling = false;
  let disposed = false;
  let liveK = 4;
  let physicsEvery = 2; // 每 N 个 rAF 跑一次物理
  let frameParity = 0;

  // 帧率/耗时统计
  let rafId = 0;
  let lastTs = performance.now();
  let fpsEma = 60;
  let physicsMsEma = 0;
  let renderMsEma = 0;
  let metricAcc = 0;
  let lowFpsSince = 0;
  let lastMetrics: SimViewMetrics | null = null;

  const yieldFrame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  function assembleMetrics(fps: number): SimViewMetrics | null {
    if (!solver || !built || !cond || !tuning) return null;
    const m = solver.getMetrics();
    const bh = boardHydro(built.board, cond, tuning);
    const totalR = m.resistanceKn + bh.dragN / 1000 + warpDragKn(cond);
    return {
      fps: Math.round(fps),
      physicsMs: Math.round(physicsMsEma * 10) / 10,
      renderMs: Math.round(renderMsEma * 10) / 10,
      round: solver.round,
      backend: renderer.backend,
      colorMode,
      running,
      qualityK: solver.iterations,
      netNodeCount: built.netNodeCount,
      nodeCount: built.count,
      edgeCount: built.springCount,
      mouthHeightM: m.mouthHeightM,
      mouthWidthM: m.mouthWidthM,
      wingspanM: m.wingspanM,
      sweepWidthM: m.sweepWidthM,
      mouthAreaM2: m.mouthAreaM2,
      resistanceKn: totalR,
      netDragKn: m.resistanceKn,
      maxTensionN: m.maxTensionN,
      meanTensionN: m.meanTensionN,
      p95TensionN: m.p95TensionN,
      ringResidualPct: solver.lastResidual * 100,
    };
  }

  function frame(ts: number): void {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.1) dt = 0.1;
    const instFps = dt > 0 ? 1 / dt : 60;
    fpsEma += (Math.min(120, instFps) - fpsEma) * 0.08;

    if (cam.autoRotate) cam.azimuth += dt * cam.autoSpeed;

    // 物理步进（ settling 时由 setGear 的分块循环驱动，这里跳过）
    frameParity++;
    let pMs = 0;
    if (solver && running && !settling && frameParity % physicsEvery === 0) {
      const p0 = performance.now();
      solver.iterate();
      pMs = performance.now() - p0;
      physicsMsEma = physicsMsEma ? physicsMsEma * 0.85 + pMs * 0.15 : pMs;
      // 自适应画质：持续低帧则降低约束迭代
      if (fpsEma < 38) {
        if (!lowFpsSince) lowFpsSince = ts;
        if (ts - lowFpsSince > 2500 && solver.iterations > 2) {
          solver.iterations -= 1;
          lowFpsSince = ts;
        }
      } else if (fpsEma > 52) {
        lowFpsSince = 0;
      }
    }

    // 渲染
    if (solver && built && cond && tuning) {
      const r0 = performance.now();
      const scene: RenderScene = {
        gear: built,
        pos: solver.pos,
        tension: solver.tension,
        tensionRef: solver.meshTensionRefN,
        colorMode,
        cam,
        time: ts / 1000,
      };
      try {
        renderer.render(scene);
      } catch (err) {
        console.warn('[SimView] render error', err);
      }
      const rMs = performance.now() - r0;
      renderMsEma = renderMsEma ? renderMsEma * 0.85 + rMs * 0.15 : rMs;
    }

    // 指标回调 ~6Hz
    metricAcc += dt;
    if (metricAcc >= 0.16) {
      metricAcc = 0;
      lastMetrics = assembleMetrics(fpsEma);
      if (lastMetrics) opts.onMetrics?.(lastMetrics);
    }
  }
  rafId = requestAnimationFrame(frame);

  const handle: SimViewHandle = {
    cam,
    backend: renderer.backend,
    async setGear(gear, board, c, t, o = {}) {
      settling = true;
      try {
        built = buildGear(gear, board, c);
        cond = c;
        tuning = t;
        const rounds = o.settleRounds ?? 220;
        liveK = o.liveK ?? 4;
        solver = new RelaxSolver(built, c, t, { iterations: 6, maxMove: 0.05 });
        cam.preset('free', gear.netLengthM, gear.mouthWidthDesignM);
        // 分块松弛（每块 8 轮，让出主线程并上报进度）
        const chunk = 8;
        for (let done = 0; done < rounds; done += chunk) {
          const n = Math.min(chunk, rounds - done);
          for (let i = 0; i < n; i++) solver.iterate();
          o.onProgress?.(Math.min(rounds, done + n), rounds);
          await yieldFrame();
          if (disposed) return;
        }
        solver.iterations = liveK;
      } finally {
        settling = false;
      }
    },
    setCondition(c) {
      cond = c;
      solver?.setCondition(c);
    },
    setTuning(t) {
      tuning = t;
      solver?.setTuning(t);
    },
    setRunning(r) { running = r; },
    isRunning() { return running; },
    setColorMode(m) { colorMode = m; },
    setPreset(name) {
      if (built) cam.preset(name, built.gear.netLengthM, built.gear.mouthWidthDesignM);
      else cam.preset(name, 128, 52);
    },
    setAutoRotate(on) { cam.autoRotate = on; },
    getMetrics() { return lastMetrics ?? assembleMetrics(fpsEma); },
    async benchmark(rounds = 30) {
      if (!solver) return { roundMs: 0, fpsEstimate: 0 };
      const oldK = solver.iterations;
      solver.iterations = 5;
      for (let i = 0; i < 4; i++) solver.iterate();
      const t0 = performance.now();
      for (let i = 0; i < rounds; i++) solver.iterate();
      const ms = (performance.now() - t0) / rounds;
      solver.iterations = oldK;
      return { roundMs: Math.round(ms * 100) / 100, fpsEstimate: Math.round(1000 / ms) };
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      detachControls();
      renderer.dispose();
    },
  };

  // Canvas2D 渲染器在尺寸变化时自行处理；WebGPU 有 ResizeObserver。
  void (renderer as Canvas2dRenderer);
  return handle;
}
