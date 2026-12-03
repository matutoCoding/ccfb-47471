// ============================================================
// 网形自动测量：网口高度/宽度、翼端间距、扫海宽度（网板间距）、
// 阻力与网线张力统计。对应需求「网口高度宽度自动测」。
// ============================================================
import type { BuiltGear } from './gearBuilder';

export interface MouthMetrics {
  /** 网口高度 m：上纲弧段结点平均 Y − 下纲弧段平均 Y（与网位仪
   *  上/下传感器口径一致） */
  mouthHeightM: number;
  /** 网口宽度 m：首环 Z 向最大跨度 */
  mouthWidthM: number;
  /** 翼端间距 m（上翼端/下翼端取大） */
  wingspanM: number;
  /** 扫海宽度 m：两网板 Z 向间距 */
  sweepWidthM: number;
  /** 网口椭圆面积近似 m²（π/4·H·W） */
  mouthAreaM2: number;
  /** 仿真总水阻力 kN（网衣+桥链+网板，EWMA） */
  resistanceKn: number;
  /** 含曳纲水阻的估算总拖阻力 kN（由调用方叠加 warpDragKn） */
  netDragKn: number;
  /** 最大张力 N（平滑后） */
  maxTensionN: number;
  /** 平均张力 N */
  meanTensionN: number;
  /** P95 张力 N */
  p95TensionN: number;
  /** 网口中心 Y/Z */
  centerY: number;
  centerZ: number;
  /** 网板中心深度（局部 Y≈0 即网口中心深度） */
  netDepthM: number;
}

function avgY(pos: Float32Array, indices: Int32Array | number[]): number {
  let s = 0;
  for (let k = 0; k < indices.length; k++) s += pos[indices[k] * 3 + 1];
  return s / Math.max(1, indices.length);
}

export function measureMouth(
  g: BuiltGear,
  pos: Float32Array,
  tension: Float32Array,
  resistanceN: number,
): MouthMetrics {
  // 网口高度（网位仪传感器口径）：上纲中点（首环 j=0，u=0 顶）与
  // 下纲中点（首环 j≈R/2，u≈0.5 底）的竖直间距。
  const topMid = g.mouthRing[0];
  const bottomMid = g.mouthRing[Math.floor(g.mouthRing.length / 2)];
  const hCenter = pos[topMid * 3 + 1] - pos[bottomMid * 3 + 1];
  // 弧段平均口径作为稳健参照（变形严重时不致失真）
  const yTop = avgY(pos, g.topEdge);
  const yBottom = avgY(pos, g.bottomEdge);
  const hRopeMean = yTop - yBottom;
  const mouthHeight = Math.max(0.1, Math.abs(hCenter) > 0.5 * hRopeMean ? hCenter : hRopeMean);

  // 网口宽度：首环 Z 跨度（兼用 Y 跨度做健全性参考）
  let zMax = -Infinity;
  let zMin = Infinity;
  let yMax = -Infinity;
  let yMin = Infinity;
  for (let k = 0; k < g.mouthRing.length; k++) {
    const p = g.mouthRing[k];
    const y = pos[p * 3 + 1];
    const z = pos[p * 3 + 2];
    if (z > zMax) zMax = z;
    if (z < zMin) zMin = z;
    if (y > yMax) yMax = y;
    if (y < yMin) yMin = y;
  }
  const mouthWidth = zMax - zMin;

  // 翼端间距
  const z = (p: number): number => pos[p * 3 + 2];
  const wingUpper = Math.abs(z(g.wingTips.ruwt) - z(g.wingTips.luwt));
  const wingLower = Math.abs(z(g.wingTips.rlwt) - z(g.wingTips.llwt));
  const wingspan = Math.max(wingUpper, wingLower);

  // 扫海宽度 = 两网板间距
  const sweepWidth = Math.abs(z(g.boardR) - z(g.boardL));

  // 张力统计（全部弹簧；网格条占绝大多数）
  let tMax = 0;
  let tSum = 0;
  const samples: number[] = [];
  for (let e = 0; e < g.springCount; e++) {
    const t = tension[e];
    tSum += t;
    if (t > tMax) tMax = t;
    if (e % 7 === 0) samples.push(t); // 抽样用于 P95，控制开销
  }
  samples.sort((a, b) => a - b);
  const p95 = samples.length ? samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] : 0;

  return {
    mouthHeightM: mouthHeight,
    mouthWidthM: mouthWidth,
    wingspanM: wingspan,
    sweepWidthM: sweepWidth,
    mouthAreaM2: (Math.PI / 4) * mouthHeight * mouthWidth,
    resistanceKn: resistanceN / 1000,
    netDragKn: resistanceN / 1000,
    maxTensionN: tMax,
    meanTensionN: tSum / Math.max(1, g.springCount),
    p95TensionN: p95,
    centerY: (yMax + yMin) / 2,
    centerZ: (zMax + zMin) / 2,
    netDepthM: g.netDepthM,
  };
}
