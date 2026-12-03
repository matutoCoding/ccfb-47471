// ============================================================
// Canvas2D 回退渲染器（无 WebGPU 环境时使用）：
// 相机投影 + 按颜色量化分桶的 Path2D 批量描边，保证 12 万边可用。
// ============================================================
import type { BuiltGear } from '../net/gearBuilder';
import { OrbitCamera } from './camera';
import { writeEdgeColor, colorKey, rgbCss } from './colors';
import type { ColorMode } from '../core/types';

export interface RenderScene {
  gear: BuiltGear;
  pos: Float32Array;
  tension: Float32Array;
  tensionRef: number;
  colorMode: ColorMode;
  cam: OrbitCamera;
  time: number;
}

interface Bucket { path: Path2D; color: string }

export class Canvas2dRenderer {
  readonly backend = 'canvas2d' as const;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private dpr = 1;
  private cssW = 1;
  private cssH = 1;
  private resizeObs: ResizeObserver | null = null;

  async init(canvas: HTMLCanvasElement): Promise<boolean> {
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      this.canvas = canvas;
      this.ctx = ctx;
      this.resize();
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(canvas);
      return true;
    } catch {
      return false;
    }
  }

  resize(): void {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(1, rect.width);
    this.cssH = Math.max(1, rect.height);
    this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = Math.round(this.cssW * this.dpr);
    const h = Math.round(this.cssH * this.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(scene: RenderScene): void {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) return;
    if (this.canvas.width !== Math.round(this.cssW * this.dpr)) this.resize();
    const { cssW: w, cssH: h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 水下背景渐变
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.32, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    bg.addColorStop(0, '#0a3a63');
    bg.addColorStop(0.55, '#06223f');
    bg.addColorStop(1, '#03101f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const { gear: g, pos, tension, tensionRef, colorMode, cam } = scene;
    const vp = cam.viewProj(w / h);
    const scratch = new Float32Array(3);
    const buckets = new Map<number, Bucket>();
    const getBucket = (key: number, r: number, gg: number, b: number): Bucket => {
      let bu = buckets.get(key);
      if (!bu) { bu = { path: new Path2D(), color: rgbCss(r, gg, b) }; buckets.set(key, bu); }
      return bu;
    };

    const addSegment = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, gg: number, b: number): void => {
      const pa = cam.project({ x: ax, y: ay, z: az }, w, h, vp);
      const pb = cam.project({ x: bx, y: by, z: bz }, w, h, vp);
      if (!pa.visible || !pb.visible) return;
      const key = colorKey(r, gg, b);
      const bu = getBucket(key, r, gg, b);
      bu.path.moveTo(pa.x, pa.y);
      bu.path.lineTo(pb.x, pb.y);
    };

    // 网格
    const sy = g.seabedY;
    const gridC: [number, number, number] = [0.07, 0.24, 0.4];
    for (let z = -90; z <= 90; z += 10) addSegment(-60, sy, z, g.gear.netLengthM + 60, sy, z, ...gridC);
    for (let x = -60; x <= g.gear.netLengthM + 60; x += 10) addSegment(x, sy, -90, x, sy, 90, ...gridC);

    // 约束边
    for (let e = 0; e < g.springCount; e++) {
      const a = g.springA[e];
      const bIdx = g.springB[e];
      const a3 = a * 3, b3 = bIdx * 3;
      const kind = g.springKind[e];
      let r: number, gg: number, bb: number;
      if (kind === 4) { r = 0.72; gg = 0.82; bb = 0.95; }
      else if (kind === 3) { r = 0.95; gg = 0.78; bb = 0.45; }
      else {
        const yAvg = (pos[a3 + 1] + pos[b3 + 1]) * 0.5;
        writeEdgeColor(scratch, 0, colorMode, g.springRole[e], tension[e], tensionRef, yAvg);
        r = scratch[0]; gg = scratch[1]; bb = scratch[2];
      }
      addSegment(pos[a3], pos[a3 + 1], pos[a3 + 2], pos[b3], pos[b3 + 1], pos[b3 + 2], r, gg, bb);
    }

    // 网板盒
    const boardBox = (pIdx: number, c: [number, number, number]): void => {
      const px = pos[pIdx * 3], py = pos[pIdx * 3 + 1], pz = pos[pIdx * 3 + 2];
      const s = Math.sqrt(g.board.areaM2);
      const hx = s * 0.62, hy = s * 0.52, hz = 0.12;
      const C: number[][] = [
        [px - hx, py - hy, pz - hz], [px + hx, py - hy, pz - hz], [px + hx, py + hy, pz - hz], [px - hx, py + hy, pz - hz],
        [px - hx, py - hy, pz + hz], [px + hx, py - hy, pz + hz], [px + hx, py + hy, pz + hz], [px - hx, py + hy, pz + hz],
      ];
      const edges: Array<[number, number]> = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      for (const [i, j] of edges) addSegment(C[i][0], C[i][1], C[i][2], C[j][0], C[j][1], C[j][2], c[0], c[1], c[2]);
    };
    boardBox(g.boardR, [1, 0.62, 0.25]);
    boardBox(g.boardL, [1, 0.62, 0.25]);

    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (const bu of buckets.values()) {
      ctx.strokeStyle = bu.color;
      ctx.globalAlpha = 0.92;
      ctx.stroke(bu.path);
    }
    ctx.globalAlpha = 1;

    // 雾感叠加（远处暗化：用径向/线性遮罩较贵，这里给四角轻暗角）
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(2,10,22,0.5)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }

  dispose(): void {
    this.resizeObs?.disconnect();
  }
}
