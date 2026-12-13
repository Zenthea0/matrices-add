// Petit utilitaire de construction de la page. Le texte est toujours inséré comme texte,
// jamais comme HTML (les listes collées sont donc sans danger).
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, children);
  // la valeur d'une liste déroulante s'applique après l'ajout des options
  if (tag === 'select' && props && props.value !== undefined) el.value = props.value;
  return el;
}
function add(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) add(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
let uid = 0;
export function field(label, control) {
  control.id = control.id || `f${++uid}`;
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
}
export function tabs(items, current, pick, cls = 'tabs') {
  return h('div', { class: cls }, items.map(([key, label]) =>
    h('button', { type: 'button', class: 'tab', 'aria-pressed': String(key === current), onClick: () => pick(key) }, label)));
}
export function dialog(content, onClose) {
  const d = h('dialog', {}, content);
  d.addEventListener('close', () => { d.remove(); onClose?.(); });
  document.body.append(d);
  d.showModal();
  return d;
}
