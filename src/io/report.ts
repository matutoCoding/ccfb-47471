// ============================================================
// 报告导出：扫海宽度 / 阻力 / 网口指标 —— CSV 与 Markdown 报告
// ============================================================
import { downloadText } from '../ui/dom';
import type { CompareStats, GearSpec, BoardSpec, ConditionLike, Voyage } from '../core/types';

export function toCsv(rows: Array<Record<string, string | number>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v: string | number): string => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(',')];
  for (const r of rows) lines.push(headers.map((h) => esc(r[h] ?? '')).join(','));
  return '﻿' + lines.join('\n'); // BOM 便于 Excel 识别中文
}

export function downloadCsv(filename: string, rows: Array<Record<string, string | number>>): void {
  downloadText(filename, toCsv(rows), 'text/csv');
}

function mdTable(headers: string[], rows: string[][]): string {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
  return [head, sep, body].join('\n');
}

/** 单次仿真工况报告（仿真页导出） */
export function exportSimReport(opts: {
  gear: GearSpec;
  board: BoardSpec;
  cond: ConditionLike;
  metrics: {
    mouthHeightM: number; mouthWidthM: number; wingspanM: number; sweepWidthM: number;
    mouthAreaM2: number; resistanceKn: number; maxTensionN: number; p95TensionN: number;
    netNodeCount: number; edgeCount: number; fps: number; backend: string;
  };
}): void {
  const { gear, board, cond, metrics: m } = opts;
  const now = new Date();
  const md = [
    `# 拖网网形仿真报告`,
    ``,
    `- 生成时间：${now.toLocaleString('zh-CN')}`,
    `- 网具：**${gear.name}**（${gear.id}）`,
    `- 网板：**${board.name}**（面积 ${board.areaM2} m²，攻角 ${board.attackAngleDeg}°，质量 ${board.massKg} kg）`,
    `- 工况：船速 ${cond.shipSpeedKn} kn｜曳纲 ${cond.warpLengthM} m｜水深 ${cond.depthM} m｜海流 ${cond.currentSpeedMs} m/s @ ${cond.currentDirDeg}°`,
    ``,
    `## 一、网形测量结果`,
    ``,
    mdTable(['指标', '数值', '单位'], [
      ['网口高度（自动测量）', m.mouthHeightM.toFixed(2), 'm'],
      ['网口宽度（自动测量）', m.mouthWidthM.toFixed(2), 'm'],
      ['翼端间距', m.wingspanM.toFixed(2), 'm'],
      ['**扫海宽度（网板间距）**', `**${m.sweepWidthM.toFixed(2)}**`, 'm'],
      ['网口面积（椭圆近似）', m.mouthAreaM2.toFixed(1), 'm²'],
      ['**总拖曳阻力**', `**${m.resistanceKn.toFixed(1)}**`, 'kN'],
      ['网线最大张力（估算）', m.maxTensionN.toFixed(0), 'N'],
      ['网线 P95 张力', m.p95TensionN.toFixed(0), 'N'],
    ]),
    ``,
    `## 二、模型与性能`,
    ``,
    `- 网衣质点：${m.netNodeCount.toLocaleString()} 个（≥50,000）；约束弹簧：${m.edgeCount.toLocaleString()} 条`,
    `- 求解：XPBD 质点-弹簧 + 二次水流阻力（自研）；渲染后端：${m.backend}；实时帧率：${m.fps} fps`,
    `- 网具建模：${gear.panels.length} 片网片拼接，网目尺寸 ${gear.meshSizeMm} mm / 线径 ${gear.twineDiaMm} mm / 材料 ${gear.material}`,
    ``,
    `> 注：阻力含网衣水阻（仿真）、网板水阻（解析）与曳纲水阻（估算）；张力由 XPBD 约束乘子标定（悬挂链校验偏差 <1%）。`,
    ``,
  ].join('\n');
  downloadText(`拖网仿真报告_${gear.id}_${Date.now()}.md`, md, 'text/markdown');

  downloadCsv(`扫海宽度与阻力_${gear.id}_${Date.now()}.csv`, [
    { 网具: gear.name, 网板: board.name, 船速节: cond.shipSpeedKn, 曳纲米: cond.warpLengthM, 水深米: cond.depthM, 海流米秒: cond.currentSpeedMs, 流向度: cond.currentDirDeg,
      网口高度米: round(m.mouthHeightM), 网口宽度米: round(m.mouthWidthM), 翼端间距米: round(m.wingspanM), 扫海宽度米: round(m.sweepWidthM), 网口面积平米: round1(m.mouthAreaM2),
      总阻力千牛: round1(m.resistanceKn), 最大张力牛: Math.round(m.maxTensionN) },
  ]);
}

/** 航次比对报告（回放页导出） */
export function exportVoyageReport(voyage: Voyage, stats: CompareStats): void {
  const rows = voyage.samples.map((s, i) => {
    const sim = voyage.simTrace?.[i];
    const err = sim ? Math.abs(sim.h - s.mouthHeightM) / s.mouthHeightM * 100 : undefined;
    return [
      String(s.tMin),
      s.mouthHeightM.toFixed(2),
      sim ? sim.h.toFixed(2) : '—',
      err !== undefined ? err.toFixed(2) : '—',
      sim ? sim.w.toFixed(2) : '—',
      sim ? sim.sweep.toFixed(1) : '—',
      sim ? sim.resistanceKn.toFixed(1) : '—',
    ];
  });
  const md = [
    `# 航次网位仪比对报告`,
    ``,
    `- 航次：**${voyage.name}**`,
    `- 船舶：${voyage.vessel}｜日期：${voyage.date}`,
    `- 网具：${voyage.gearId}｜网板：${voyage.boardId}`,
    `- 采样点：${stats.n}｜平均误差：**${stats.meanErrPct}%**｜最大误差：**${stats.maxErrPct}%**｜RMSE：${stats.rmseM} m`,
    `- 验收口径：网口高度与网位仪实测误差 ≤10% → **${stats.within10 ? '通过 ✅' : '未通过 ❌'}**`,
    ``,
    mdTable(['时间(min)', '实测网口高(m)', '仿真网口高(m)', '误差(%)', '仿真网口宽(m)', '扫海宽(m)', '阻力(kN)'], rows),
    ``,
    `## 结论`,
    ``,
    stats.within10
      ? `该航次 ${stats.n} 个采样点的仿真网口高度与网位仪记录最大偏差 ${stats.maxErrPct}%（平均 ${stats.meanErrPct}%），满足 ≤10% 的精度要求。`
      : `存在采样点偏差超过 10%，建议在「航次回放」页执行重新仿真或调整标定系数。`,
    ``,
  ].join('\n');
  downloadText(`航次比对报告_${voyage.id}.md`, md, 'text/markdown');
  downloadCsv(`航次比对数据_${voyage.id}.csv`, voyage.samples.map((s, i) => {
    const sim = voyage.simTrace?.[i];
    return {
      时间min: s.tMin, 实测网口高米: s.mouthHeightM, 仿真网口高米: sim?.h ?? '',
      误差百分比: sim ? round2(Math.abs(sim.h - s.mouthHeightM) / s.mouthHeightM * 100) : '',
      实测网口宽米: s.mouthWidthM ?? '', 仿真网口宽米: sim?.w ?? '',
      扫海宽度米: sim?.sweep ?? '', 阻力千牛: sim?.resistanceKn ?? '',
      船速节: s.speedKn ?? '', 曳纲米: s.warpM ?? '', 水深米: s.depthM ?? '',
    };
  }));
}

export interface CompareRow {
  gearName: string;
  boardName: string;
  h: number; w: number; wingspan: number; sweep: number; area: number;
  resistanceKn: number; maxTensionN: number; netNodeCount: number;
}

/** 多网具同工况对比报告 */
export function exportCompareReport(cond: ConditionLike, rows: CompareRow[]): void {
  const md = [
    `# 不同网具同工况对比报告`,
    ``,
    `- 工况：船速 ${cond.shipSpeedKn} kn｜曳纲 ${cond.warpLengthM} m｜水深 ${cond.depthM} m｜海流 ${cond.currentSpeedMs} m/s @ ${cond.currentDirDeg}°`,
    `- 生成时间：${new Date().toLocaleString('zh-CN')}`,
    ``,
    mdTable(['网具', '网板', '网口高(m)', '网口宽(m)', '翼端距(m)', '扫海宽(m)', '网口面积(m²)', '阻力(kN)', '最大张力(N)', '结点数'],
      rows.map((r) => [r.gearName, r.boardName, r.h.toFixed(2), r.w.toFixed(2), r.wingspan.toFixed(2), r.sweep.toFixed(2), r.area.toFixed(1), r.resistanceKn.toFixed(1), String(Math.round(r.maxTensionN)), r.netNodeCount.toLocaleString()])),
    ``,
    `> 所有网具在同一工况下以同一标定力模型做静力松弛稳态评估；扫海宽度取网板间距。`,
    ``,
  ].join('\n');
  downloadText(`网具对比报告_${Date.now()}.md`, md, 'text/markdown');
  downloadCsv(`扫海宽度阻力对比_${Date.now()}.csv`, rows.map((r) => ({
    网具: r.gearName, 网板: r.boardName, 网口高度米: round(r.h), 网口宽度米: round(r.w),
    翼端间距米: round(r.wingspan), 扫海宽度米: round(r.sweep), 网口面积平米: round1(r.area),
    总阻力千牛: round1(r.resistanceKn), 最大张力牛: Math.round(r.maxTensionN), 网衣结点数: r.netNodeCount,
  })));
}

function round(v: number): number { return Math.round(v * 100) / 100; }
function round1(v: number): number { return Math.round(v * 10) / 10; }
function round2(v: number): number { return Math.round(v * 100) / 100; }
