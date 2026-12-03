// ============================================================
// 静力松弛求解器（拖网稳态网形的稳健求解路径）
//
// 思路：拖网在恒定工况下的网形是「外力（水流阻力 / 浮子升力 / 配重重力）
// 与网衣约束张力」的静平衡。每轮松弛：
//   1) 按稳态来流计算每个质点的水阻（结点相对水速度取 0，即平衡形态）、
//      水中重力/浮力、浮子/配重集中力，得到加速度；
//   2) 以受控小位移（带单轮最大位移限幅）推进质点；
//   3) XPBD 距离约束迭代把网目条/纲绳/桥链拉回定长（乘子 λ 供张力着色）；
//   4) 平滑张力与阻力指标。
// 没有独立速度状态与时间积分反馈，因而不存在 PBD+显式积分的能量累积，
// 在 6 万结点 / 12 万约束 + 集中载荷下可长期稳定收敛。
// 实时页面每帧执行 1~3 轮即可看到网形受力变形并逐渐稳定；
// 标定/航次比对用 settle() 跑到收敛。
// ============================================================
import {
  GRAVITY,
  WATER_DENSITY,
  MATERIAL_DENSITY,
  clamp,
} from '../core/mathutil';
import type { ConditionLike, Tuning } from '../core/types';
import {
  NODE_BOARD,
  NODE_NET,
  type BuiltGear,
} from './gearBuilder';
import { resolveFlow } from './rigging';
import { measureMouth, type MouthMetrics } from './measure';

export interface RelaxOptions {
  /** 每轮 XPBD 约束扫描次数 */
  iterations?: number;
  /** 松弛伪时间步（仅用于张力量纲与力位移换算） */
  dt?: number;
  /** 力位移增益（越小越稳、收敛越慢） */
  gain?: number;
  /** 单轮单质点最大位移 m（防过冲） */
  maxMove?: number;
}

export class RelaxSolver {
  readonly g: BuiltGear;
  readonly pos: Float32Array;
  readonly tension: Float32Array;
  meshTensionRefN = 500;
  tuning: Tuning;
  cond: ConditionLike;
  iterations: number;
  dt: number;
  gain: number;
  maxMove: number;
  round = 0;
  resistanceN = 0;
  /** 最近一轮约束最大相对残差（监控收敛） */
  lastResidual = 0;
  private readonly lambda: Float32Array;
  private readonly edgeSumW: Float32Array;
  private readonly edgeAlphaT: Float32Array;
  private readonly ringSpringIdx: Int32Array;

  constructor(g: BuiltGear, cond: ConditionLike, tuning: Tuning, opts: RelaxOptions = {}) {
    this.g = g;
    this.cond = cond;
    this.tuning = tuning;
    this.iterations = opts.iterations ?? 8;
    this.dt = opts.dt ?? 1 / 60;
    this.gain = opts.gain ?? 1.0;
    this.maxMove = opts.maxMove ?? 0.02;
    this.pos = g.pos0.slice();
    this.tension = new Float32Array(g.springCount);
    this.lambda = new Float32Array(g.springCount);
    this.edgeSumW = new Float32Array(g.springCount);
    this.edgeAlphaT = new Float32Array(g.springCount);
    const ringIdx: number[] = [];
    const dt2 = this.dt * this.dt;
    for (let e = 0; e < g.springCount; e++) {
      this.edgeSumW[e] = g.invMass[g.springA[e]] + g.invMass[g.springB[e]];
      this.edgeAlphaT[e] = (1 / g.springEA[e]) / dt2;
      if (g.springKind[e] === 1) ringIdx.push(e);
    }
    this.ringSpringIdx = Int32Array.from(ringIdx);
  }

  reset(): void {
    this.pos.set(this.g.pos0);
    this.tension.fill(0);
    this.lambda.fill(0);
    this.resistanceN = 0;
    this.round = 0;
    this.lastResidual = 1;
  }

  setCondition(cond: ConditionLike): void {
    this.cond = cond;
  }
  setTuning(t: Tuning): void {
    this.tuning = t;
  }

  /** 执行一轮松弛 */
  iterate(): void {
    const g = this.g;
    const dt2 = this.dt * this.dt;
    const pos = this.pos;
    const invMass = g.invMass;
    const mass = g.mass;
    const cdA = g.cdA;
    const kind = g.nodeKind;
    const extraFY = g.extraFY;
    const tun = this.tuning;
    const matRho = MATERIAL_DENSITY[g.gear.material] ?? 953;
    const netGravAcc = GRAVITY * (WATER_DENSITY / matRho - 1);

    const flow = resolveFlow(this.cond);
    // 稳态平衡：结点相对水速度 ≈ 0，水阻直接以来流动量加载
    const qDrag = 0.5 * WATER_DENSITY * flow.speed * flow.speed;

    this.lambda.fill(0);
    let resistX = 0;
    const maxMove = this.maxMove;
    const moveScale = this.gain * dt2;

    // ---------- 力 → 受控位移 ----------
    for (let p = 0; p < g.count; p++) {
      if (invMass[p] === 0) continue; // 固定锚点（网板/船挂点）
      const p3 = p * 3;
      const m = mass[p] || 1e-6;
      let ax = 0;
      let ay = 0;
      let az = 0;

      if (kind[p] === NODE_BOARD) {
        continue; // 网板固定，水动力在报告中解析计入
      }
      // 水流阻力（稳态：F = CdA·q·方向）
      const cd = cdA[p] * tun.dragScale;
      const fMag = qDrag * cd;
      ax += (fMag * flow.x / (flow.speed || 1e-6)) / m;
      az += (fMag * flow.z / (flow.speed || 1e-6)) / m;
      resistX += fMag * (flow.x / (flow.speed || 1e-6));
      // 自身水中重力/浮力
      if (kind[p] === NODE_NET) ay += netGravAcc;
      // 浮子升力 / 配重重力
      if (extraFY[p] !== 0) {
        ay += (extraFY[p] * (extraFY[p] > 0 ? tun.floatScale : tun.ballastScale)) / m;
      }

      // 受控位移 + 单轮限幅
      let dx = ax * moveScale;
      let dy = ay * moveScale;
      let dz = az * moveScale;
      const dm = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dm > maxMove) {
        const s = maxMove / dm;
        dx *= s; dy *= s; dz *= s;
      }
      pos[p3] += dx;
      pos[p3 + 1] += dy;
      pos[p3 + 2] += dz;
    }

    // ---------- XPBD 约束投影 ----------
    const { springA: eA, springB: eB, springRest: eRest, springCount: sc } = g;
    const lam = this.lambda;
    for (let it = 0; it < this.iterations; it++) {
      const forward = (it & 1) === 0;
      for (let ei = 0; ei < sc; ei++) {
        const e = forward ? ei : sc - 1 - ei;
        this.solveConstraint(e);
      }
    }
    // 口纲环额外加强投影（测量面，保证环长严格）
    for (let k = 0; k < 3; k++) {
      for (const e of this.ringSpringIdx) this.solveConstraint(e);
    }
    // 口纲环平均残差（廉价监控）
    let ringRes = 0;
    for (const e of this.ringSpringIdx) {
      const a = eA[e];
      const b = eB[e];
      const len = Math.hypot(
        pos[b * 3] - pos[a * 3],
        pos[b * 3 + 1] - pos[a * 3 + 1],
        pos[b * 3 + 2] - pos[a * 3 + 2],
      );
      ringRes += Math.abs(len - eRest[e]) / eRest[e];
    }
    this.lastResidual = ringRes / Math.max(1, this.ringSpringIdx.length);

    // ---------- 张力平滑 ----------
    const ten = this.tension;
    let meshMaxT = 0;
    for (let e = 0; e < sc; e++) {
      const tInst = Math.abs(lam[e]) / dt2;
      const tv = ten[e] + (tInst - ten[e]) * 0.15;
      ten[e] = tv;
      if (g.springKind[e] === 0 && tv > meshMaxT) meshMaxT = tv;
    }
    const meshTarget = Math.max(60, meshMaxT * 0.9);
    this.meshTensionRefN += (meshTarget - this.meshTensionRefN) * 0.05;

    this.resistanceN += (Math.abs(resistX) - this.resistanceN) * 0.1;
    this.round++;
  }

  /** 单条 XPBD 距离约束求解（位置修正 + 乘子累积） */
  private solveConstraint(e: number): void {
    const g = this.g;
    const pos = this.pos;
    const lam = this.lambda;
    const a = g.springA[e];
    const b = g.springB[e];
    const wa = g.invMass[a];
    const wb = g.invMass[b];
    if (wa === 0 && wb === 0) return;
    const a3 = a * 3;
    const b3 = b * 3;
    const dx = pos[b3] - pos[a3];
    const dy = pos[b3 + 1] - pos[a3 + 1];
    const dz = pos[b3 + 2] - pos[a3 + 2];
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-6) return;
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;
    const C = len - g.springRest[e];
    const alphaT = this.edgeAlphaT[e];
    const denom = this.edgeSumW[e] + alphaT;
    const dLam = (-C - alphaT * lam[e]) / denom;
    lam[e] = lam[e] + dLam;
    pos[a3] -= wa * dLam * nx;
    pos[a3 + 1] -= wa * dLam * ny;
    pos[a3 + 2] -= wa * dLam * nz;
    pos[b3] += wb * dLam * nx;
    pos[b3 + 1] += wb * dLam * ny;
    pos[b3 + 2] += wb * dLam * nz;
  }

  /** 连续松弛到指定轮数（或残差收敛） */
  settle(rounds: number, onRound?: (r: number, total: number, residual: number) => void): void {
    for (let i = 0; i < rounds; i++) {
      this.iterate();
      onRound?.(i + 1, rounds, this.lastResidual);
    }
  }

  /**
   * 纯约束抛光：不再施加外力，仅做若干轮 XPBD 投影，
   * 把松弛过程中累积的约束残差（尤其口纲环拉伸）收敛到近零，
   * 得到几何严格满足定长的最终网形（用于稳态测量/导出/展示）。
   */
  polish(sweeps: number, ringExtra = 6): void {
    const sc = this.g.springCount;
    for (let it = 0; it < sweeps; it++) {
      const forward = (it & 1) === 0;
      for (let ei = 0; ei < sc; ei++) {
        this.solveConstraint(forward ? ei : sc - 1 - ei);
      }
      for (let k = 0; k < ringExtra; k++) {
        for (const e of this.ringSpringIdx) this.solveConstraint(e);
      }
    }
    // 更新张力平滑读数
    const dt2 = this.dt * this.dt;
    const ten = this.tension;
    for (let e = 0; e < sc; e++) {
      const tInst = Math.abs(this.lambda[e]) / dt2;
      ten[e] = ten[e] + (tInst - ten[e]) * 0.3;
    }
    let ringRes = 0;
    const pos = this.pos;
    const eA = this.g.springA;
    const eB = this.g.springB;
    const eRest = this.g.springRest;
    for (const e of this.ringSpringIdx) {
      const a = eA[e];
      const b = eB[e];
      const len = Math.hypot(pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]);
      ringRes += Math.abs(len - eRest[e]) / eRest[e];
    }
    this.lastResidual = ringRes / Math.max(1, this.ringSpringIdx.length);
  }

  getMetrics(): MouthMetrics {
    return measureMouth(this.g, this.pos, this.tension, this.resistanceN);
  }
}
