// ============================================================
// 全局应用数据 store：从 IndexedDB 装载网具/网板/工况/航次，
// 维护当前选择（localStorage 持久化）与变更订阅。
// ============================================================
import { idbGetAll, idbPut, idbDelete } from './db/db';
import { ensureSeedData } from './db/seed';
import type { BoardSpec, Condition, GearSpec, Voyage } from './core/types';

export interface AppData {
  gears: GearSpec[];
  boards: BoardSpec[];
  conditions: Condition[];
  voyages: Voyage[];
}

export interface Selection {
  gearId: string;
  boardId: string;
  conditionId: string;
  voyageId: string;
}

const SEL_KEY = 'trawl-sim-selection-v1';

function loadSelection(): Selection {
  try {
    const raw = localStorage.getItem(SEL_KEY);
    if (raw) return { gearId: 'gear-yt520', boardId: 'board-v65', conditionId: 'cond-cruise', voyageId: 'voyage-demo-20261118', ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { gearId: 'gear-yt520', boardId: 'board-v65', conditionId: 'cond-cruise', voyageId: 'voyage-demo-20261118' };
}

class Store {
  data: AppData | null = null;
  selection: Selection = loadSelection();
  private listeners = new Set<() => void>();
  ready: Promise<void>;

  constructor() {
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    await ensureSeedData();
    await this.reload();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  async reload(): Promise<void> {
    const [gears, boards, conditions, voyages] = await Promise.all([
      idbGetAll<GearSpec>('gears'),
      idbGetAll<BoardSpec>('boards'),
      idbGetAll<Condition>('conditions'),
      idbGetAll<Voyage>('voyages'),
    ]);
    this.data = {
      gears: gears.sort((a, b) => a.createdAt - b.createdAt),
      boards,
      conditions,
      voyages: voyages.sort((a, b) => a.date.localeCompare(b.date)),
    };
    // 选择失效时回退
    if (!this.data.gears.some((g) => g.id === this.selection.gearId)) this.selection.gearId = this.data.gears[0]?.id ?? '';
    if (!this.data.boards.some((b) => b.id === this.selection.boardId)) this.selection.boardId = this.data.boards[0]?.id ?? '';
    if (!this.data.conditions.some((c) => c.id === this.selection.conditionId)) this.selection.conditionId = this.data.conditions[0]?.id ?? '';
    if (!this.data.voyages.some((v) => v.id === this.selection.voyageId)) this.selection.voyageId = this.data.voyages[0]?.id ?? '';
    this.persistSelection();
    this.emit();
  }

  persistSelection(): void {
    try { localStorage.setItem(SEL_KEY, JSON.stringify(this.selection)); } catch { /* ignore */ }
  }

  select(patch: Partial<Selection>): void {
    Object.assign(this.selection, patch);
    this.persistSelection();
    this.emit();
  }

  gear(id?: string): GearSpec | undefined {
    return this.data?.gears.find((g) => g.id === (id ?? this.selection.gearId));
  }
  board(id?: string): BoardSpec | undefined {
    return this.data?.boards.find((b) => b.id === (id ?? this.selection.boardId));
  }
  condition(id?: string): Condition | undefined {
    return this.data?.conditions.find((c) => c.id === (id ?? this.selection.conditionId));
  }
  voyage(id?: string): Voyage | undefined {
    return this.data?.voyages.find((v) => v.id === (id ?? this.selection.voyageId));
  }

  async saveGear(g: GearSpec): Promise<void> {
    await idbPut('gears', g);
    await this.reload();
  }
  async deleteGear(id: string): Promise<void> {
    await idbDelete('gears', id);
    await this.reload();
  }
  async saveBoard(b: BoardSpec): Promise<void> {
    await idbPut('boards', b);
    await this.reload();
  }
  async deleteBoard(id: string): Promise<void> {
    await idbDelete('boards', id);
    await this.reload();
  }
  async saveCondition(c: Condition): Promise<void> {
    await idbPut('conditions', c);
    await this.reload();
  }
  async deleteCondition(id: string): Promise<void> {
    await idbDelete('conditions', id);
    await this.reload();
  }
  async saveVoyage(v: Voyage): Promise<void> {
    await idbPut('voyages', v);
    await this.reload();
  }
  async deleteVoyage(id: string): Promise<void> {
    await idbDelete('voyages', id);
    await this.reload();
  }
}

export const store = new Store();

/** 生成唯一 id */
export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
