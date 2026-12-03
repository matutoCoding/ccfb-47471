// ============================================================
// 页面 2：网板库 —— 面积 / 攻角 / 重量等档案与水动力预览
// ============================================================
import { h, button, badge, confirmDialog, toast, clear, numberField, textField, selectField } from '../ui/dom';
import { store, uid } from '../state';
import { boardHydro, boardCl, boardCd } from '../net/rigging';
import { KNOT_TO_MS } from '../core/mathutil';
import type { BoardSpec, ConditionLike } from '../core/types';

function newBoard(): BoardSpec {
  return {
    id: uid('board'), name: '新网板', kind: '矩形钢制',
    areaM2: 5, attackAngleDeg: 20, massKg: 1400, cd: 1.6, clMax: 1.15,
  };
}

export function mountBoards(root: HTMLElement): () => void {
  root.innerHTML = '';
  root.append(
    h('div', { class: 'page-head' },
      h('div', null,
        h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '🪵'), '网板库'),
        h('p', { class: 'page-desc' }, '记录网板面积、攻角、重量与水动力系数；网板升力决定展开宽度（扫海宽度），阻力计入拖曳总阻力，并驱动仿真中两舷网板的运动学锚点位置。'),
      ),
      h('div', { class: 'page-actions' }, button('＋ 新建网板', () => { void createBoard(); }, 'primary', '➕')),
    ),
  );
  const body = h('div', { class: 'grid', style: { gridTemplateColumns: '340px minmax(0,1fr)', alignItems: 'start' } },
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '网板列表')), h('div', { class: 'card-body' }, h('div', { class: 'item-list', id: 'board-list' }))),
    h('div', { id: 'board-editor-slot' }),
  );
  root.appendChild(body);

  const listEl = root.querySelector<HTMLElement>('#board-list')!;
  const editorSlot = root.querySelector<HTMLElement>('#board-editor-slot')!;
  let currentId = store.selection.boardId;
  let draft: BoardSpec | null = null;
  const previewCond: ConditionLike = { shipSpeedKn: 3.6, warpLengthM: 1300, depthM: 220, netDepthM: 0, currentSpeedMs: 0.35, currentDirDeg: 15 };

  function renderList(): void {
    clear(listEl);
    for (const b of store.data?.boards ?? []) {
      listEl.appendChild(h('button', {
        class: 'item-card' + (b.id === currentId ? ' active' : ''),
        attrs: { type: 'button' },
        on: { click: () => { currentId = b.id; store.select({ boardId: b.id }); openEditor(b); renderList(); } },
      },
        h('div', { class: 'ic-top' }, h('span', { class: 'ic-name' }, b.name), b.builtin ? badge('内置', 'blue') : badge('自定义', 'purple')),
        h('div', { class: 'ic-meta' },
          h('span', null, `面积 ${b.areaM2} m²`), h('span', null, `攻角 ${b.attackAngleDeg}°`),
          h('span', null, `质量 ${b.massKg} kg`), h('span', null, b.kind),
        ),
      ));
    }
  }

  function openEditor(b: BoardSpec): void {
    draft = structuredClone(b);
    clear(editorSlot);
    const d = draft;

    const hydroBox = h('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(3,1fr)', marginBottom: '14px' } });
    const hydroNote = h('div', { class: 'flow-note', style: { marginBottom: '12px' } });
    function refreshHydro(): void {
      const hydro = boardHydro(d, previewCond, store.gear()?.tuning ?? { dragScale: 1, floatScale: 1, ballastScale: 1, boardLiftScale: 1, boardDragScale: 1 });
      const cl = boardCl(d);
      const cd = boardCd(d);
      hydroBox.innerHTML = '';
      const items: Array<[string, string, string]> = [
        ['升力系数 Cl', cl.toFixed(2), ''],
        ['阻力系数 Cd', cd.toFixed(2), ''],
        ['单板升力', (hydro.liftN / 1000).toFixed(1), 'kN'],
        ['单板阻力', (hydro.dragN / 1000).toFixed(1), 'kN'],
        ['来流速度', hydro.flowSpeed.toFixed(2), 'm/s'],
        ['动压 q', (0.5 * 1025 * hydro.flowSpeed ** 2).toFixed(0), 'Pa'],
      ];
      for (const [label, value, unit] of items) {
        hydroBox.appendChild(h('div', { class: 'stat' },
          h('div', { class: 'stat-label' }, label),
          h('div', { class: 'stat-value', style: { fontSize: '18px' } }, value, h('span', { class: 'unit' }, unit)),
        ));
      }
      hydroNote.textContent = `预览工况：船速 ${previewCond.shipSpeedKn} kn（${(previewCond.shipSpeedKn * KNOT_TO_MS).toFixed(2)} m/s）+ 海流 ${previewCond.currentSpeedMs} m/s @ ${previewCond.currentDirDeg}°；升力曲线 Cl≈Clmax·sin(2α)。`;
    }
    refreshHydro();

    const nameF = textField('网板名称', d.name, (v) => { d.name = v; });
    const kindF = selectField<string>('类型', [
      { value: '矩形钢制', label: '矩形平板（钢制）' },
      { value: 'V 型曲面', label: 'V 型曲面（钢+木）' },
      { value: '椭圆形', label: '椭圆形机翼型' },
      { value: '双翼型', label: '双翼型网板' },
    ], d.kind, (v) => { d.kind = v; });
    const areaF = numberField('面积', d.areaM2, (v) => { d.areaM2 = v; refreshHydro(); }, { min: 0.5, max: 30, step: 0.1, unit: 'm²' });
    const angleF = numberField('攻角', d.attackAngleDeg, (v) => { d.attackAngleDeg = v; refreshHydro(); }, { min: 1, max: 45, step: 1, unit: '°' });
    const massF = numberField('空气中质量', d.massKg, (v) => { d.massKg = v; }, { min: 50, max: 10000, step: 50, unit: 'kg' });
    const cdF = numberField('本体阻力系数 Cd', d.cd, (v) => { d.cd = v; refreshHydro(); }, { min: 0.5, max: 3, step: 0.05 });
    const clF = numberField('最大升力系数 Clmax', d.clMax, (v) => { d.clMax = v; refreshHydro(); }, { min: 0.3, max: 2.5, step: 0.05 });

    const saveBtn = button('💾 保存网板', async () => {
      if (!d.name.trim()) { toast('请填写网板名称', 'err'); return; }
      await store.saveBoard(structuredClone(d));
      currentId = d.id;
      toast(`网板「${d.name}」已保存`, 'ok');
      renderList();
    }, 'success');
    const delBtn = button('🗑 删除', async () => {
      if (d.builtin) { toast('内置网板不可删除，可复制参数新建', 'err'); return; }
      const ok = await confirmDialog('删除网板', `确定删除网板「${d.name}」？`, '删除');
      if (!ok) return;
      await store.deleteBoard(d.id);
      const next = store.data?.boards[0];
      if (next) { currentId = next.id; openEditor(next); }
      renderList();
      toast('网板已删除', 'ok');
    }, 'danger');

    editorSlot.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '网板档案与水动力')),
      h('div', { class: 'card-body' },
        h('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '0 16px' } },
          nameF, kindF, areaF, angleF, massF, cdF, clF,
        ),
        h('hr', { class: 'sep' }),
        h('strong', { style: { fontSize: '13.5px', display: 'block', marginBottom: '10px' } }, '水动力预览（随面积/攻角/系数实时变化）'),
        hydroBox, hydroNote,
      ),
      h('div', { class: 'card-foot' }, saveBtn, delBtn),
    ));
  }

  async function createBoard(): Promise<void> {
    const b = newBoard();
    await store.saveBoard(b);
    currentId = b.id;
    renderList();
    openEditor(b);
    toast('已新建网板，请填写参数', 'ok');
  }

  renderList();
  const initial = store.board(currentId) ?? store.data?.boards[0];
  if (initial) openEditor(initial);
  const unsub = store.subscribe(() => renderList());
  return () => unsub();
}
