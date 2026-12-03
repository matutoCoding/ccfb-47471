// ============================================================
// 网衣质点-弹簧求解器（自研，无第三方物理库）
//
// 积分结构：Verlet 位置递推（速度隐式 = (x_t - x_{t-1})/dt，带阻尼）
//           → XPBD 距离约束迭代（合规度 α=1/EA，乘子 λ 用于张力估算）。
// 水动力：每个质点按 Cd·A 施加二次阻力 F = -½ρ·CdA·|v-u|·(v-u)，
//         来流 u 由船速 + 海流合成；网板为运动学固定锚点，其水阻/升力
//         由 rigging.boardHydro 解析计入报告。
// 热路径全部使用扁平 TypedArray，避免 GC；该结构在 6 万结点 / 12 万约束、
// 质量悬殊（配重结点 ~15kg vs 网目结点 ~0.08kg）下长期稳定。
// ============================================================
import {
  GRAVITY,
  WATER_DENSITY,
  STEEL_DENSITY,
  MATERIAL_DENSITY,
  clamp,
} from '../core/mathutil';
import type { ConditionLike, Tuning } from '../core/types';
import {
  NODE_BOARD,
  NODE_NET,
  NODE_BRIDLE,
  SPR_WARP,
  type BuiltGear,
} from './gearBuilder';
import { boardCd, boardCl, boardHydro, resolveFlow } from './rigging';
import { measureMouth, type MouthMetrics } from './measure';

export interface SimStepOptions {
  dt?: number;
  iterations?: number;
  /** Verlet 速度项阻尼（每步保留比例，0.98~0.995） */
  verletDamping?: number;
}

export class NetSim {
  readonly g: BuiltGear;
  /** 当前位置 x_t（约束求解后） */
  readonly pos: Float32Array;
  /** 上一步位置 x_{t-1}（Verlet 隐式速度用；每步推进时把 x_t 存入） */
  readonly prev: Float32Array;
  /** 兼容外部读取的速度数组（每步末由位置差刷新） */
  readonly vel: Float32Array;
  private readonly lambda: Float32Array;
  /** 每条弹簧的平滑张力估计 N（用于颜色与报告；XPBD λ/dt²，悬挂链标定≈0.99） */
  readonly tension: Float32Array;
  /** 网衣网格条张力色标参考（平滑跟踪网格最大张力） */
  meshTensionRefN = 500;
  tuning: Tuning;
  cond: ConditionLike;
  dt: number;
  iterations: number;
  verletDamping: number;
  time = 0;
  /** 平滑后的总网衣水阻力 N（沿 +X，水对网具质点） */
  resistanceN = 0;

  constructor(
    g: BuiltGear,
    cond: ConditionLike,
    tuning: Tuning,
    opts: SimStepOptions = {},
  ) {
    this.g = g;
    this.cond = cond;
    this.tuning = tuning;
    this.dt = opts.dt ?? 1 / 60;
    this.iterations = opts.iterations ?? 5;
    this.verletDamping = opts.verletDamping ?? 0.992;
    this.pos = g.pos0.slice();
    this.prev = g.pos0.slice(); // 初始静止：x_{-1}=x_0
    this.vel = new Float32Array(g.count * 3);
    this.lambda = new Float32Array(g.springCount);
    this.tension = new Float32Array(g.springCount);
    this.edgeSumW = new Float32Array(g.springCount);
    this.edgeAlphaT = new Float32Array(g.springCount);
    const dt2 = this.dt * this.dt;
    for (let e = 0; e < g.springCount; e++) {
      this.edgeSumW[e] = g.invMass[g.springA[e]] + g.invMass[g.springB[e]];
      this.edgeAlphaT[e] = (1 / g.springEA[e]) / dt2;
    }
  }

  private readonly edgeSumW: Float32Array;
  private readonly edgeAlphaT: Float32Array;

  reset(): void {
    this.pos.set(this.g.pos0);
    this.prev.set(this.g.pos0);
    this.vel.fill(0);
    this.lambda.fill(0);
    this.tension.fill(0);
    this.resistanceN = 0;
    this.time = 0;
  }

  setCondition(cond: ConditionLike): void {
    this.cond = cond;
  }

  setTuning(t: Tuning): void {
    this.tuning = t;
  }

  /** 推进一个固定步长 */
  step(): void {
    const g = this.g;
    const dt = this.dt;
    const dt2 = dt * dt;
    const pos = this.pos;
    const prev = this.prev;
    const vel = this.vel;
    const invMass = g.invMass;
    const mass = g.mass;
    const cdA = g.cdA;
    const kind = g.nodeKind;
    const extraFY = g.extraFY;
    const tun = this.tuning;
    const matRho = MATERIAL_DENSITY[g.gear.material] ?? 953;
    // +Y 向上：水中有效重力加速度 = g·(ρ水/ρ材料 − 1)
    const netGravAcc = GRAVITY * (WATER_DENSITY / matRho - 1);
    const steelGravAcc = GRAVITY * (WATER_DENSITY / STEEL_DENSITY - 1);

    const flow = resolveFlow(this.cond);
    const fx0 = flow.x;
    const fz0 = flow.z;
    const flowSpeed = flow.speed || 1e-6;
    const bCl = boardCl(g.board);
    const bCd = boardCd(g.board);
    const boardArea = g.board.areaM2;

    this.lambda.fill(0);
    const vDamp = this.verletDamping;
    const rho = WATER_DENSITY;
    let resistX = 0;

    // ---------- 1) Verlet 预测：由隐式速度求力与加速度，推进位置 ----------
    for (let p = 0; p < g.count; p++) {
      const p3 = p * 3;
      if (invMass[p] === 0) {
        // 固定锚点（船挂点/网板）：位置与 prev 保持
        prev[p3] = pos[p3];
        prev[p3 + 1] = pos[p3 + 1];
        prev[p3 + 2] = pos[p3 + 2];
        vel[p3] = 0; vel[p3 + 1] = 0; vel[p3 + 2] = 0;
        continue;
      }
      const px = pos[p3];
      const py = pos[p3 + 1];
      const pz = pos[p3 + 2];
      // Verlet 隐式速度
      const vx = (px - prev[p3]) / dt;
      const vy = (py - prev[p3 + 1]) / dt;
      const vz = (pz - prev[p3 + 2]) / dt;

      const rx = vx - fx0;
      const ry = vy;
      const rz = vz - fz0;
      const rs = Math.sqrt(rx * rx + ry * ry + rz * rz);
      const m = mass[p] || 1e-6;

      let ax = 0;
      let ay = 0;
      let az = 0;

      if (kind[p] === NODE_BOARD) {
        // 网板为固定锚点，理论上不会进入；保留力计算以备将来动态化
        const dragK = 0.5 * rho * bCd * boardArea * tun.boardDragScale;
        const fd = dragK * rs;
        ax += (-fd * rx) / m;
        ay += steelGravAcc;
        az += (-fd * rz) / m;
        resistX += -fd * rx;
        const liftMag = 0.5 * rho * bCl * boardArea * tun.boardLiftScale * rs * rs;
        const pzDir = fx0 / flowSpeed;
        const sideSign = p === g.boardR ? 1 : -1;
        az += (liftMag * pzDir * sideSign) / m;
      } else {
        // 网衣结点 / 桥链结点：二次水流阻力
        const dragK = 0.5 * rho * cdA[p] * tun.dragScale;
        const fd = dragK * rs;
        const fdxForce = -fd * rx;
        const fdyForce = -fd * ry;
        const fdzForce = -fd * rz;
        ax += fdxForce / m;
        ay += fdyForce / m;
        az += fdzForce / m;
        resistX += fdxForce;
        if (kind[p] === NODE_NET) ay += netGravAcc;
        else if (kind[p] === NODE_BRIDLE) ay += steelGravAcc;
        // 浮子升力（+Y）/ 配重水中重力（−Y），按标定倍率
        if (extraFY[p] !== 0) {
          ay += (extraFY[p] * (extraFY[p] > 0 ? tun.floatScale : tun.ballastScale)) / m;
        }
      }

      // 加速度限幅，防止极端瞬态导致 Verlet 大步长
      const a2 = ax * ax + ay * ay + az * az;
      if (a2 > 4e6) {
        const s = 2000 / Math.sqrt(a2);
        ax *= s; ay *= s; az *= s;
      }

      // Verlet 递推：x_{t+1} = x_t + (x_t - x_{t-1})·damp + a·dt²
      const nx = px + (px - prev[p3]) * vDamp + ax * dt2;
      const ny = py + (py - prev[p3 + 1]) * vDamp + ay * dt2;
      const nz = pz + (pz - prev[p3 + 2]) * vDamp + az * dt2;
      // prev 推进为当前 x_t（下一步的 x_{t-1}）
      prev[p3] = px;
      prev[p3 + 1] = py;
      prev[p3 + 2] = pz;
      pos[p3] = nx;
      pos[p3 + 1] = ny;
      pos[p3 + 2] = nz;
      // 刷新速度数组（供外部/HUD）
      vel[p3] = (nx - px) / dt;
      vel[p3 + 1] = (ny - py) / dt;
      vel[p3 + 2] = (nz - pz) / dt;
    }

    // ---------- 2) XPBD 距离约束迭代 ----------
    const { springA: eA, springB: eB, springRest: eRest, springCount: sc } = g;
    const lam = this.lambda;
    const K = this.iterations;
    for (let it = 0; it < K; it++) {
      const forward = (it & 1) === 0;
      for (let ei = 0; ei < sc; ei++) {
        const e = forward ? ei : sc - 1 - ei;
        const a = eA[e];
        const b = eB[e];
        const wa = invMass[a];
        const wb = invMass[b];
        if (wa === 0 && wb === 0) continue;
        const a3 = a * 3;
        const b3 = b * 3;
        const dx = pos[b3] - pos[a3];
        const dy = pos[b3 + 1] - pos[a3 + 1];
        const dz = pos[b3 + 2] - pos[a3 + 2];
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 1e-6) continue;
        const nx = dx / len;
        const ny = dy / len;
        const nz = dz / len;
        const C = len - eRest[e];
        const alphaT = this.edgeAlphaT[e];
        const l0 = lam[e];
        const denom = this.edgeSumW[e] + alphaT;
        const dLam = (-C - alphaT * l0) / denom;
        lam[e] = l0 + dLam;
        pos[a3] -= wa * dLam * nx;
        pos[a3 + 1] -= wa * dLam * ny;
        pos[a3 + 2] -= wa * dLam * nz;
        pos[b3] += wb * dLam * nx;
        pos[b3 + 1] += wb * dLam * ny;
        pos[b3 + 2] += wb * dLam * nz;
      }
    }
    // 约束修正后刷新速度数组（位置差口径）
    for (let p = 0; p < g.count; p++) {
      if (invMass[p] === 0) continue;
      const p3 = p * 3;
      vel[p3] = (pos[p3] - prev[p3]) / dt;
      vel[p3 + 1] = (pos[p3 + 1] - prev[p3 + 1]) / dt;
      vel[p3 + 2] = (pos[p3 + 2] - prev[p3 + 2]) / dt;
    }

    // ---------- 3) 张力估计与平滑 ----------
    const ten = this.tension;
    let meshMaxT = 0;
    for (let e = 0; e < sc; e++) {
      const tInst = Math.abs(lam[e]) / dt2;
      const tv = ten[e] + (tInst - ten[e]) * 0.12;
      ten[e] = tv;
      if (g.springKind[e] === 0 && tv > meshMaxT) meshMaxT = tv;
    }
    const meshTarget = Math.max(60, meshMaxT * 0.9);
    this.meshTensionRefN += (meshTarget - this.meshTensionRefN) * 0.05;

    const rNow = Math.abs(resistX);
    this.resistanceN += (rNow - this.resistanceN) * 0.08;

    this.time += dt;
  }

  /** 当前口部/网形指标（按需计算，UI 以 ~10Hz 调用） */
  getMetrics(): MouthMetrics {
    return measureMouth(this.g, this.pos, this.tension, this.resistanceN);
  }
}

/** 曳纲自身水阻估算（2 根钢丝，报告用；求解器中曳纲为固定锚点连线） */
export function warpDragKn(cond: ConditionLike, warpDiaM = 0.022, warpCd = 1.3): number {
  const flow = resolveFlow(cond);
  const perWarp = 0.5 * WATER_DENSITY * warpCd * warpDiaM * cond.warpLengthM * flow.speed * flow.speed;
  return (2 * perWarp) / 1000;
}

/** 张力颜色归一化值 0..1（对数尺度，供渲染器/Canvas 共用） */
export function tensionNorm(tensionN: number, refN: number): number {
  const r = Math.max(50, refN);
  return clamp(Math.log1p(Math.max(0, tensionN)) / Math.log1p(r), 0, 1);
}

/** 工程口径总拖阻力 kN = 网衣/桥链仿真水阻 + 网板水阻（解析）+ 曳纲水阻（估算） */
export function totalResistanceKn(sim: NetSim): number {
  const m = sim.getMetrics();
  const bh = boardHydro(sim.g.board, sim.cond, sim.tuning);
  return m.resistanceKn + bh.dragN / 1000 + warpDragKn(sim.cond);
}

export const SPRING_KIND_WARP = SPR_WARP;
