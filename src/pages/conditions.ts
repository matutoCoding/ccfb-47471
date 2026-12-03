// ============================================================
// 页面 3：拖曳工况 —— 船速 / 曳纲长度 / 水深 / 海流可调，
// 网具与网板选择，实时派生流速、网深、网板展开、曳纲角度与索具示意。
// ============================================================
import { h, button, badge, confirmDialog, toast, clear, sliderRow, selectField } from '../ui/dom';
import { navigate } from '../ui/router';
import { store, uid } from '../state';
import { computeRiggingLayout, resolveFlow, netDepthOf, boardHydro } from '../net/rigging';
import { KNOT_TO_MS } from '../core/mathutil';
import type { Condition, ConditionLike } from '../core/types';

function condToLike(c: Condition): ConditionLike {
  return {
    shipSpeedKn: c.shipSpeedKn, warpLengthM: c.warpLengthM, depthM: c.depthM,
    netDepthM: c.netDepthM, currentSpeedMs: c.currentSpeedMs, currentDirDeg: c.currentDirDeg,
  };
}

function newCondition(): Condition {
  return {
    id: uid('cond'), name: '新工况', gearId: store.selection.gearId, boardId: store.selection.boardId,
    shipSpeedKn: 3.6, warpLengthM: 1300, depthM: 220, netDepthM: 0,
    currentSpeedMs: 0.35, currentDirDeg: 15,
  };
}

export function mountConditions(root: HTMLElement): () => void {
  root.innerHTML = '';
  root.append(
    h('div', { class: 'page-head' },
      h('div', null,
        h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '🌊'), '拖曳工况'),
        h('p', { class: 'page-desc' }, '调节船速、曳纲长度、水深与海流（速度/方向），选择网具与网板；参数实时进入物理求解与索具几何解算，并可一键带入网形仿真。'),
      ),
      h('div', { class: 'page-actions' }, button('＋ 新建工况', () => { void createCond(); }, 'primary', '➕')),
    ),
  );

  const body = h('div', { class: 'grid', style: { gridTemplateColumns: '320px minmax(0,1fr)', alignItems: 'start' } },
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '工况列表')), h('div', { class: 'card-body' }, h('div', { class: 'item-list', id: 'cond-list' }))),
    h('div', { id: 'cond-editor-slot' }),
  );
  root.appendChild(body);
  const listEl = root.querySelector<HTMLElement>('#cond-list')!;
  const editorSlot = root.querySelector<HTMLElement>('#cond-editor-slot')!;
  let currentId = store.selection.conditionId;
  let draft: Condition | null = null;

  function renderList(): void {
    clear(listEl);
    for (const c of store.data?.conditions ?? []) {
      listEl.appendChild(h('button', {
        class: 'item-card' + (c.id === currentId ? ' active' : ''),
        attrs: { type: 'button' },
        on: { click: () => { currentId = c.id; store.select({ conditionId: c.id }); openEditor(c); renderList(); } },
      },
        h('div', { class: 'ic-top' }, h('span', { class: 'ic-name' }, c.name), c.builtin ? badge('内置', 'blue') : badge('自定义', 'purple')),
        h('div', { class: 'ic-meta' },
          h('span', null, `${c.shipSpeedKn} kn`), h('span', null, `曳纲 ${c.warpLengthM} m`),
          h('span', null, `水深 ${c.depthM} m`), h('span', null, `流 ${c.currentSpeedMs} m/s @ ${c.currentDirDeg}°`),
        ),
      ));
    }
  }

  /** 索具侧视示意图（SVG，参数变化时重建） */
  function schematicSvg(c: Condition): SVGSVGElement {
    const gear = store.gear(c.gearId) ?? store.data?.gears[0];
    const board = store.board(c.boardId) ?? store.data?.boards[0];
    const like = condToLike(c);
    const layout = gear && board ? computeRiggingLayout(gear, board, like, gear.tuning) : null;
    const dNet = layout?.netDepthM ?? netDepthOf(gear ?? ({} as never), like);
    const W = 760, H = 300;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.width = '100%';
    svg.style.height = 'auto';
    svg.style.display = 'block';
    const surfaceY = 42;
    const seabedY = 268;
    // 深度映射：dNet → 网口中心 y；水深 → 海床 y（线性，视觉压缩）
    const netCY = surfaceY + (dNet / Math.max(1, c.depthM)) * (seabedY - surfaceY - 30) + 15;
    const mouthX = 470;
    const mouthHalfH = Math.min(46, (gear?.mouthHeightDesignM ?? 10) * 2.6);
    const codX = 690;
    const boardX = 360;
    const boardY = netCY;
    const shipX = 80;
    const shipY = surfaceY + 6;
    const spread = layout?.boardSpreadM ?? 60;

    const parts: string[] = [];
    // 水体背景
    parts.push(`<defs><linearGradient id="waterg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0e4d7a"/><stop offset="1" stop-color="#04182e"/></linearGradient></defs>`);
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#waterg)" rx="12"/>`);
    // 海面
    parts.push(`<path d="M0 ${surfaceY} Q 60 ${surfaceY - 7} 120 ${surfaceY} T 240 ${surfaceY} T 360 ${surfaceY} T 480 ${surfaceY} T 600 ${surfaceY} T 760 ${surfaceY}" stroke="#7dd3fc" stroke-width="2" fill="none" opacity="0.8"/>`);
    // 海床
    parts.push(`<path d="M0 ${seabedY} Q 120 ${seabedY - 10} 240 ${seabedY} T 480 ${seabedY} T 760 ${seabedY} L760 ${H} L0 ${H} Z" fill="#1a2f1f" opacity="0.85"/>`);
    parts.push(`<text x="14" y="${seabedY - 6}" fill="#9fc3e8" font-size="12">海床 · 水深 ${c.depthM} m</text>`);
    // 船
    parts.push(`<g transform="translate(${shipX},${shipY})">
      <path d="M-34 0 L34 0 L24 12 L-24 12 Z" fill="#e2e8f0"/>
      <rect x="-12" y="-12" width="26" height="12" rx="2" fill="#94a3b8"/>
      <rect x="6" y="-20" width="8" height="8" fill="#cbd5e1"/>
      <text x="0" y="30" fill="#eaf6ff" font-size="12" text-anchor="middle">渔船（拖速 ${c.shipSpeedKn} kn）</text></g>`);
    // 曳纲（带垂度的曲线，概念比例）
    const sag = 26;
    parts.push(`<path d="M ${shipX + 30} ${shipY + 2} Q ${(shipX + boardX) / 2} ${(shipY + boardY) / 2 + sag} ${boardX - 14} ${boardY}" stroke="#cbd5e1" stroke-width="2.2" fill="none"/>`);
    parts.push(`<text x="${(shipX + boardX) / 2}" y="${(shipY + boardY) / 2 + sag + 16}" fill="#cbd5e1" font-size="12" text-anchor="middle">曳纲 ${c.warpLengthM} m（夹角 ${layout?.warpAngleDeg.toFixed(1) ?? '—'}°）</text>`);
    // 网板
    parts.push(`<g transform="translate(${boardX},${boardY}) rotate(${c.boardId === 'board-r42' ? -12 : -18})">
      <rect x="-9" y="-20" width="18" height="40" rx="3" fill="#f59e0b" stroke="#fde68a" stroke-width="1.5"/>
      <text x="0" y="34" fill="#fde68a" font-size="11" text-anchor="middle">网板 ${board?.areaM2 ?? 0}m² / ${c.boardId === 'board-e50' ? 26 : board?.attackAngleDeg ?? 20}°</text></g>`);
    // 桥链
    parts.push(`<line x1="${boardX + 8}" y1="${boardY - 12}" x2="${mouthX}" y2="${netCY - mouthHalfH}" stroke="#fcd34d" stroke-width="1.6"/>`);
    parts.push(`<line x1="${boardX + 8}" y1="${boardY + 12}" x2="${mouthX}" y2="${netCY + mouthHalfH}" stroke="#fcd34d" stroke-width="1.6"/>`);
    // 网衣锥（网口 → 网囊）
    const codY = netCY + 6;
    parts.push(`<path d="M ${mouthX} ${netCY - mouthHalfH} L ${codX} ${codY - 10} Q ${codX + 26} ${codY} ${codX} ${codY + 10} L ${mouthX} ${netCY + mouthHalfH} Z"
      fill="rgba(56,189,248,0.16)" stroke="#38bdf8" stroke-width="1.8"/>`);
    // 网口环（椭圆示意）
    parts.push(`<ellipse cx="${mouthX}" cy="${netCY}" rx="10" ry="${mouthHalfH}" fill="rgba(34,211,238,0.25)" stroke="#67e8f9" stroke-width="2"/>`);
    parts.push(`<text x="${mouthX + 16}" y="${netCY - mouthHalfH - 6}" fill="#a5f3fc" font-size="12">网口高 ${gear?.mouthHeightDesignM ?? 0} m（设计）</text>`);
    parts.push(`<text x="${codX - 10}" y="${codY + 30}" fill="#9fc3e8" font-size="12" text-anchor="middle">网囊 · 网长 ${gear?.netLengthM ?? 0} m</text>`);
    // 扫海宽度标注（俯视概念）
    parts.push(`<text x="${boardX}" y="${H - 12}" fill="#fcd34d" font-size="12" text-anchor="middle">两网板展开间距 ≈ ${spread.toFixed(0)} m（扫海宽度，俯视）</text>`);
    // 流向箭头
    const flow = resolveFlow(like);
    const arrows = [120, 200, 280];
    for (const ax of arrows) {
      const ay = netCY - mouthHalfH - 26;
      parts.push(`<g stroke="#7dd3fc" stroke-width="2" fill="none" opacity="0.9">
        <line x1="${ax}" y1="${ay}" x2="${ax + 34}" y2="${ay}"/><path d="M ${ax + 28} ${ay - 5} L ${ax + 36} ${ay} L ${ax + 28} ${ay + 5}"/>
      </g>`);
    }
    parts.push(`<text x="120" y="${netCY - mouthHalfH - 38}" fill="#7dd3fc" font-size="12">相对来流 ${flow.speed.toFixed(2)} m/s（船速+海流合成）</text>`);
    svg.innerHTML = parts.join('');
    return svg;
  }

  function openEditor(c: Condition): void {
    draft = structuredClone(c);
    clear(editorSlot);
    const d = draft;
    const like = (): ConditionLike => condToLike(d);

    const derived = h('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(4,1fr)', marginBottom: '14px' } });
    const schematicSlot = h('div', { class: 'card', style: { background: 'rgba(3,16,32,0.5)', marginBottom: '14px' } });
    function refreshDerived(): void {
      const gear = store.gear(d.gearId) ?? store.data?.gears[0];
      const board = store.board(d.boardId) ?? store.data?.boards[0];
      const lk = like();
      const flow = resolveFlow(lk);
      const dNet = gear ? netDepthOf(gear, lk) : 0;
      const layout = gear && board ? computeRiggingLayout(gear, board, lk, gear.tuning) : null;
      const bh = board && gear ? boardHydro(board, lk, gear.tuning) : null;
      const items: Array<[string, string, string?]> = [
        ['相对流速', flow.speed.toFixed(2), 'm/s'],
        ['网口中心深度', dNet.toFixed(0), 'm'],
        ['预估扫海宽度', layout ? layout.boardSpreadM.toFixed(1) : '—', 'm'],
        ['网板升力(单板)', bh ? (bh.liftN / 1000).toFixed(1) : '—', 'kN'],
      ];
      derived.innerHTML = '';
      for (const [label, value, unit] of items) {
        derived.appendChild(h('div', { class: 'stat' },
          h('div', { class: 'stat-label' }, label),
          h('div', { class: 'stat-value', style: { fontSize: '19px' } }, value, h('span', { class: 'unit' }, unit ?? '')),
        ));
      }
      clear(schematicSlot);
      schematicSlot.appendChild(schematicSvg(d));
    }
    refreshDerived();

    const nameF = h('div', { class: 'field' },
      h('span', { class: 'field-label' }, '工况名称'),
      (() => { const i = h('input', { class: 'text-input', attrs: { value: d.name }, on: { input: () => { d.name = i.value; } } }) as HTMLInputElement; return i; })(),
    );
    const gearSel = selectField<string>('网具', (store.data?.gears ?? []).map((g) => ({ value: g.id, label: g.name })), d.gearId, (v) => { d.gearId = v; refreshDerived(); });
    const boardSel = selectField<string>('网板', (store.data?.boards ?? []).map((b) => ({ value: b.id, label: b.name })), d.boardId, (v) => { d.boardId = v; refreshDerived(); });

    const speed = sliderRow({ label: '船速', value: d.shipSpeedKn, min: 0.5, max: 6, step: 0.1, unit: 'kn', digits: 1, onChange: () => refreshDerived() });
    speed.input.addEventListener('input', () => { d.shipSpeedKn = speed.get(); });
    const warp = sliderRow({ label: '曳纲长度', value: d.warpLengthM, min: 200, max: 2600, step: 50, unit: 'm', onChange: () => refreshDerived() });
    warp.input.addEventListener('input', () => { d.warpLengthM = warp.get(); });
    const depth = sliderRow({ label: '水深', value: d.depthM, min: 20, max: 600, step: 10, unit: 'm', onChange: () => refreshDerived() });
    depth.input.addEventListener('input', () => { d.depthM = depth.get(); });
    const curSpd = sliderRow({ label: '海流速度', value: d.currentSpeedMs, min: 0, max: 2, step: 0.05, unit: 'm/s', digits: 2, onChange: () => refreshDerived() });
    curSpd.input.addEventListener('input', () => { d.currentSpeedMs = curSpd.get(); });
    const curDir = sliderRow({ label: '海流方向（0°=沿网口→网囊增强来流，90°=右横流，180°=逆流）', value: d.currentDirDeg, min: -180, max: 180, step: 5, unit: '°', digits: 0, onChange: () => refreshDerived() });
    curDir.input.addEventListener('input', () => { d.currentDirDeg = curDir.get(); });
    const netDepth = sliderRow({ label: '网口深度（0=按网型自动推算）', value: d.netDepthM, min: 0, max: 500, step: 5, unit: 'm', onChange: () => refreshDerived() });
    netDepth.input.addEventListener('input', () => { d.netDepthM = netDepth.get(); });

    const saveBtn = button('💾 保存工况', async () => {
      if (!d.name.trim()) { toast('请填写工况名称', 'err'); return; }
      await store.saveCondition(structuredClone(d));
      currentId = d.id;
      store.select({ conditionId: d.id, gearId: d.gearId, boardId: d.boardId });
      toast(`工况「${d.name}」已保存`, 'ok');
      renderList();
    }, 'success');
    const simBtn = button('🎣 带入网形仿真', async () => {
      await store.saveCondition(structuredClone(d));
      store.select({ conditionId: d.id, gearId: d.gearId, boardId: d.boardId });
      navigate('sim');
    }, 'primary');
    const delBtn = button('🗑 删除', async () => {
      if (d.builtin) { toast('内置工况不可删除', 'err'); return; }
      const ok = await confirmDialog('删除工况', `确定删除工况「${d.name}」？`, '删除');
      if (!ok) return;
      await store.deleteCondition(d.id);
      const next = store.data?.conditions[0];
      if (next) { currentId = next.id; openEditor(next); }
      renderList();
    }, 'danger');

    editorSlot.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '工况参数与索具解算'), badge(d.builtin ? '内置' : '自定义', d.builtin ? 'blue' : 'purple')),
      h('div', { class: 'card-body' },
        h('div', { class: 'grid', style: { gridTemplateColumns: '1fr 1fr', gap: '0 16px' } }, nameF, gearSel, boardSel),
        derived,
        schematicSlot,
        speed.row, warp.row, depth.row, curSpd.row, curDir.row, netDepth.row,
        h('p', { class: 'flow-note' }, `船速换算 ${(d.shipSpeedKn * KNOT_TO_MS).toFixed(2)} m/s；海流方向相对网轴 +X（网口→网囊）。网板位置由面积/攻角/升力与曳纲几何自洽解算，仿真中作为运动学锚点。`),
      ),
      h('div', { class: 'card-foot' }, saveBtn, simBtn, delBtn),
    ));
  }

  async function createCond(): Promise<void> {
    const c = newCondition();
    await store.saveCondition(c);
    currentId = c.id;
    renderList();
    openEditor(c);
    toast('已新建工况', 'ok');
  }

  renderList();
  const initial = store.condition(currentId) ?? store.data?.conditions[0];
  if (initial) openEditor(initial);
  const unsub = store.subscribe(() => renderList());
  return () => unsub();
}
