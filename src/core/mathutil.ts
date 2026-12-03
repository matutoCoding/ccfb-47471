// ============================================================
// 基础数学 / 物理常量 / 确定性随机
// ============================================================

export const GRAVITY = 9.81;            // m/s^2
export const WATER_DENSITY = 1025;      // kg/m^3 海水
export const KNOT_TO_MS = 0.514444;     // 1 节 = 0.514444 m/s
export const MS_TO_KNOT = 1 / KNOT_TO_MS;

export const deg2rad = (d: number): number => (d * Math.PI) / 180;
export const rad2deg = (r: number): number => (r * 180) / Math.PI;
export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 帧无关指数平滑系数：rate 越大跟随越快 */
export const smoothFactor = (dt: number, rate: number): number => 1 - Math.exp(-rate * dt);

/** 确定性伪随机（mulberry32）—— 保证种子数据/标定可复现 */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 可复现的高斯噪声（Box-Muller，使用给定 rng） */
export function gaussian(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ---------- 轻量向量（热路径外使用；求解器热路径用扁平 Float32Array） ----------
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const v3add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const v3sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const v3scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const v3dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const v3len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const v3norm = (a: Vec3): Vec3 => {
  const l = v3len(a) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
export const v3cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

/** 材料密度 kg/m^3（用于网线/配重的水中有效重量） */
export const MATERIAL_DENSITY: Record<string, number> = {
  PE: 953,    // 聚乙烯（略浮）
  PA: 1140,   // 锦纶（沉水）
  PET: 1380,  // 聚酯
};
/** 配重材料密度（铅 / 钢链） */
export const BALLAST_DENSITY = 11340; // 铅
export const STEEL_DENSITY = 7850;

/** 水中有效重力系数：g * (1 - rho_water/rho_material)；PE 为负（浮力） */
export function submergedGravityAccel(materialDensity: number): number {
  return GRAVITY * (1 - WATER_DENSITY / materialDensity);
}

export function formatNumber(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

/** 张力 → 颜色（蓝→青→绿→黄→红），t 为归一化 0..1 */
export function tensionColor(t: number): [number, number, number] {
  const x = clamp(t, 0, 1);
  // 5 段色标
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [0.16, 0.42, 0.95]], // 深蓝（松弛）
    [0.25, [0.10, 0.80, 0.85]], // 青
    [0.5, [0.25, 0.85, 0.35]],  // 绿
    [0.75, [1.0, 0.82, 0.15]],  // 黄
    [1.0, [0.95, 0.20, 0.18]],  // 红（高张力）
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (x <= t1) {
      const k = (x - t0) / (t1 - t0);
      return [lerp(c0[0], c1[0], k), lerp(c0[1], c1[1], k), lerp(c0[2], c1[2], k)];
    }
  }
  return stops[stops.length - 1][1];
}

/** 网片角色 → 基础色（按面板着色模式） */
export function panelRoleColor(role: string): [number, number, number] {
  switch (role) {
    case 'top': return [0.30, 0.62, 0.98];
    case 'bottom': return [0.85, 0.55, 0.25];
    case 'sideL': return [0.35, 0.80, 0.70];
    case 'sideR': return [0.35, 0.80, 0.70];
    case 'wingL': return [0.55, 0.45, 0.95];
    case 'wingR': return [0.55, 0.45, 0.95];
    case 'codend': return [0.95, 0.45, 0.55];
    default: return [0.7, 0.85, 0.95];
  }
}
