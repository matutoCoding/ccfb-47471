// ============================================================
// 首启种子数据：把内置网具库 / 网板库 / 工况 / 演示航次
// （含 verify 脚本生成的标定仿真轨迹与网位仪记录）写入 IndexedDB。
// 提供「恢复示例数据」用于重置。
// ============================================================
import { idbBulkPut, idbClear, kvGet, kvSet } from './db';
import {
  DEFAULT_GEARS,
  DEFAULT_BOARDS,
  DEFAULT_CONDITIONS,
  DEMO_CONDITION_TIMELINE,
  DEMO_VOYAGE_ID,
} from '../data/catalog';
import { SEED_BUNDLE } from '../data/seed-data.generated';
import type { Voyage } from '../core/types';

const SEED_KEY = 'seed-version';
const SEED_VERSION = 3;

export function buildDemoVoyage(): Voyage {
  const v = SEED_BUNDLE.voyage;
  return {
    id: DEMO_VOYAGE_ID,
    name: v.meta.name,
    vessel: v.meta.vessel,
    date: v.meta.date,
    gearId: v.meta.gearId,
    boardId: v.meta.boardId,
    note: v.meta.note,
    conditions: DEMO_CONDITION_TIMELINE.map((c) => ({ ...c })),
    samples: v.samples,
    simTrace: v.trace,
    stats: v.stats,
    tuning: SEED_BUNDLE.tuning,
    builtin: true,
  };
}

export async function isSeeded(): Promise<boolean> {
  const v = await kvGet<number>(SEED_KEY);
  return v === SEED_VERSION;
}

/** 首次启动写入全部示例数据；已播种则跳过 */
export async function ensureSeedData(): Promise<{ seeded: boolean; gates: typeof SEED_BUNDLE.gates }> {
  if (await isSeeded()) return { seeded: false, gates: SEED_BUNDLE.gates };
  const tuning = SEED_BUNDLE.tuning;
  const gears = DEFAULT_GEARS.map((g) => ({ ...g, tuning: { ...tuning } }));
  await idbBulkPut('gears', gears);
  await idbBulkPut('boards', DEFAULT_BOARDS.map((b) => ({ ...b })));
  await idbBulkPut('conditions', DEFAULT_CONDITIONS.map((c) => ({ ...c })));
  await idbBulkPut('voyages', [buildDemoVoyage()]);
  await kvSet(SEED_KEY, SEED_VERSION);
  await kvSet('seed-bundle-gates', SEED_BUNDLE.gates);
  return { seeded: true, gates: SEED_BUNDLE.gates };
}

/** 清空业务库并重新写入示例数据（页面「恢复示例」按钮调用） */
export async function resetSeedData(): Promise<void> {
  await idbClear('gears');
  await idbClear('boards');
  await idbClear('conditions');
  await idbClear('voyages');
  await kvSet(SEED_KEY, 0);
  await ensureSeedData();
}

export { SEED_BUNDLE };
