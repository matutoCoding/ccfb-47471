// ============================================================
// 轻量 Canvas 图表：多序列折线（实测/仿真/容差带）与分组柱状图
// ============================================================

export interface LineSeries {
  name: string;
  color: string;
  points: Array<[number, number]>; // [x, y]
  width?: number;
  dash?: number[];
  dots?: boolean;
  fill?: boolean;
}

export interface LineChartOpts {
  xLabel?: string;
  yLabel?: string;
  yMin?: number;
  yMax?: number;
  /** 容差带：围绕 reference 序列 ±tolPct 画浅色带（如 ±10%） */
  tolerance?: { refIndex: number; pct: number };
  legend?: boolean;
  height?: number;
  xTickCount?: number;
  yTickCount?: number;
  unit?: string;
}

function setupCanvas(canvas: HTMLCanvasElement, heightCss: number): { ctx: CanvasRenderingContext2D; w: number; h: number } {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 600;
  const h = heightCss || canvas.clientHeight || 260;
  canvas.style.height = `${h}px`;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

const GRID = 'rgba(120,170,220,0.14)';
const AXIS = 'rgba(150,190,230,0.5)';
const TEXT = '#9fc3e8';

export function drawLineChart(canvas: HTMLCanvasElement, series: LineSeries[], opts: LineChartOpts = {}): void {
  const { ctx, w, h } = setupCanvas(canvas, opts.height ?? 280);
  ctx.clearRect(0, 0, w, h);
  const padL = 52, padR = 16, padT = 16, padB = 34;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const s of series) for (const [x, y] of s.points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
  }
  if (!isFinite(xMin)) return;
  if (xMax === xMin) { xMax += 1; xMin -= 1; }
  if (opts.yMin !== undefined) yMin = opts.yMin;
  if (opts.yMax !== undefined) yMax = opts.yMax;
  if (yMax === yMin) { yMax += 1; yMin -= 1; }
  const yPad = (yMax - yMin) * 0.12;
  if (opts.yMin === undefined) yMin -= yPad;
  if (opts.yMax === undefined) yMax += yPad;

  const X = (x: number): number => padL + ((x - xMin) / (xMax - xMin)) * pw;
  const Y = (y: number): number => padT + ph - ((y - yMin) / (yMax - yMin)) * ph;

  // 网格 + Y 刻度
  const yTicks = opts.yTickCount ?? 5;
  ctx.font = '11px ui-sans-serif, system-ui';
  ctx.fillStyle = TEXT;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= yTicks; i++) {
    const yv = yMin + ((yMax - yMin) * i) / yTicks;
    const yy = Y(yv);
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(padL + pw, yy); ctx.stroke();
    ctx.fillText(yv.toFixed(Math.abs(yMax - yMin) < 6 ? 1 : 0), padL - 8, yy);
  }
  // X 刻度
  const xTicks = opts.xTickCount ?? 8;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i <= xTicks; i++) {
    const xv = xMin + ((xMax - xMin) * i) / xTicks;
    const xx = X(xv);
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, padT + ph); ctx.stroke();
    ctx.fillText(xv.toFixed(0), xx, padT + ph + 8);
  }
  // 轴线
  ctx.strokeStyle = AXIS;
  ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + ph); ctx.lineTo(padL + pw, padT + ph); ctx.stroke();

  // 容差带
  if (opts.tolerance) {
    const ref = series[opts.tolerance.refIndex];
    if (ref) {
      ctx.beginPath();
      ref.points.forEach(([x, y], i) => { const yy = Y(y * (1 + opts.tolerance!.pct / 100)); i === 0 ? ctx.moveTo(X(x), yy) : ctx.lineTo(X(x), yy); });
      for (let i = ref.points.length - 1; i >= 0; i--) { const [x, y] = ref.points[i]; ctx.lineTo(X(x), Y(y * (1 - opts.tolerance!.pct / 100))); }
      ctx.closePath();
      ctx.fillStyle = 'rgba(52,211,153,0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(52,211,153,0.5)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      for (const sign of [1, -1]) {
        ctx.beginPath();
        ref.points.forEach(([x, y], i) => { const yy = Y(y * (1 + (sign * opts.tolerance!.pct) / 100)); i === 0 ? ctx.moveTo(X(x), yy) : ctx.lineTo(X(x), yy); });
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }

  // 序列
  for (const s of series) {
    if (s.fill && s.points.length > 1) {
      ctx.beginPath();
      s.points.forEach(([x, y], i) => { i === 0 ? ctx.moveTo(X(x), Y(y)) : ctx.lineTo(X(x), Y(y)); });
      ctx.lineTo(X(s.points[s.points.length - 1][0]), padT + ph);
      ctx.lineTo(X(s.points[0][0]), padT + ph);
      ctx.closePath();
      ctx.fillStyle = s.color + '22';
      ctx.fill();
    }
    ctx.beginPath();
    s.points.forEach(([x, y], i) => { i === 0 ? ctx.moveTo(X(x), Y(y)) : ctx.lineTo(X(x), Y(y)); });
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width ?? 2;
    ctx.setLineDash(s.dash ?? []);
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.dots) {
      for (const [x, y] of s.points) {
        ctx.beginPath();
        ctx.arc(X(x), Y(y), 3, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.strokeStyle = '#06223a';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }

  // 轴标题
  ctx.fillStyle = TEXT;
  ctx.font = '12px ui-sans-serif, system-ui';
  if (opts.xLabel) { ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(opts.xLabel, padL + pw, h - 2); }
  if (opts.yLabel) {
    ctx.save();
    ctx.translate(14, padT + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.yLabel, 0, 0);
    ctx.restore();
  }

  // 图例
  if (opts.legend !== false) {
    let lx = padL + 8;
    ctx.font = '12px ui-sans-serif, system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const s of series) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(lx, padT + 8); ctx.lineTo(lx + 18, padT + 8); ctx.stroke();
      ctx.fillStyle = '#cfe6ff';
      ctx.fillText(s.name, lx + 24, padT + 8);
      lx += ctx.measureText(s.name).width + 44;
    }
  }
}

export interface BarGroup { label: string; values: number[]; }
export interface BarSeries { name: string; color: string; }

export function drawBarChart(
  canvas: HTMLCanvasElement,
  groups: BarGroup[],
  series: BarSeries[],
  opts: { yLabel?: string; height?: number; unit?: string } = {},
): void {
  const { ctx, w, h } = setupCanvas(canvas, opts.height ?? 260);
  ctx.clearRect(0, 0, w, h);
  const padL = 52, padR = 16, padT = 18, padB = 40;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  let yMax = 0;
  for (const g of groups) for (const v of g.values) yMax = Math.max(yMax, v);
  yMax *= 1.15;
  const Y = (y: number): number => padT + ph - (y / yMax) * ph;
  ctx.font = '11px ui-sans-serif, system-ui';
  ctx.fillStyle = TEXT;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 5; i++) {
    const yv = (yMax * i) / 5;
    const yy = Y(yv);
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(padL + pw, yy); ctx.stroke();
    ctx.fillText(yv.toFixed(yMax < 20 ? 1 : 0), padL - 8, yy);
  }
  const groupW = pw / groups.length;
  const barW = Math.min(26, (groupW - 16) / Math.max(1, series.length));
  groups.forEach((g, gi) => {
    const cx = padL + groupW * gi + groupW / 2;
    const totalW = barW * series.length + 4 * (series.length - 1);
    let x0 = cx - totalW / 2;
    g.values.forEach((v, si) => {
      const bx = x0 + si * (barW + 4);
      const by = Y(v);
      ctx.fillStyle = series[si]?.color ?? '#4aa8ff';
      const r = 3;
      ctx.beginPath();
      ctx.roundRect(bx, by, barW, padT + ph - by, [r, r, 0, 0]);
      ctx.fill();
      ctx.fillStyle = '#dceeff';
      ctx.font = '10px ui-sans-serif, system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(v.toFixed(v < 20 ? 1 : 0), bx + barW / 2, by - 3);
    });
    ctx.fillStyle = TEXT;
    ctx.font = '12px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(g.label, cx, padT + ph + 10);
  });
  // 图例
  let lx = padL + 8;
  ctx.font = '12px ui-sans-serif, system-ui';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  series.forEach((s) => {
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, padT - 6, 12, 12);
    ctx.fillStyle = '#cfe6ff';
    ctx.fillText(s.name, lx + 16, padT);
    lx += ctx.measureText(s.name).width + 40;
  });
  if (opts.yLabel) {
    ctx.save();
    ctx.translate(14, padT + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = TEXT;
    ctx.font = '12px ui-sans-serif, system-ui';
    ctx.fillText(opts.yLabel, 0, 0);
    ctx.restore();
  }
}
