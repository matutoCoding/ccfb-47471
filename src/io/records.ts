// ============================================================
// 网位仪记录导入：支持 CSV（中英文表头）与 JSON。
// 输出与航次对齐的 MonitorSample[] 与逐点工况 ConditionLike[]。
// ============================================================
import type { ConditionLike, MonitorSample } from '../core/types';

type FieldKey =
  | 'tMin' | 'speedKn' | 'warpM' | 'depthM' | 'currentMs' | 'currentDirDeg'
  | 'mouthHeightM' | 'mouthWidthM' | 'netDepthM';

const HEADER_MAP: Record<string, FieldKey> = {
  '时间(min)': 'tMin', '时间min': 'tMin', '时间(分)': 'tMin', 'tmin': 'tMin', 'time_min': 'tMin', 't': 'tMin', '时间': 'tMin',
  '船速(节)': 'speedKn', '船速kn': 'speedKn', '船速(kn)': 'speedKn', 'speedkn': 'speedKn', 'speed_kn': 'speedKn', 'speed': 'speedKn', '船速': 'speedKn',
  '曳纲长度(m)': 'warpM', '曳纲(m)': 'warpM', '曳纲m': 'warpM', 'warpm': 'warpM', 'warp_length_m': 'warpM', 'warp': 'warpM', '曳纲': 'warpM',
  '水深(m)': 'depthM', '水深': 'depthM', 'depthm': 'depthM', 'depth_m': 'depthM', 'depth': 'depthM',
  '海流速度(m/s)': 'currentMs', '流速(m/s)': 'currentMs', '流速': 'currentMs', 'currentms': 'currentMs', 'current_ms': 'currentMs', 'current': 'currentMs',
  '海流方向(°)': 'currentDirDeg', '流向(°)': 'currentDirDeg', '流向': 'currentDirDeg', 'currentdirdeg': 'currentDirDeg', 'current_dir_deg': 'currentDirDeg', 'dir': 'currentDirDeg',
  '网口高度(m)': 'mouthHeightM', '网口高度': 'mouthHeightM', '高度(m)': 'mouthHeightM', 'heightm': 'mouthHeightM', 'mouth_height_m': 'mouthHeightM', 'mouthheightm': 'mouthHeightM', 'height': 'mouthHeightM', '网口高': 'mouthHeightM',
  '网口宽度(m)': 'mouthWidthM', '网口宽度': 'mouthWidthM', '宽度(m)': 'mouthWidthM', 'widthm': 'mouthWidthM', 'mouth_width_m': 'mouthWidthM', 'mouthwidthm': 'mouthWidthM', 'width': 'mouthWidthM', '网口宽': 'mouthWidthM',
  '网深(m)': 'netDepthM', '网位仪深度(m)': 'netDepthM', 'netdepthm': 'netDepthM', 'net_depth_m': 'netDepthM', 'netdepth': 'netDepthM',
};

function normHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, '').replace(/[（）()]/g, (m) => (m === '（' || m === '(' ? '(' : ')'));
}

function mapHeader(h: string): FieldKey | undefined {
  const raw = h.trim();
  if (HEADER_MAP[raw]) return HEADER_MAP[raw];
  const n = normHeader(raw);
  for (const [k, v] of Object.entries(HEADER_MAP)) {
    if (normHeader(k) === n) return v;
  }
  // 宽松包含匹配
  if (n.includes('高度') || n.includes('height')) return 'mouthHeightM';
  if (n.includes('宽度') || n.includes('width')) return 'mouthWidthM';
  if (n.includes('时间') || n === 't') return 'tMin';
  return undefined;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      out.push(cur); cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function num(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.\-+eE]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

export interface ImportResult {
  samples: MonitorSample[];
  conditions: ConditionLike[];
  skipped: number;
  warnings: string[];
}

export function parseRecordsText(text: string, fallback: ConditionLike): ImportResult {
  const warnings: string[] = [];
  const trimmed = text.trim();
  if (!trimmed) return { samples: [], conditions: [], skipped: 0, warnings: ['文件内容为空'] };

  // ---- JSON ----
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let data: unknown;
    try { data = JSON.parse(trimmed); } catch (e) { throw new Error('JSON 解析失败：' + (e as Error).message); }
    const arr: unknown[] = Array.isArray(data) ? data : ((data as { samples?: unknown[]; records?: unknown[] }).samples ?? (data as { records?: unknown[] }).records ?? []);
    const samples: MonitorSample[] = [];
    const conditions: ConditionLike[] = [];
    let skipped = 0;
    arr.forEach((row, i) => {
      const r = row as Record<string, unknown>;
      const h = num(r.mouthHeightM ?? r.height ?? r['网口高度(m)'] ?? r['网口高度']);
      if (h === undefined || h <= 0) { skipped++; return; }
      const tMin = num(r.tMin ?? r.time_min ?? r.t ?? r['时间(min)']) ?? i * 15;
      samples.push({
        tMin,
        speedKn: num(r.speedKn ?? r.speed_kn ?? r.speed),
        warpM: num(r.warpM ?? r.warp_length_m ?? r.warp),
        depthM: num(r.depthM ?? r.depth_m ?? r.depth),
        currentMs: num(r.currentMs ?? r.current_ms ?? r.currentSpeedMs ?? r.current),
        currentDirDeg: num(r.currentDirDeg ?? r.current_dir_deg ?? r.currentDir),
        mouthHeightM: h,
        mouthWidthM: num(r.mouthWidthM ?? r.width),
        netDepthM: num(r.netDepthM ?? r.netDepth),
        source: '导入记录',
      });
      conditions.push({
        shipSpeedKn: num(r.speedKn ?? r.speed_kn ?? r.speed) ?? fallback.shipSpeedKn,
        warpLengthM: num(r.warpM ?? r.warp_length_m ?? r.warp) ?? fallback.warpLengthM,
        depthM: num(r.depthM ?? r.depth_m ?? r.depth) ?? fallback.depthM,
        netDepthM: num(r.netDepthM ?? r.netDepth) ?? 0,
        currentSpeedMs: num(r.currentMs ?? r.current_ms ?? r.currentSpeedMs ?? r.current) ?? fallback.currentSpeedMs,
        currentDirDeg: num(r.currentDirDeg ?? r.current_dir_deg ?? r.currentDir) ?? fallback.currentDirDeg,
      });
    });
    if (samples.length === 0) warnings.push('未在 JSON 中找到有效网口高度记录');
    return { samples, conditions, skipped, warnings };
  }

  // ---- CSV ----
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { samples: [], conditions: [], skipped: 0, warnings: ['CSV 至少需要表头 + 1 行数据'] };
  const header = parseCsvLine(lines[0]);
  const cols = header.map(mapHeader);
  if (!cols.includes('mouthHeightM')) {
    throw new Error('CSV 表头缺少网口高度列（需包含「网口高度(m)」或 mouthHeightM）');
  }
  const samples: MonitorSample[] = [];
  const conditions: ConditionLike[] = [];
  let skipped = 0;
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const get = (key: FieldKey): number | undefined => {
      const ci = cols.indexOf(key);
      return ci >= 0 ? num(cells[ci]) : undefined;
    };
    const h = get('mouthHeightM');
    if (h === undefined || h <= 0) { skipped++; continue; }
    const tMin = get('tMin') ?? (i - 1) * 15;
    samples.push({
      tMin,
      speedKn: get('speedKn'),
      warpM: get('warpM'),
      depthM: get('depthM'),
      currentMs: get('currentMs'),
      currentDirDeg: get('currentDirDeg'),
      mouthHeightM: h,
      mouthWidthM: get('mouthWidthM'),
      netDepthM: get('netDepthM'),
      source: '导入 CSV',
    });
    conditions.push({
      shipSpeedKn: get('speedKn') ?? fallback.shipSpeedKn,
      warpLengthM: get('warpM') ?? fallback.warpLengthM,
      depthM: get('depthM') ?? fallback.depthM,
      netDepthM: get('netDepthM') ?? 0,
      currentSpeedMs: get('currentMs') ?? fallback.currentSpeedMs,
      currentDirDeg: get('currentDirDeg') ?? fallback.currentDirDeg,
    });
  }
  if (skipped > 0) warnings.push(`跳过 ${skipped} 行无效记录`);
  return { samples, conditions, skipped, warnings };
}

/** 生成示例 CSV 模板（与内置航次同口径，供用户下载试导入） */
export function sampleCsvTemplate(): string {
  const rows = [
    '时间(min),船速(节),曳纲长度(m),水深(m),海流速度(m/s),海流方向(°),网口高度(m),网口宽度(m),网深(m)',
    '0,3.4,1250,210,0.30,20,15.9,50.5,115',
    '15,3.5,1280,215,0.32,18,15.8,50.6,118',
    '30,3.6,1300,220,0.35,15,16.0,50.7,121',
    '45,3.7,1320,225,0.38,12,15.9,50.8,124',
    '60,3.8,1340,230,0.40,10,16.1,50.9,127',
  ];
  return rows.join('\n');
}
