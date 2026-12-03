// ============================================================
// 极简 DOM 构建工具（无框架）：h(tag, props, ...children)
// ============================================================

export type Child = Node | string | number | null | undefined | false;
export type StyleObj = Record<string, string | number>;
export interface HProps {
  class?: string;
  className?: string;
  id?: string;
  style?: string | StyleObj;
  attrs?: Record<string, string | number | boolean | undefined | null>;
  on?: Record<string, EventListenerOrEventListenerObject>;
  html?: string;
  text?: string;
  value?: string | number;
  checked?: boolean;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  [key: string]: unknown;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: HProps | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    if (props.class) el.className = props.class;
    if (props.className) el.className += (el.className ? ' ' : '') + props.className;
    if (props.id) el.id = props.id;
    if (props.style) {
      if (typeof props.style === 'string') el.setAttribute('style', props.style);
      else {
        for (const [k, v] of Object.entries(props.style)) {
          // CSSOM 字符串属性赋值会自动把数字转为字符串（如 fontWeight:700）
          (el.style as unknown as Record<string, string>)[k] = String(v);
        }
      }
    }
    if (props.attrs) {
      for (const [k, v] of Object.entries(props.attrs)) {
        if (v === undefined || v === null || v === false) continue;
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    if (props.on) {
      for (const [ev, fn] of Object.entries(props.on)) el.addEventListener(ev, fn as EventListener);
    }
    if (props.html !== undefined) el.innerHTML = props.html;
    if (props.text !== undefined) el.textContent = props.text;
    if (props.value !== undefined && (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) {
      (el as HTMLInputElement).value = String(props.value);
    }
    if (props.checked !== undefined && el instanceof HTMLInputElement) el.checked = props.checked;
    if (props.disabled !== undefined) (el as HTMLButtonElement).disabled = props.disabled;
    if (props.placeholder !== undefined && el instanceof HTMLInputElement) el.placeholder = props.placeholder;
    if (props.title !== undefined) el.title = props.title;
    // 其余 data-* / 标准属性
    for (const [k, v] of Object.entries(props)) {
      if (['class', 'className', 'id', 'style', 'attrs', 'on', 'html', 'text', 'value', 'checked', 'disabled', 'placeholder', 'title'].includes(k)) continue;
      if (k.startsWith('data-') || k.startsWith('aria-')) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function mount(parent: HTMLElement | string, child: Node): HTMLElement {
  const p = typeof parent === 'string' ? document.querySelector<HTMLElement>(parent)! : parent;
  p.appendChild(child);
  return p;
}

// ---------- Toast ----------
let toastHost: HTMLDivElement | null = null;
export function toast(message: string, kind: 'info' | 'ok' | 'err' | 'warn' = 'info', ms = 3200): void {
  if (!toastHost) {
    toastHost = h('div', { class: 'toast-host' });
    document.body.appendChild(toastHost);
  }
  const icon = kind === 'ok' ? '✓' : kind === 'err' ? '⚠' : kind === 'warn' ? '!' : 'ℹ';
  const t = h('div', { class: `toast toast-${kind}`, }, h('span', { class: 'toast-icon' }, icon), h('span', null, message));
  toastHost.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  window.setTimeout(() => {
    t.classList.remove('show');
    window.setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------- 模态确认 ----------
export function confirmDialog(title: string, body: string, okText = '确认删除'): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = h('div', { class: 'modal-overlay' });
    const close = (val: boolean): void => {
      overlay.remove();
      resolve(val);
    };
    const modal = h('div', { class: 'modal' },
      h('div', { class: 'modal-title' }, title),
      h('div', { class: 'modal-body' }, body),
      h('div', { class: 'modal-actions' },
        h('button', {
          class: 'btn btn-ghost',
          on: { click: () => close(false) },
        }, '取消'),
        h('button', {
          class: 'btn btn-danger',
          on: { click: () => close(true) },
        }, okText),
      ),
    );
    overlay.appendChild(modal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(false); });
    document.body.appendChild(overlay);
  });
}

// ---------- 表单控件 ----------
/** 根据 min/max/value 更新滑块轨道填充比例（CSS 变量 --fill） */
export function paintSlider(input: HTMLInputElement): void {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const v = Number(input.value);
  const pct = max > min ? ((v - min) / (max - min)) * 100 : 50;
  input.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

export interface SliderRow {
  row: HTMLElement;
  input: HTMLInputElement;
  valueLabel: HTMLElement;
  get: () => number;
  set: (v: number) => void;
}

export function sliderRow(opts: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  digits?: number;
  onChange?: (v: number) => void;
  accent?: string;
}): SliderRow {
  const digits = opts.digits ?? (opts.step < 1 ? (opts.step < 0.1 ? 2 : 1) : 0);
  const valueLabel = h('span', { class: 'slider-value' }, `${opts.value.toFixed(digits)}${opts.unit ? ' ' + opts.unit : ''}`);
  const input = h('input', {
    class: 'slider',
    attrs: { type: 'range', min: opts.min, max: opts.max, step: opts.step, value: opts.value },
    on: {
      input: () => {
        const v = Number(input.value);
        valueLabel.textContent = `${v.toFixed(digits)}${opts.unit ? ' ' + opts.unit : ''}`;
        paintSlider(input);
        opts.onChange?.(v);
      },
    },
  }) as HTMLInputElement;
  paintSlider(input);
  const row = h('label', { class: 'slider-row' },
    h('span', { class: 'slider-label' }, opts.label),
    h('span', { class: 'slider-control' }, input, valueLabel),
  );
  return {
    row,
    input,
    valueLabel,
    get: () => Number(input.value),
    set: (v: number) => {
      input.value = String(v);
      valueLabel.textContent = `${v.toFixed(digits)}${opts.unit ? ' ' + opts.unit : ''}`;
      paintSlider(input);
    },
  };
}

export function textField(label: string, value: string, onInput?: (v: string) => void, opts: { type?: string; placeholder?: string } = {}): HTMLLabelElement {
  const input = h('input', {
    class: 'text-input',
    attrs: { type: opts.type ?? 'text', value, placeholder: opts.placeholder ?? '' },
    on: { input: () => onInput?.(input.value) },
  }) as HTMLInputElement;
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input);
}

export function numberField(label: string, value: number, onInput?: (v: number) => void, opts: { min?: number; max?: number; step?: number; unit?: string } = {}): HTMLLabelElement {
  const input = h('input', {
    class: 'text-input',
    attrs: { type: 'number', value, min: opts.min, max: opts.max, step: opts.step ?? 'any' },
    on: { input: () => onInput?.(Number(input.value)) },
  }) as HTMLInputElement;
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label + (opts.unit ? `（${opts.unit}）` : '')), input);
}

export function selectField<T extends string>(label: string, options: Array<{ value: T; label: string }>, value: T, onChange?: (v: T) => void): HTMLLabelElement {
  const sel = h('select', { class: 'text-input select' }) as HTMLSelectElement;
  for (const o of options) {
    const opt = h('option', { attrs: { value: o.value }, text: o.label });
    if (o.value === value) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => onChange?.(sel.value as T));
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), sel);
}

export function badge(text: string, tone: 'blue' | 'green' | 'amber' | 'red' | 'gray' | 'purple' = 'gray'): HTMLElement {
  return h('span', { class: `badge badge-${tone}` }, text);
}

export function button(label: string, onClick: () => void, variant: 'primary' | 'ghost' | 'danger' | 'success' = 'primary', icon?: string): HTMLButtonElement {
  return h('button', {
    class: `btn btn-${variant}`,
    on: { click: (e) => { e.stopPropagation(); onClick(); } },
  }, icon ? h('span', { class: 'btn-icon' }, icon) : null, label) as HTMLButtonElement;
}

/** 下载文本文件 */
export function downloadText(filename: string, content: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
