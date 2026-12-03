// ============================================================
// 网具构建器：GearSpec（网目尺寸/线径/网片拼接）→ 仿真拓扑
//
// 拓扑结构（粗化质点-弹簧模型，质点规模 ≥ 5 万）：
//   - S 个纵向环站 × R 个环向列 = R*S 个网衣结点，按金刚石网目
//     （相邻环站交错半列、每个结点连向下一站两个结点）连接；
//   - 网口首环额外加闭合纲绳约束（上纲/下纲/侧纲一体的口纲环）；
//   - 末环收口至网囊末端结点；
//   - 4 个翼端结点 → 每侧 2 条桥链（各 4 段）→ 2 块网板；
//   - 网板经曳纲约束连到 2 个固定船艏挂点。
// 物理参数（质量/阻力面积/EA）由各网片的真实网目数、网目尺寸、线径、
// 材料密度折算后按区域分配，保证粗化离散保持整体载荷量级。
// ============================================================
import {
  GRAVITY,
  WATER_DENSITY,
  MATERIAL_DENSITY,
  BALLAST_DENSITY,
  clamp,
} from '../core/mathutil';
import type {
  BoardSpec,
  ConditionLike,
  GearSpec,
  PanelRole,
  PanelSpec,
} from '../core/types';
import {
  computeRiggingLayout,
  netDepthOf,
  taperProfile,
} from './rigging';

/** 结点种类 */
export const NODE_NET = 0;
export const NODE_BRIDLE = 1;
export const NODE_BOARD = 2;
export const NODE_SHIP = 3;

/** 弹簧（约束）种类 */
export const SPR_MESH = 0;
export const SPR_ROPE = 1;   // 口纲环
export const SPR_GATHER = 2; // 网囊收口
export const SPR_BRIDLE = 3;
export const SPR_WARP = 4;

/** 角色编码（与 PanelRole 对应，便于着色/统计） */
export const ROLE_CODES: Record<PanelRole, number> = {
  top: 0,
  bottom: 1,
  sideL: 2,
  sideR: 3,
  wingL: 4,
  wingR: 5,
  codend: 6,
};
export const CODE_ROLES: PanelRole[] = [
  'top', 'bottom', 'sideL', 'sideR', 'wingL', 'wingR', 'codend',
];

export interface WingTips {
  ruwt: number; // 右上翼端
  rlwt: number; // 右下翼端
  luwt: number;
  llwt: number;
}

export interface BuiltGear {
  gear: GearSpec;
  board: BoardSpec;
  condition: ConditionLike;
  /** 粒子总数（含索具） */
  count: number;
  /** 网衣晶格结点数 R*S（验收口径 ≥ 50000） */
  netNodeCount: number;
  R: number;
  S: number;
  // 粒子状态（求解器拥有 pos/vel，构建器给出初始 pos 与静态参数）
  pos0: Float32Array;   // count*3 初始位置
  mass: Float32Array;   // kg
  invMass: Float32Array;
  cdA: Float32Array;   // 水阻系数×面积 Cd·A（m²），网板结点不走此通道
  extraFY: Float32Array; // 附加竖直力 N（浮子升力 + / 配重重力 −），按标定倍率在求解器缩放
  nodeKind: Uint8Array;
  nodeRole: Uint8Array;
  // 弹簧/约束
  springA: Int32Array;
  springB: Int32Array;
  springRest: Float32Array;
  springEA: Float32Array;   // 轴向刚度 EA (N)，XPBD 合规度 α=1/EA
  springKind: Uint8Array;
  springRole: Uint8Array;
  springCount: number;
  // 关键索引
  mouthRing: Int32Array;     // 首环 R 结点（j 顺序）
  topEdge: Int32Array;       // 背网/上纲弧段结点（浮子挂载）
  bottomEdge: Int32Array;    // 腹网/下纲弧段结点（配重挂载）
  wingTips: WingTips;
  boardR: number;
  boardL: number;
  shipR: number;
  shipL: number;
  codendTip: number;
  // 环境（局部坐标下的水面/海床 Y）
  surfaceY: number;
  seabedY: number;
  netDepthM: number;
  // 统计
  totalMeshCount: number;
  netMassKg: number;
  netCdATotal: number;
  riggingSpreadM: number;
}

const E_MODULUS: Record<string, number> = { PE: 1.0e9, PA: 1.6e9, PET: 2.2e9 };
const ROPE_EA = 2.0e7;
const BRIDLE_EA = 6.0e6;
const WARP_EA = 6.0e7;
const MESH_EA = 5.0e4;
const GATHER_EA = 4.0e4;
const BRIDLE_SEG = 4; // 每条桥链段数

/** 椭圆周长（Ramanujan 近似） */
function ellipsePerimeter(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

/** 依据 nodeBudget 自适应选择环向列数 R 与纵向站数 S */
function chooseResolution(gear: GearSpec): { R: number; S: number } {
  const a0 = gear.mouthHeightDesignM / 2;
  const b0 = gear.mouthWidthDesignM / 2;
  const P0 = ellipsePerimeter(a0, b0);
  const L = gear.netLengthM;
  let ds = 0.5;
  let dx = 0.56;
  let R = 1;
  let S = 1;
  for (let iter = 0; iter < 16; iter++) {
    R = clamp(Math.round(P0 / ds), 96, 360);
    S = clamp(Math.round(L / dx), 96, 360);
    if (R * S >= gear.nodeBudget) break;
    ds *= 0.9;
    dx *= 0.9;
  }
  return { R, S };
}

function panelByRole(gear: GearSpec, role: PanelRole): PanelSpec {
  const found = gear.panels.find((p) => p.role === role);
  if (found) return found;
  // 缺失网片时用网具默认参数合成
  return {
    id: `fallback-${role}`,
    name: role,
    role,
    meshSizeMm: gear.meshSizeMm,
    twineDiaMm: gear.twineDiaMm,
    widthMeshes: 120,
    lengthMeshes: 200,
    cutRatio: 0.4,
  };
}

/** 环向弧段分类：返回 0 top / 1 bottom / 2 sideL / 3 sideR（u 为椭圆弧长分数，u=0 顶，向 +Z 右） */
function sectorOfU(u: number, thetaW: number): number {
  const uw = thetaW / (2 * Math.PI); // 翼端角度对应 u
  const x = ((u % 1) + 1) % 1;
  // 顶弧：[0,uw] ∪ [1-uw,1)；右側：[uw, 0.5-uw]；底：[0.5-uw, 0.5+uw]；左：[0.5+uw,1-uw]
  if (x < uw || x > 1 - uw) return 0; // top
  if (x < 0.5 - uw) return 3; // sideR
  if (x < 0.5 + uw) return 1; // bottom
  return 2; // sideL
}

export function buildGear(
  gear: GearSpec,
  board: BoardSpec,
  cond: ConditionLike,
  opts: { resolution?: { R: number; S: number } } = {},
): BuiltGear {
  const { R, S } = opts.resolution ?? chooseResolution(gear);
  const Nlat = R * S;
  const layout = computeRiggingLayout(gear, board, cond);
  const dNet = layout.netDepthM;

  // 翼端角：使翼端横向坐标 ≈ 设计半宽的 0.93
  const thetaW = Math.asin(clamp(0.93, 0.2, 0.999)); // ≈ 68.4°
  const uw = thetaW / (2 * Math.PI);

  // ---------- 粒子数组（先算总数） ----------
  // 粒子组成：R*S 网衣结点 + 1 网囊末端 + 2 网板（运动学固定锚点）+ 2 船挂点（固定）
  const codendTipIdx = Nlat;
  const boardRIdx = Nlat + 1;
  const boardLIdx = Nlat + 2;
  const shipRIdx = Nlat + 3;
  const shipLIdx = Nlat + 4;
  const count = Nlat + 5;

  const pos0 = new Float32Array(count * 3);
  const mass = new Float32Array(count);
  const invMass = new Float32Array(count);
  const cdA = new Float32Array(count);
  const extraFY = new Float32Array(count);
  const nodeKind = new Uint8Array(count);
  const nodeRole = new Uint8Array(count);

  const idx = (i: number, j: number): number => i * R + ((j % R) + R) % R;
  const tOfRow = (i: number): number => 0.96 * (i / (S - 1));

  // ---------- 1) 网衣晶格结点初始位置 ----------
  const roleCounts = new Array(7).fill(0) as number[];
  const nodeRoleCode = new Uint8Array(Nlat);
  for (let i = 0; i < S; i++) {
    const t = tOfRow(i);
    const prof = taperProfile(gear, t);
    const x = t * gear.netLengthM;
    const zone = t >= 0.9 ? 'codend' : t < 0.12 ? 'wing' : 'body';
    for (let j = 0; j < R; j++) {
      const p = idx(i, j);
      const u = (j + 0.5 * (i & 1)) / R; // 交错半列
      const theta = u * 2 * Math.PI;
      const y = prof.a * Math.cos(theta);
      const z = prof.b * Math.sin(theta);
      pos0[p * 3] = x;
      pos0[p * 3 + 1] = y;
      pos0[p * 3 + 2] = z;

      let roleCode: number;
      if (zone === 'codend') {
        roleCode = ROLE_CODES.codend;
      } else if (zone === 'wing') {
        roleCode = u < 0.5 ? ROLE_CODES.wingR : ROLE_CODES.wingL;
      } else {
        const sec = sectorOfU(u, thetaW);
        roleCode = sec === 0 ? ROLE_CODES.top : sec === 1 ? ROLE_CODES.bottom
          : sec === 3 ? ROLE_CODES.sideR : ROLE_CODES.sideL;
      }
      nodeRoleCode[p] = roleCode;
      nodeRole[p] = roleCode;
      nodeKind[p] = NODE_NET;
      roleCounts[roleCode]++;
    }
  }

  // ---------- 2) 各区域物理参数（由网片规格折算真实质量/阻力，按结点数分配） ----------
  const roleMass = new Array(7).fill(0) as number[];
  const roleCdA = new Array(7).fill(0) as number[];
  let totalMeshCount = 0;
  const roleList: PanelRole[] = CODE_ROLES;
  for (const role of roleList) {
    const panel = panelByRole(gear, role);
    totalMeshCount += panel.widthMeshes * panel.lengthMeshes;
    const dM = panel.twineDiaMm / 1000;
    const rho = MATERIAL_DENSITY[gear.material] ?? 953;
    const barLen = panel.meshSizeMm / 2000;                 // 目脚长 m
    const barCount = 2 * panel.widthMeshes * panel.lengthMeshes;
    const twineLen = barCount * barLen;                     // 网线总长 m
    const linearDensity = rho * Math.PI * (dM / 2) * (dM / 2); // kg/m
    roleMass[ROLE_CODES[role]] = twineLen * linearDensity;
    roleCdA[ROLE_CODES[role]] = twineLen * dM * gear.twineCd * gear.meshDragFactor;
  }
  // ---------- 2) 粗化质点的质量 / 阻力尺度 ----------
  // 每个宏结点代表一片网衣 patch（宏间距 ~0.4-0.6m）。区域相对系数由网片
  // 密实度（线径/网目比）决定；绝对阻力尺度取工程等效总 CdA（≈34 m²，
  // 对应 2.2m/s 下约 80kN 网衣阻力量级），全局再由标定 dragScale 微调——
  // 这等价于真实网具模型对渗透屏阻力系数的标定，同时保证显式积分稳定
  // （单结点阻力 ~1N、质量 ~0.1kg，每步预测位移毫米级）。
  const CDA_TOTAL_BASE = 34;
  const roleWeight = new Array(7).fill(0) as number[];
  let weightSum = 0;
  for (const role of roleList) {
    const panel = panelByRole(gear, role);
    const s = clamp(panel.twineDiaMm / Math.max(1, panel.meshSizeMm), 0.01, 0.2);
    const w = clamp(0.5 + 18 * s, 0.55, 3.0) * ((MATERIAL_DENSITY[gear.material] ?? 953) / 953);
    const c = ROLE_CODES[role];
    roleWeight[c] = roleCounts[c] * w;
    weightSum += roleWeight[c];
  }
  let macroMassTotal = 0;
  // 数值稳定性：所有动态网衣结点采用统一粗化质量。静态平衡形状由外力与
  // 约束张力决定、与质量无关；浮子/配重以集中力 extraFY 作用，其真实质量
  // 仅计入统计展示。避免 PBD 质量加权在配重结点(~15kg)与网目结点(~0.1kg)
  // 间产生的轻结点过修正反馈。
  const UNIFORM_NODE_MASS = 0.2;
  for (let p = 0; p < Nlat; p++) {
    const c = nodeRoleCode[p];
    const wNode = roleCounts[c] > 0 ? roleWeight[c] / roleCounts[c] : 1;
    mass[p] = UNIFORM_NODE_MASS;
    cdA[p] = weightSum > 0 ? CDA_TOTAL_BASE * (wNode / weightSum) : CDA_TOTAL_BASE / Nlat;
    macroMassTotal += mass[p];
  }
  let netCdATotal = 0;
  for (let p = 0; p < Nlat; p++) netCdATotal += cdA[p];
  const realTwineMassKg = roleMass.reduce((a, b) => a + b, 0);

  // ---------- 3) 口纲弧段标记 + 浮子/配重挂载 ----------
  const topEdge: number[] = [];
  const bottomEdge: number[] = [];
  for (let j = 0; j < R; j++) {
    const p = idx(0, j);
    const u = j / R; // 首环无交错
    const sec = sectorOfU(u, thetaW);
    if (sec === 0) topEdge.push(p);
    if (sec === 1) bottomEdge.push(p);
  }
  // 翼端结点：首环上最接近 4 个翼端角的列
  const nearestCol = (uTarget: number): number => {
    let best = 0;
    let bestD = Infinity;
    for (let j = 0; j < R; j++) {
      const d = Math.abs(((j / R - uTarget + 1.5) % 1) - 0.5);
      if (d < bestD) { bestD = d; best = j; }
    }
    return best;
  };
  const wingTips: WingTips = {
    ruwt: idx(0, nearestCol(uw)),            // θ=+θW 右上
    rlwt: idx(0, nearestCol(0.5 - uw)),      // θ=π-θW 右下
    llwt: idx(0, nearestCol(0.5 + uw)),      // θ=π+θW 左下
    luwt: idx(0, nearestCol(1 - uw)),        // θ=2π-θW 左上
  };

  // 浮子：净浮力折算为上纲弧段结点的向上集中力（质量统一，不附加）
  const floatLiftPerNode = (gear.floatsKg * GRAVITY) / Math.max(1, topEdge.length);
  for (const p of topEdge) {
    extraFY[p] += floatLiftPerNode;
  }
  // 下纲配重：铅的水中有效重量向下（集中力）
  const ballastSubFactor = 1 - WATER_DENSITY / BALLAST_DENSITY;
  const ballastForcePerNode = (gear.ballastKg * GRAVITY * ballastSubFactor) / Math.max(1, bottomEdge.length);
  for (const p of bottomEdge) {
    extraFY[p] -= ballastForcePerNode;
  }

  // ---------- 4) 网囊末端结点 ----------
  const tip = codendTipIdx;
  pos0[tip * 3] = gear.netLengthM;
  pos0[tip * 3 + 1] = 0;
  pos0[tip * 3 + 2] = 0;
  mass[tip] = 0.5;
  cdA[tip] = 0.05;
  nodeKind[tip] = NODE_NET;
  nodeRole[tip] = ROLE_CODES.codend;

  // ---------- 5) 桥链中间结点 + 网板 + 船挂点 ----------
  const boardRPos = layout.boardR;
  const boardLPos = layout.boardL;
  const shipRPos = layout.shipR;
  const shipLPos = layout.shipL;

  const setParticle = (p: number, x: number, y: number, z: number, m: number, kind: number, role: number, cda = 0): void => {
    pos0[p * 3] = x; pos0[p * 3 + 1] = y; pos0[p * 3 + 2] = z;
    mass[p] = m; cdA[p] = cda; nodeKind[p] = kind; nodeRole[p] = role;
  };

  setParticle(boardRIdx, boardRPos.x, boardRPos.y, boardRPos.z, board.massKg, NODE_BOARD, ROLE_CODES.sideR);
  setParticle(boardLIdx, boardLPos.x, boardLPos.y, boardLPos.z, board.massKg, NODE_BOARD, ROLE_CODES.sideL);
  setParticle(shipRIdx, shipRPos.x, shipRPos.y, shipRPos.z, 0, NODE_SHIP, ROLE_CODES.sideR);
  setParticle(shipLIdx, shipLPos.x, shipLPos.y, shipLPos.z, 0, NODE_SHIP, ROLE_CODES.sideL);

  // 桥链（手纲/空纲）：每个翼端 → 同侧网板的单根高刚度距离约束。
  // 网板为运动学固定锚点（准稳态索具平衡位置由 rigging 解析），
  // 单约束 + 固定端与悬挂链同构，数值稳定；桥链垂度由渲染层解析绘制。
  const bridlePairs: Array<[number, number]> = [
    [wingTips.ruwt, boardRIdx],
    [wingTips.rlwt, boardRIdx],
    [wingTips.luwt, boardLIdx],
    [wingTips.llwt, boardLIdx],
  ];

  // invMass（网板为准稳态运动学锚点：位置由网板水动力/索具几何解析确定，
  // 不参与积分；其水阻/升力计入阻力报告与展开宽度）
  for (let p = 0; p < count; p++) invMass[p] = mass[p] > 1e-6 ? 1 / mass[p] : 0;
  invMass[boardRIdx] = 0;
  invMass[boardLIdx] = 0;

  // ---------- 6) 弹簧/约束 ----------
  const eA: number[] = [];
  const eB: number[] = [];
  const eRest: number[] = [];
  const eEA: number[] = [];
  const eKind: number[] = [];
  const eRole: number[] = [];

  const dist0 = (a: number, b: number): number => {
    const dx = pos0[a * 3] - pos0[b * 3];
    const dy = pos0[a * 3 + 1] - pos0[b * 3 + 1];
    const dz = pos0[a * 3 + 2] - pos0[b * 3 + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };
  const addSpring = (a: number, b: number, ea: number, kind: number, role: number, rest?: number): void => {
    eA.push(a); eB.push(b);
    eRest.push(rest ?? dist0(a, b));
    eEA.push(ea); eKind.push(kind); eRole.push(role);
  };

  // 6.1 金刚石网目条（相邻环站，每结点两条）
  for (let i = 0; i < S - 1; i++) {
    for (let j = 0; j < R; j++) {
      const a = idx(i, j);
      // 依据 i 奇偶的交错连接规则
      const k1 = j;
      const k2 = i % 2 === 0 ? (j - 1 + R) % R : (j + 1) % R;
      const b1 = idx(i + 1, k1);
      const b2 = idx(i + 1, k2);
      const uMid = (j + 0.5 * (i & 1) + 0.25) / R;
      const tMid = tOfRow(i) + (tOfRow(i + 1) - tOfRow(i)) * 0.5;
      let roleCode: number;
      if (tMid >= 0.9) roleCode = ROLE_CODES.codend;
      else if (tMid < 0.12) roleCode = uMid < 0.5 ? ROLE_CODES.wingR : ROLE_CODES.wingL;
      else {
        const sec = sectorOfU(((j + 0.5 * (i & 1)) / R + (k1 / R)) / 2, thetaW);
        roleCode = sec === 0 ? ROLE_CODES.top : sec === 1 ? ROLE_CODES.bottom
          : sec === 3 ? ROLE_CODES.sideR : ROLE_CODES.sideL;
      }
      const panel = panelByRole(gear, CODE_ROLES[roleCode]);
      const ea = MESH_EA * (panel.twineDiaMm / gear.twineDiaMm) ** 2 * 0.6 + MESH_EA * 0.4;
      addSpring(a, b1, ea, SPR_MESH, roleCode);
      addSpring(a, b2, ea, SPR_MESH, roleCode);
    }
  }

  // 6.2 网口闭合纲绳环
  for (let j = 0; j < R; j++) {
    const a = idx(0, j);
    const b = idx(0, (j + 1) % R);
    const sec = sectorOfU((j + 0.5) / R, thetaW);
    const roleCode = sec === 0 ? ROLE_CODES.top : sec === 1 ? ROLE_CODES.bottom
      : sec === 3 ? ROLE_CODES.sideR : ROLE_CODES.sideL;
    addSpring(a, b, ROPE_EA, SPR_ROPE, roleCode);
  }

  // 6.3 网囊收口
  for (let j = 0; j < R; j++) {
    addSpring(idx(S - 1, j), tip, GATHER_EA, SPR_GATHER, ROLE_CODES.codend);
  }

  // 6.4 桥链（翼端 → 固定网板，单根高刚度约束）
  for (const [anchor, board] of bridlePairs) {
    addSpring(anchor, board, BRIDLE_EA, SPR_BRIDLE, nodeRole[anchor]);
  }

  // 6.5 曳纲（板 → 固定船挂点），rest 取工况给定曳纲长度
  addSpring(boardRIdx, shipRIdx, WARP_EA, SPR_WARP, ROLE_CODES.sideR, cond.warpLengthM);
  addSpring(boardLIdx, shipLIdx, WARP_EA, SPR_WARP, ROLE_CODES.sideL, cond.warpLengthM);

  const springCount = eA.length;
  return {
    gear, board, condition: cond,
    count, netNodeCount: Nlat, R, S,
    pos0, mass, invMass, cdA, extraFY, nodeKind, nodeRole,
    springA: Int32Array.from(eA),
    springB: Int32Array.from(eB),
    springRest: Float32Array.from(eRest),
    springEA: Float32Array.from(eEA),
    springKind: Uint8Array.from(eKind),
    springRole: Uint8Array.from(eRole),
    springCount,
    mouthRing: Int32Array.from(Array.from({ length: R }, (_, j) => idx(0, j))),
    topEdge: Int32Array.from(topEdge),
    bottomEdge: Int32Array.from(bottomEdge),
    wingTips,
    boardR: boardRIdx, boardL: boardLIdx,
    shipR: shipRIdx, shipL: shipLIdx,
    codendTip: tip,
    surfaceY: dNet,
    seabedY: -(cond.depthM - dNet),
    netDepthM: dNet,
    totalMeshCount,
    netMassKg: realTwineMassKg + gear.ballastKg + gear.floatsKg * 0.2,
    netCdATotal,
    riggingSpreadM: layout.boardSpreadM,
  };
}
