// ============================================================
// 网线边着色：张力色标（对数归一）/ 网片角色色 / 深度色
// 热路径直接写入顶点数组，避免每边分配对象。
// ============================================================
import { tensionColor, panelRoleColor, clamp, lerp } from '../core/mathutil';
import { CODE_ROLES } from '../net/gearBuilder';
import type { ColorMode } from '../core/types';

/**
 * 计算一条约束边的 RGB（0..1）并写入 out[off..off+2]。
 * @param yAvg 边两端平均世界 Y（深度模式用）
 */
export function writeEdgeColor(
  out: Float32Array,
  off: number,
  mode: ColorMode,
  roleCode: number,
  tensionN: number,
  tensionRef: number,
  yAvg: number,
): void {
  let r = 0.45, g = 0.75, b = 0.95;
  if (mode === 'tension') {
    const ref = Math.max(50, tensionRef);
    const t = clamp(Math.log1p(Math.max(0, tensionN)) / Math.log1p(ref), 0, 1);
    const c = tensionColor(t);
    r = c[0]; g = c[1]; b = c[2];
  } else if (mode === 'panel') {
    const role = CODE_ROLES[roleCode] ?? 'top';
    const c = panelRoleColor(role);
    r = c[0]; g = c[1]; b = c[2];
  } else {
    // 深度：越深越暗蓝，越浅越亮青
    const t = clamp((yAvg + 26) / 52, 0, 1);
    r = lerp(0.03, 0.35, t);
    g = lerp(0.16, 0.72, t);
    b = lerp(0.34, 0.95, t);
  }
  out[off] = r;
  out[off + 1] = g;
  out[off + 2] = b;
}

/** 量化为 CSS rgb 字符串（Canvas2D 分桶用） */
export function rgbCss(r: number, g: number, b: number): string {
  return `rgb(${Math.round(clamp(r, 0, 1) * 255)},${Math.round(clamp(g, 0, 1) * 255)},${Math.round(clamp(b, 0, 1) * 255)})`;
}

/** 颜色量化 key（通道 4bit，用于 Canvas2D 路径分桶） */
export function colorKey(r: number, g: number, b: number): number {
  return (Math.round(clamp(r, 0, 1) * 15) << 8) | (Math.round(clamp(g, 0, 1) * 15) << 4) | Math.round(clamp(b, 0, 1) * 15);
}
