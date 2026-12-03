// ============================================================
// 拖网网形仿真系统 —— 核心数据类型
// 坐标约定（仿真局部坐标系）：
//   +X : 自网口指向网囊（水流相对网具的主要流向，拖曳时水从网口灌入）
//   +Y : 垂直向上（水面方向）
//   +Z : 右舷方向（右网板一侧为 +Z）
// 单位：长度 m，质量 kg，时间 s，力 N，角度 deg（接口层）/ rad（计算层）
// ============================================================

export type MaterialKind = 'PE' | 'PA' | 'PET';

/** 网片（拼板）角色 */
export type PanelRole =
  | 'top'      // 背网（上网片）
  | 'bottom'   // 腹网（下网片）
  | 'sideL'    // 左侧网
  | 'sideR'    // 右侧网
  | 'wingL'    // 左翼网（袖网）
  | 'wingR'    // 右翼网
  | 'codend';  // 网囊

/** 网片拼接定义：按网目尺寸、线径、目数与剪裁比构建 */
export interface PanelSpec {
  id: string;
  name: string;
  role: PanelRole;
  /** 网目尺寸（拉直网目长度，mm）= 2 × 目脚长度 */
  meshSizeMm: number;
  /** 网线直径（mm） */
  twineDiaMm: number;
  /** 横向目数（沿网口周长方向） */
  widthMeshes: number;
  /** 纵向目数（沿网长方向） */
  lengthMeshes: number;
  /** 剪裁斜率（纵向每目收窄比例，0~1） */
  cutRatio: number;
}

/** 网具（整张拖网）规格，IndexedDB 持久化 */
export interface GearSpec {
  id: string;
  name: string;
  /** 网型：中层拖网 / 底层拖网 / 变水层 */
  kind: 'midwater' | 'bottom' | 'variable';
  vessel: string;
  /** 网长（网口至网囊末端，m） */
  netLengthM: number;
  /** 设计网口宽度（两翼端间距，m） */
  mouthWidthDesignM: number;
  /** 设计网口高度（m） */
  mouthHeightDesignM: number;
  /** 默认网目尺寸 mm（网片未单独指定时使用） */
  meshSizeMm: number;
  /** 默认线径 mm */
  twineDiaMm: number;
  material: MaterialKind;
  /** 网片拼接表 */
  panels: PanelSpec[];
  /** 上纲浮子总净浮力（kgf，即水中可提供的升力质量） */
  floatsKg: number;
  /** 下纲配重总质量（kg，空气中；铅/链，按密度折算水中重量） */
  ballastKg: number;
  /** 网线圆柱阻力系数 Cd */
  twineCd: number;
  /** 网衣密实度附加阻力系数倍率 */
  meshDragFactor: number;
  /** 仿真粗化目标：网衣质点数下限（实际生成按拓扑分辨率） */
  nodeBudget: number;
  /** 标定后的力模型修正系数（由 scripts/verify.ts 离线标定写入） */
  tuning?: Tuning;
  createdAt: number;
  builtin?: boolean;
}

/** 网板（ otter board ）规格 */
export interface BoardSpec {
  id: string;
  name: string;
  kind: string; // 矩形钢质 / 曲面 V 型 / 椭圆形 / 双翼型
  /** 网板面积 m² */
  areaM2: number;
  /** 攻角（度） */
  attackAngleDeg: number;
  /** 空气中质量 kg */
  massKg: number;
  /** 阻力系数 Cd（本体） */
  cd: number;
  /** 最大升力系数 Clmax（升力曲线 Cl ≈ Clmax·sin(2α) 形态） */
  clMax: number;
  builtin?: boolean;
}

/** 拖曳工况（可调参数 + 派生量） */
export interface Condition {
  id: string;
  name: string;
  gearId: string;
  boardId: string;
  /** 船速（节） */
  shipSpeedKn: number;
  /** 曳纲长度（m） */
  warpLengthM: number;
  /** 水深（m） */
  depthM: number;
  /** 网口中心深度（m 以下；0 表示按网型/水深推算） */
  netDepthM: number;
  /** 海流速度（m/s） */
  currentSpeedMs: number;
  /**
   * 海流方向角（度），相对网轴 +X（网口→网囊）：
   * 0° = 沿网口→网囊（增强相对流速）；180° = 逆流；90° = 右舷横流
   */
  currentDirDeg: number;
  /** 备注 */
  note?: string;
  builtin?: boolean;
}

/** 网位仪实测记录点（可来自导入 CSV/JSON 或内置航次） */
export interface MonitorSample {
  /** 航次内时间（分钟） */
  tMin: number;
  speedKn?: number;
  warpM?: number;
  depthM?: number;
  currentMs?: number;
  currentDirDeg?: number;
  /** 网位仪实测网口高度（m）—— 核心比对量 */
  mouthHeightM: number;
  /** 实测网口宽度（m，可选） */
  mouthWidthM?: number;
  /** 网位仪测得网深（m，可选） */
  netDepthM?: number;
  /** 原始记录来源标记 */
  source?: string;
}

/** 仿真轨迹点（与 MonitorSample 对齐） */
export interface SimPoint {
  tMin: number;
  /** 仿真网口高度 m */
  h: number;
  /** 仿真网口宽度 m */
  w: number;
  /** 扫海宽度（网板间距）m */
  sweep: number;
  /** 总拖曳阻力 kN */
  resistanceKn: number;
  /** 网线估算最大张力 N */
  maxTensionN: number;
  /** 平均张力 N */
  meanTensionN: number;
}

/** 力模型标定系数（离线标定，应用于求解器与稳态评估） */
export interface Tuning {
  /** 水流阻力倍率（网衣+网线） */
  dragScale: number;
  /** 浮子浮力倍率 */
  floatScale: number;
  /** 下纲配重倍率 */
  ballastScale: number;
  /** 网板升力倍率 */
  boardLiftScale: number;
  /** 网板阻力倍率 */
  boardDragScale: number;
  /** 网口几何/收缩等效倍率（作用于初始设计高度的松弛目标偏置，留作标定余量） */
  mouthGeomScale?: number;
}

/** 标定/比对结果 */
export interface CompareStats {
  n: number;
  meanErrPct: number;
  maxErrPct: number;
  rmseM: number;
  within10: boolean;
  perPoint: Array<{ tMin: number; measured: number; simulated: number; errPct: number }>;
}

/** 航次（工况时间线 + 网位仪记录 + 仿真轨迹） */
export interface Voyage {
  id: string;
  name: string;
  vessel: string;
  date: string;
  gearId: string;
  boardId: string;
  /** 工况时间线（与 samples 同长度，逐点工况） */
  conditions: ConditionLike[];
  samples: MonitorSample[];
  /** 标定仿真轨迹（内置航次由 verify 脚本生成；导入航次由浏览器实时计算） */
  simTrace?: SimPoint[];
  tuning?: Tuning;
  stats?: CompareStats;
  builtin?: boolean;
  note?: string;
}

/** 航次内逐点工况（数值快照，避免引用 Condition 表） */
export interface ConditionLike {
  shipSpeedKn: number;
  warpLengthM: number;
  depthM: number;
  netDepthM: number;
  currentSpeedMs: number;
  currentDirDeg: number;
}

/** 渲染颜色模式 */
export type ColorMode = 'tension' | 'panel' | 'depth';

/** 全局调试接口（供自动化校验 / 控制台使用） */
export interface TrawlDebugApi {
  version: string;
  listGears: () => Promise<GearSpec[]>;
  getLiveMetrics: () => LiveMetrics | null;
  /** 以指定网具+工况跑稳态评估（与航次比对同一路径） */
  evaluate: (gearId: string, cond: ConditionLike, tuning?: Tuning) => Promise<SteadyResult>;
  /** 性能基准：连续 step 计时 */
  benchmark: (gearId?: string, steps?: number) => Promise<BenchmarkResult>;
  /** 当前渲染后端 */
  backend: () => string;
  /** 内置自检：节点数 / 标定误差 / 帧率 */
  selfCheck: () => Promise<SelfCheckResult>;
}

export interface LiveMetrics {
  nodeCount: number;
  netNodeCount: number;
  edgeCount: number;
  fps: number;
  physicsMs: number;
  renderMs: number;
  mouthHeightM: number;
  mouthWidthM: number;
  sweepWidthM: number;
  resistanceKn: number;
  maxTensionN: number;
  backend: string;
  running: boolean;
}

export interface SteadyResult {
  metrics: import('../net/measure').MouthMetrics;
  steps: number;
  elapsedMs: number;
}

export interface BenchmarkResult {
  gearId: string;
  netNodeCount: number;
  nodeCount: number;
  edgeCount: number;
  steps: number;
  avgStepMs: number;
  physicsFps: number;
}

export interface SelfCheckResult {
  gearNodeCounts: Record<string, number>;
  minNetNodes: number;
  voyageMaxErrPct: number;
  voyageMeanErrPct: number;
  within10: boolean;
  benchmark: BenchmarkResult | null;
  backend: string;
  liveFps: number | null;
}
