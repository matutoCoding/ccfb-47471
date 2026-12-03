// ============================================================
// 拖曳索具几何与水动力派生量（纯函数，浏览器 / Node 校准共用）
// 局部坐标系：+X 网口→网囊（相对来流方向），+Y 向上，+Z 右舷
// ============================================================
import {
  KNOT_TO_MS,
  WATER_DENSITY,
  deg2rad,
  clamp,
} from '../core/mathutil';
import type { BoardSpec, ConditionLike, GearSpec, Tuning } from '../core/types';

export const DEFAULT_TUNING: Tuning = {
  dragScale: 1.0,
  floatScale: 1.0,
  ballastScale: 1.0,
  boardLiftScale: 1.0,
  boardDragScale: 1.0,
  mouthGeomScale: 1.0,
};

/** 船速（节）→ 相对网具的来流速度大小 m/s（拖曳诱导流沿 +X） */
export function towSpeedMs(c: ConditionLike): number {
  return c.shipSpeedKn * KNOT_TO_MS;
}

/**
 * 合成网具处的相对水流矢量（m/s，局部坐标）。
 * 拖曳诱导流 +X；海流按 currentDirDeg 分解（0°=沿 +X 增强来流）。
 */
export function resolveFlow(c: ConditionLike): { x: number; y: number; z: number; speed: number } {
  const ux = towSpeedMs(c);
  const a = deg2rad(c.currentDirDeg);
  const cx = c.currentSpeedMs * Math.cos(a);
  const cz = c.currentSpeedMs * Math.sin(a);
  const x = ux + cx;
  const z = cz;
  return { x, y: 0, z, speed: Math.hypot(x, z) };
}

/** 网口中心深度（m，水面下）；未指定时按网型/水深推算 */
export function netDepthOf(gear: GearSpec, c: ConditionLike): number {
  if (c.netDepthM && c.netDepthM > 1) return c.netDepthM;
  if (gear.kind === 'bottom') return Math.max(5, c.depthM - 2.5); // 底拖：贴底
  if (gear.kind === 'variable') return clamp(c.depthM * 0.45, 15, c.depthM - 10);
  return clamp(c.depthM * 0.55, 20, c.depthM - 12); // 中层拖网：水层中部偏下
}

/** 网板升力系数（攻角曲线：Cl ≈ Clmax·sin(2α)，工程常用近似） */
export function boardCl(board: BoardSpec, alphaDeg = board.attackAngleDeg): number {
  const a = deg2rad(clamp(alphaDeg, 1, 45));
  return board.clMax * Math.sin(2 * a);
}

/** 网板阻力系数（本体 + 诱导阻力） */
export function boardCd(board: BoardSpec, alphaDeg = board.attackAngleDeg): number {
  return board.cd + 0.35 * boardCl(board, alphaDeg);
}

export interface BoardHydro {
  flowSpeed: number;
  cl: number;
  cd: number;
  liftN: number;   // 单板横向展开力 N
  dragN: number;    // 单板纵向阻力 N
}

/** 单板水动力（含标定倍率） */
export function boardHydro(
  board: BoardSpec,
  c: ConditionLike,
  tuning: Tuning = DEFAULT_TUNING,
): BoardHydro {
  const flow = resolveFlow(c);
  const cl = boardCl(board);
  const cd = boardCd(board);
  const q = 0.5 * WATER_DENSITY * flow.speed * flow.speed;
  return {
    flowSpeed: flow.speed,
    cl,
    cd,
    liftN: q * board.areaM2 * cl * tuning.boardLiftScale,
    dragN: q * board.areaM2 * cd * tuning.boardDragScale,
  };
}

export interface RiggingLayout {
  netDepthM: number;
  /** 右/左网板初始位置（局部坐标，m） */
  boardR: { x: number; y: number; z: number };
  boardL: { x: number; y: number; z: number };
  /** 右/左船艏曳纲挂点（固定锚点，局部坐标） */
  shipR: { x: number; y: number; z: number };
  shipL: { x: number; y: number; z: number };
  /** 曳纲水平投影长度（船→板） */
  warpReachX: number;
  /** 预估两网板间距 m */
  boardSpreadM: number;
  /** 曳纲与水平面夹角（度，估算） */
  warpAngleDeg: number;
}

/**
 * 索具初始布局：由曳纲长度 / 水深 / 网板展开估算构造自洽的初始几何，
 * 求解器运行后网板与网形会在力平衡下自然调整。
 */
export function computeRiggingLayout(
  gear: GearSpec,
  board: BoardSpec,
  c: ConditionLike,
  tuning: Tuning = DEFAULT_TUNING,
): RiggingLayout {
  const dNet = netDepthOf(gear, c);
  const hydro = boardHydro(board, c, tuning);
  // 展开半宽：设计翼端半宽 + 网板外伸（升力越大外伸越多，饱和到合理范围）
  const wingHalf = gear.mouthWidthDesignM / 2;
  const liftExtra = clamp(hydro.liftN / 1800, 8, 30); // 每 1.8kN 升力外伸 1m，8~30m
  const zHalfBoard = wingHalf + liftExtra;
  const boardX = -52; // 网板在网口上游约 52m（手纲/空纲段）
  const boardY = 0;  // 与网口中心同深（局部坐标）

  // 曳纲：船挂点在水面附近（局部 +Y = dNet），两舷略分开
  const shipZ = 3.2;
  const dz = zHalfBoard - shipZ;
  const dy = dNet - boardY;
  // 由曳纲总长反解水平投影 X：L² = X² + dy² + dz²
  const Xw = Math.sqrt(Math.max(c.warpLengthM * c.warpLengthM - dy * dy - dz * dz, 100));
  const shipX = boardX - Xw; // 船在网板上游
  const warpAngle = (Math.atan2(dy, Xw) * 180) / Math.PI;

  return {
    netDepthM: dNet,
    boardR: { x: boardX, y: boardY, z: zHalfBoard },
    boardL: { x: boardX, y: boardY, z: -zHalfBoard },
    shipR: { x: shipX, y: dNet, z: shipZ },
    shipL: { x: shipX, y: dNet, z: -shipZ },
    warpReachX: Xw,
    boardSpreadM: zHalfBoard * 2,
    warpAngleDeg: warpAngle,
  };
}

/** rounded-rectangle 周长（用于网格分辨率推导） */
export function roundedRectPerimeter(a: number, b: number, r: number): number {
  // a=半高, b=半宽, r=角圆角半径
  const rr = Math.min(r, a * 0.99, b * 0.99);
  return 4 * (a + b - 2 * rr) + 2 * Math.PI * rr;
}

/**
 * 圆角矩形参数化：u ∈ [0,1) 沿周长，u=0 为顶边中点，顺时针（从 +X 看？）。
 * 返回截面内坐标 {y, z} 以及所在段信息。
 * 路径顺序（在 Y-Z 平面）：顶边中点 → 顶右 → 右边 → 底右 → 底边 → 底左 → 左边 → 顶左 → 回顶。
 */
export function roundedRectPoint(
  u: number,
  a: number,
  b: number,
  r: number,
): { y: number; z: number; seg: number } {
  const rr = Math.max(0.02, Math.min(r, a * 0.99, b * 0.99));
  const topLen = 2 * (b - rr);          // 顶直边长度（沿 z）
  const sideLen = 2 * (a - rr);         // 侧直边长度（沿 y）
  const arcLen = (Math.PI / 2) * rr;    // 每个圆角
  const total = 2 * topLen + 2 * sideLen + 4 * arcLen;
  let s = ((u % 1) + 1) % 1 * total;

  // 段定义：[长度, 类型, 起始参数]
  // 0 顶直边: y=+a, z 从 0? 我们让 u=0 在顶边中点，所以顶边分两半。
  // 简化：从顶边中点出发，z 从 0 → +(b-r)（顶右半），然后右上圆角，右直边，右下圆角，
  // 底右半（z +(b-r)→0），底左半（0→-(b-r)），左下圆角，左直边，左上圆角，顶左半（-(b-r)→0）。
  const halfTop = b - rr;
  const halfBottom = b - rr;

  // 1) 顶右半直边
  if (s < halfTop) {
    const k = s / halfTop;
    return { y: a, z: lerp2(0, b - rr, k), seg: 0 };
  }
  s -= halfTop;
  // 2) 右上圆角：圆心 (y=a-rr, z=b-rr)，角度 90°→0°
  if (s < arcLen) {
    const k = s / arcLen;
    const ang = Math.PI / 2 * (1 - k); // 从 π/2 到 0
    return { y: a - rr + rr * Math.sin(ang), z: b - rr + rr * Math.cos(ang), seg: 1 };
  }
  s -= arcLen;
  // 3) 右直边：y 从 a-rr → -(a-rr)
  if (s < sideLen) {
    const k = s / sideLen;
    return { y: lerp2(a - rr, -(a - rr), k), z: b, seg: 2 };
  }
  s -= sideLen;
  // 4) 右下圆角：圆心 (y=-(a-rr), z=b-rr)，角度 0 → -π/2
  if (s < arcLen) {
    const k = s / arcLen;
    const ang = -Math.PI / 2 * k;
    return { y: -(a - rr) + rr * Math.sin(ang), z: b - rr + rr * Math.cos(ang), seg: 3 };
  }
  s -= arcLen;
  // 5) 底右半：z 从 b-rr → 0
  if (s < halfBottom) {
    const k = s / halfBottom;
    return { y: -a, z: lerp2(b - rr, 0, k), seg: 4 };
  }
  s -= halfBottom;
  // 6) 底左半：z 从 0 → -(b-rr)
  if (s < halfBottom) {
    const k = s / halfBottom;
    return { y: -a, z: lerp2(0, -(b - rr), k), seg: 4 };
  }
  s -= halfBottom;
  // 7) 左下圆角：圆心 (y=-(a-rr), z=-(b-rr))，角度 -π/2 → -π
  if (s < arcLen) {
    const k = s / arcLen;
    const ang = -Math.PI / 2 - Math.PI / 2 * k;
    return { y: -(a - rr) + rr * Math.sin(ang), z: -(b - rr) + rr * Math.cos(ang), seg: 5 };
  }
  s -= arcLen;
  // 8) 左直边：y 从 -(a-rr) → +(a-rr)
  if (s < sideLen) {
    const k = s / sideLen;
    return { y: lerp2(-(a - rr), a - rr, k), z: -b, seg: 6 };
  }
  s -= sideLen;
  // 9) 左上圆角：圆心 (y=a-rr, z=-(b-rr))，角度 π → π/2
  if (s < arcLen) {
    const k = s / arcLen;
    const ang = Math.PI - Math.PI / 2 * k;
    return { y: a - rr + rr * Math.sin(ang), z: -(b - rr) + rr * Math.cos(ang), seg: 7 };
  }
  s -= arcLen;
  // 10) 顶左半：z 从 -(b-rr) → 0
  const k = clamp(s / halfTop, 0, 1);
  return { y: a, z: lerp2(-(b - rr), 0, k), seg: 0 };
}

function lerp2(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 网形沿程收缩剖面关键帧（t: 0 网口 → 1 网囊末端），返回半高 a / 半宽 b / 圆角 r */
export function taperProfile(
  gear: GearSpec,
  t: number,
): { a: number; b: number; r: number } {
  const H0 = gear.mouthHeightDesignM;
  const W0 = gear.mouthWidthDesignM;
  const a0 = H0 / 2;
  const b0 = W0 / 2;
  // 关键帧 [t, 半高比例, 半宽比例]
  const keys: Array<[number, number, number]> = [
    [0.0, 1.0, 1.0],    // 网口
    [0.12, 0.95, 0.92], // 袖网/翼段
    [0.45, 0.42, 0.42], // 网身中段
    [0.7, 0.30, 0.135], // 网身后段 (b≈3.5m @W0=52)
    [0.9, 0.17, 0.021], // 网囊前 (≈1.1m)
    [0.96, 0.12, 0.0135], // 网囊筒
    [1.0, 0.02, 0.004], // 网囊末端（接近收口）
  ];
  const tt = clamp(t, 0, 1);
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, ay0, by0] = keys[i];
    const [t1, ay1, by1] = keys[i + 1];
    if (tt <= t1) {
      let k = (tt - t0) / (t1 - t0);
      k = k * k * (3 - 2 * k); // smoothstep
      const a = lerp2(a0 * ay0, a0 * ay1, k);
      const b = lerp2(b0 * by0, b0 * by1, k);
      const r = Math.min(2.6, a * 0.6, b * 0.6);
      return { a: Math.max(a, 0.05), b: Math.max(b, 0.05), r: Math.max(r, 0.02) };
    }
  }
  return { a: 0.05, b: 0.05, r: 0.02 };
}
