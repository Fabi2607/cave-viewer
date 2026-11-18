// Small DOM builders for the viewer panel (rows, switches, buttons, segmented controls).

export function el(tag, props = {}) {
  return Object.assign(document.createElement(tag), props);
}

export function makeSection(title) {
  const s = el('section', { className: 'panel-section' });
  s.append(el('h3', { textContent: title }));
  return s;
}

export function makeButton(label, key, title) {
  const b = el('button', { className: 'btn', title: title ?? '' });
  b.append(el('span', { textContent: label }));
  if (key) b.append(el('kbd', { textContent: key }));
  return b;
}

/** Label + switch row; the label text is the row's first child. */
export function makeSwitchRow(label, checked, onChange) {
  const row = el('label', { className: 'switch-row' });
  const cb = el('input', { type: 'checkbox', className: 'switch', checked });
  cb.addEventListener('change', () => onChange(cb.checked));
  row.append(el('span', { className: 'row-label', textContent: label }), cb);
  return row;
}

/** Visibility switch for a scene object, plus a container for its sub-controls (hidden while off). */
export function makeLayerToggle(label, obj) {
  const sub = el('div', { className: 'sub-ctrls' });
  const row = makeSwitchRow(label, obj.visible !== false, on => {
    obj.visible = on;
    sub.hidden = !on;
  });
  sub.hidden = obj.visible === false;
  return { row, sub };
}

export function makeSegmented(options, initial, onChange) {
  const wrap = el('div', { className: 'segmented', role: 'group' });
  let current = initial;
  const buttons = options.map(([value, text]) => {
    const b = el('button', { textContent: text });
    b.addEventListener('click', () => {
      if (value === current) return;
      set(value);
      onChange(value);
    });
    wrap.append(b);
    return [value, b];
  });
  function set(value) {
    current = value;
    for (const [v, b] of buttons) {
      b.classList.toggle('active', v === value);
      b.setAttribute('aria-pressed', String(v === value));
    }
  }
  set(initial);
  return { el: wrap, set, value: () => current };
}

export function makeCtrlRow(label, ...controls) {
  const row = el('div', { className: 'ctrl-row' });
  row.append(el('span', { className: 'ctrl-label', textContent: label }), ...controls);
  return row;
}

export function makeRange(min, max, step, value) {
  return el('input', { type: 'range', min, max, step, value });
}

export function makeValSpan(text) {
  return el('span', { className: 'ctrl-val', textContent: text });
}
