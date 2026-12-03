// ============================================================
// 页面 1：网具库 —— 按网目尺寸 / 线径 / 网片拼接构建与管理网具
// ============================================================
import { h, button, badge, confirmDialog, toast, clear, numberField, textField, selectField } from '../ui/dom';
import { navigate } from '../ui/router';
import { store, uid } from '../state';
import type { GearSpec, PanelRole, PanelSpec, MaterialKind } from '../core/types';
import { MATERIAL_DENSITY } from '../core/mathutil';

const ROLE_LABEL: Record<PanelRole, string> = {
  top: '背网', bottom: '腹网', sideL: '左侧网', sideR: '右侧网', wingL: '左翼袖网', wingR: '右翼袖网', codend: '网囊',
};
const ROLE_ORDER: PanelRole[] = ['top', 'bottom', 'sideR', 'sideL', 'wingR', 'wingL', 'codend'];

function emptyPanel(role: PanelRole): PanelSpec {
  return {
    id: uid('p'), name: ROLE_LABEL[role], role,
    meshSizeMm: role === 'codend' ? 70 : 160,
    twineDiaMm: role === 'codend' ? 4.5 : 3.4,
    widthMeshes: 120, lengthMeshes: 300, cutRatio: 0.5,
  };
}

function newGearTemplate(): GearSpec {
  const now = Date.now();
  return {
    id: uid('gear'), name: '新建拖网 ' + new Date(now).toLocaleDateString('zh-CN'),
    kind: 'midwater', vessel: '未命名渔船',
    netLengthM: 100, mouthWidthDesignM: 40, mouthHeightDesignM: 9,
    meshSizeMm: 150, twineDiaMm: 3.4, material: 'PE',
    panels: ROLE_ORDER.map((r) => emptyPanel(r)),
    floatsKg: 300, ballastKg: 900, twineCd: 1.25, meshDragFactor: 2.4,
    nodeBudget: 52000, createdAt: now,
  };
}

function meshCount(g: GearSpec): number {
  return g.panels.reduce((s, p) => s + p.widthMeshes * p.lengthMeshes, 0);
}

export function mountGears(root: HTMLElement): () => void {
  root.innerHTML = '';
  const head = h('div', { class: 'page-head' },
    h('div', null,
      h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '🕸️'), '网具库'),
      h('p', { class: 'page-desc' }, '按网目尺寸、网线直径与网片拼接构建拖网；每套网具生成 ≥5 万质点的金刚石网目仿真拓扑，参数同时驱动质量、水阻与张力着色。'),
    ),
    h('div', { class: 'page-actions' },
      button('＋ 新建网具', () => { void createGear(); }, 'primary', '➕'),
    ),
  );
  const body = h('div', { class: 'grid', style: { gridTemplateColumns: '340px minmax(0,1fr)', alignItems: 'start' } },
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), '网具列表')), h('div', { class: 'card-body' }, h('div', { class: 'item-list', id: 'gear-list' }))),
    h('div', { id: 'gear-editor-slot' }),
  );
  root.append(head, body);

  const listEl = root.querySelector<HTMLElement>('#gear-list')!;
  const editorSlot = root.querySelector<HTMLElement>('#gear-editor-slot')!;
  let currentId = store.selection.gearId;
  let draft: GearSpec | null = null;

  function renderList(): void {
    clear(listEl);
    const gears = store.data?.gears ?? [];
    if (gears.length === 0) {
      listEl.appendChild(h('div', { class: 'empty-state' }, h('div', { class: 'big' }, '🕸️'), '暂无网具，点击右上角新建'));
      return;
    }
    for (const g of gears) {
      const card = h('button', {
        class: 'item-card' + (g.id === currentId ? ' active' : ''),
        attrs: { type: 'button' },
        on: { click: () => { currentId = g.id; store.select({ gearId: g.id }); openEditor(g); renderList(); } },
      },
        h('div', { class: 'ic-top' },
          h('span', { class: 'ic-name' }, g.name),
          g.builtin ? badge('内置', 'blue') : badge('自定义', 'purple'),
        ),
        h('div', { class: 'ic-meta' },
          h('span', null, `网口 ${g.mouthWidthDesignM}×${g.mouthHeightDesignM} m`),
          h('span', null, `网长 ${g.netLengthM} m`),
          h('span', null, `网目 ${g.meshSizeMm}mm / 线径 ${g.twineDiaMm}mm`),
          h('span', null, `${g.panels.length} 片网片 · ${(meshCount(g) / 10000).toFixed(1)} 万目`),
        ),
      );
      listEl.appendChild(card);
    }
  }

  function openEditor(g: GearSpec): void {
    draft = structuredClone(g);
    clear(editorSlot);
    const d = draft;

    const panelRows = h('div', { class: 'table-wrap' });
    const panelTable = h('table', { class: 'data-table' },
      h('thead', null, h('tr', null,
        h('th', null, '网片角色'), h('th', { class: 'num' }, '网目(mm)'), h('th', { class: 'num' }, '线径(mm)'),
        h('th', { class: 'num' }, '横向目数'), h('th', { class: 'num' }, '纵向目数'), h('th', { class: 'num' }, '剪裁比'), h('th', null, ''),
      )),
      h('tbody', { id: 'panel-tbody' }),
    );
    panelRows.appendChild(panelTable);

    function renderPanels(): void {
      const tb = panelTable.querySelector<HTMLElement>('#panel-tbody')!;
      clear(tb);
      d.panels.forEach((p, pi) => {
        const mm = h('input', { class: 'text-input', style: { padding: '5px 8px', fontFamily: 'var(--mono)', fontSize: '12.5px' }, attrs: { type: 'number', min: 20, max: 2000, step: 5, value: p.meshSizeMm },
          on: { input: () => { p.meshSizeMm = Number((mm as HTMLInputElement).value); } } }) as HTMLInputElement;
        const td2 = h('input', { class: 'text-input', style: { padding: '5px 8px', fontFamily: 'var(--mono)', fontSize: '12.5px' }, attrs: { type: 'number', min: 0.5, max: 20, step: 0.1, value: p.twineDiaMm },
          on: { input: () => { p.twineDiaMm = Number((td2 as HTMLInputElement).value); } } }) as HTMLInputElement;
        const wm = h('input', { class: 'text-input', style: { padding: '5px 8px', fontFamily: 'var(--mono)', fontSize: '12.5px' }, attrs: { type: 'number', min: 10, max: 2000, value: p.widthMeshes },
          on: { input: () => { p.widthMeshes = Number((wm as HTMLInputElement).value); } } }) as HTMLInputElement;
        const lm = h('input', { class: 'text-input', style: { padding: '5px 8px', fontFamily: 'var(--mono)', fontSize: '12.5px' }, attrs: { type: 'number', min: 10, max: 5000, value: p.lengthMeshes },
          on: { input: () => { p.lengthMeshes = Number((lm as HTMLInputElement).value); } } }) as HTMLInputElement;
        const cr = h('input', { class: 'text-input', style: { padding: '5px 8px', fontFamily: 'var(--mono)', fontSize: '12.5px' }, attrs: { type: 'number', min: 0, max: 1, step: 0.05, value: p.cutRatio },
          on: { input: () => { p.cutRatio = Number((cr as HTMLInputElement).value); } } }) as HTMLInputElement;
        const delBtn = h('button', { class: 'icon-btn danger', title: '删除网片', on: { click: () => { d.panels.splice(pi, 1); renderPanels(); } } }, '✕');
        tb.appendChild(h('tr', null,
          h('td', null, h('strong', null, p.name), h('div', { class: 'small muted mono' }, p.role)),
          h('td', { class: 'num' }, mm), h('td', { class: 'num' }, td2), h('td', { class: 'num' }, wm), h('td', { class: 'num' }, lm), h('td', { class: 'num' }, cr),
          h('td', null, h('div', { class: 'row-actions' }, delBtn)),
        ));
      });
    }
    renderPanels();

    const statsLine = h('div', { class: 'flow-note', id: 'gear-stats' });
    function refreshStats(): void {
      const mass = d.panels.reduce((s, p) => {
        const rho = MATERIAL_DENSITY[d.material] ?? 953;
        const dM = p.twineDiaMm / 1000;
        const len = 2 * p.widthMeshes * p.lengthMeshes * (p.meshSizeMm / 2000);
        return s + len * rho * Math.PI * (dM / 2) ** 2;
      }, 0);
      statsLine.textContent = `网目总数 ${meshCount(d).toLocaleString()} 目 ｜ 网线估算干质量 ${mass.toFixed(0)} kg ｜ 仿真生成质点 ≥ ${d.nodeBudget.toLocaleString()} 个（实际按分辨率自适应，验收网具 ≥50,000）`;
    }
    refreshStats();

    const nameField = textField('网具名称', d.name, (v) => { d.name = v; });
    const vesselField = textField('渔船 / 归属', d.vessel, (v) => { d.vessel = v; });
    const kindField = selectField<GearSpec['kind']>('网型', [
      { value: 'midwater', label: '中层拖网' }, { value: 'bottom', label: '底层拖网' }, { value: 'variable', label: '变水层拖网' },
    ], d.kind, (v) => { d.kind = v; });
    const matField = selectField<MaterialKind>('网线材料', [
      { value: 'PE', label: 'PE 聚乙烯（略浮）' }, { value: 'PA', label: 'PA 锦纶（沉水）' }, { value: 'PET', label: 'PET 聚酯' },
    ], d.material, (v) => { d.material = v; refreshStats(); });

    const lenF = numberField('网长', d.netLengthM, (v) => { d.netLengthM = v; }, { min: 20, max: 400, unit: 'm' });
    const wF = numberField('设计网口宽', d.mouthWidthDesignM, (v) => { d.mouthWidthDesignM = v; }, { min: 5, max: 120, unit: 'm' });
    const hF = numberField('设计网口高', d.mouthHeightDesignM, (v) => { d.mouthHeightDesignM = v; }, { min: 2, max: 40, unit: 'm' });
    const meshF = numberField('默认网目尺寸', d.meshSizeMm, (v) => { d.meshSizeMm = v; }, { min: 20, max: 2000, unit: 'mm' });
    const twF = numberField('默认线径', d.twineDiaMm, (v) => { d.twineDiaMm = v; }, { min: 1, max: 20, step: 0.1, unit: 'mm' });
    const floatF = numberField('上纲浮子净浮力', d.floatsKg, (v) => { d.floatsKg = v; }, { min: 0, max: 5000, unit: 'kgf' });
    const ballastF = numberField('下纲配重', d.ballastKg, (v) => { d.ballastKg = v; }, { min: 0, max: 20000, unit: 'kg' });
    const budgetF = numberField('仿真质点目标', d.nodeBudget, (v) => { d.nodeBudget = v; refreshStats(); }, { min: 8000, max: 120000, step: 1000 });

    const saveBtn = button('💾 保存网具', async () => {
      if (!d.name.trim()) { toast('请填写网具名称', 'err'); return; }
      if (d.panels.length === 0) { toast('至少保留一片网片', 'err'); return; }
      await store.saveGear(structuredClone(d));
      currentId = d.id;
      toast(`网具「${d.name}」已保存到 IndexedDB`, 'ok');
      renderList();
    }, 'success');
    const simBtn = button('🎣 在网形仿真中打开', () => {
      store.select({ gearId: d.id });
      navigate('sim');
    }, 'primary');
    const dupBtn = button('📋 复制为新网具', async () => {
      const copy = structuredClone(d);
      copy.id = uid('gear');
      copy.name = d.name + '（副本）';
      copy.builtin = false;
      copy.createdAt = Date.now();
      for (const p of copy.panels) p.id = uid('p');
      await store.saveGear(copy);
      currentId = copy.id;
      openEditor(copy);
      renderList();
      toast('已复制为新网具', 'ok');
    }, 'ghost');
    const delBtn = button('🗑 删除', async () => {
      if (d.builtin) { toast('内置示例网具不可删除，可复制后修改', 'err'); return; }
      const ok = await confirmDialog('删除网具', `确定删除网具「${d.name}」？相关工况/航次引用不会被自动删除。`, '删除');
      if (!ok) return;
      await store.deleteGear(d.id);
      const next = store.data?.gears[0];
      if (next) { currentId = next.id; openEditor(next); }
      renderList();
      toast('网具已删除', 'ok');
    }, 'danger');

    editorSlot.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, h('span', { class: 'dot' }), d.builtin ? '内置网具（参数可调整后保存）' : '网具编辑器'),
        badge(d.id, 'gray'),
      ),
      h('div', { class: 'card-body' },
        h('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '0 16px' } },
          nameField, vesselField, kindField, matField,
          lenF, wF, hF,
          meshF, twF, floatF, ballastF,
          budgetF,
        ),
        h('hr', { class: 'sep' }),
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' } },
          h('strong', { style: { fontSize: '14px' } }, '网片拼接表（按角色分区生成晶格与物理参数）'),
          button('＋ 添加网片', () => { d.panels.push(emptyPanel('top')); renderPanels(); refreshStats(); }, 'ghost', '➕'),
        ),
        panelRows,
        statsLine,
      ),
      h('div', { class: 'card-foot' }, saveBtn, simBtn, dupBtn, delBtn),
    ));
  }

  async function createGear(): Promise<void> {
    const g = newGearTemplate();
    await store.saveGear(g);
    currentId = g.id;
    renderList();
    openEditor(g);
    toast('已创建新网具模板，请填写参数并保存', 'ok');
  }

  renderList();
  const initial = store.gear(currentId) ?? store.data?.gears[0];
  if (initial) openEditor(initial);

  const unsub = store.subscribe(() => {
    renderList();
    // 若当前编辑的网具被外部（重置种子等）变更，同步编辑器
    const g = store.gear(currentId);
    if (g && (!draft || draft.id !== g.id)) openEditor(g);
  });
  return () => { unsub(); };
}
