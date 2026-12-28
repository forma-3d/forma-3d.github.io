// Связывает чат, панели и 3D-окно.
import { Editor } from './editor.js?v=e1789257';
import { SHAPES, FINISHES } from './shapes.js?v=e1789257';
import { Voice, voiceSupported } from './voice.js?v=e1789257';
import { SYSTEM, buildPrompt, CommandStream, ThoughtFilter } from './ai.js?v=e1789257';
import { WEB, api, streamChat } from './transport.js?v=e1789257';
import { DEMOS } from './demos.js?v=e1789257';

const $ = id => document.getElementById(id);
const ICONS = {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="m11.5 11.5 8-8M16 7l3 3M13.5 9.5l2 2"/>', down: '<path d="m6 9 6 6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11h-3"/>', redo: '<path d="m16 5 4 4-4 4"/><path d="M20 9H10a5.5 5.5 0 0 0 0 11h3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>', rotate: '<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 3v5h-5"/>',
  scale: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', magnet: '<path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0zM5 8h4M15 8h4"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1"/>',
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
document.querySelectorAll('i[data-i]').forEach(i => { i.outerHTML = icon(i.dataset.i); });

/** Собирает элемент. Текст всегда вставляется как текст, не как HTML. */
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v; else if (k === 'icon') e.innerHTML = icon(v);
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k.includes('-')) e.setAttribute(k, v); else e[k] = v;
  }
  e.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const plural = (n, a, b, c) => { const d = n % 10, h = n % 100; return `${n} ${d === 1 && h !== 11 ? a : d > 1 && d < 5 && (h < 12 || h > 14) ? b : c}`; };
const store = { state: null, models: new Map(), history: [], busy: null, project: '' };

// ---------- сцена ----------
let ed;
try { ed = new Editor($('view')); } catch (e) {
  $('view').append(el('p', { class: 'hint', style: 'top:45%;font-size:16px' }, 'Не получилось запустить 3D-графику. Обнови видеодрайвер и откройте Forma снова.'));
  throw e;
}
window.forma = ed; // удобно смотреть из консоли
function theme() { const c = getComputedStyle(document.documentElement), v = n => c.getPropertyValue(n).trim(); ed.theme({ line: v('--line'), lineStrong: v('--line-strong'), accent: v('--accent') }); }
theme();

let saveTimer;
ed.addEventListener('change', () => {
  $('undo').disabled = !ed.undoStack.length; $('redo').disabled = !ed.redoStack.length;
  clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 700);
  panel(); hint();
});
const autosave = () => api('autosave/save', { doc: JSON.parse(ed.snapshot()) }).catch(e => toast(e.message));
ed.addEventListener('select', () => {
  panel(); target(); hint();
  document.querySelector('.tree [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
});
ed.addEventListener('live', () => { for (const i of document.querySelectorAll('.nums input')) i.value = readNum(i); });

// ---------- голос ----------
const voice = new Voice({
  ontext: t => { const i = $('text'); i.value = t; i.scrollTop = i.scrollHeight; },
  onstate: on => { const b = $('mic'); b.setAttribute('aria-pressed', on); b.title = on ? 'Закончить' : 'Ввод голосом'; b.setAttribute('aria-label', b.title); hint(); if (!on) $('text').focus(); },
  onerror: t => toast(t),
});

// ---------- сообщения ----------
let toastTimer;
function toast(text, action, run) {
  const t = $('toast'); t.replaceChildren(el('span', {}, text), action && el('button', { onclick: () => { t.hidden = true; run(); } }, action) || '');
  t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}
function ask({ title, text = '', yes, input }) {
  $('confirmTitle').textContent = title; $('confirmText').textContent = text; $('confirmText').hidden = !text; $('confirmYes').textContent = yes;
  const i = $('confirmInput'); i.hidden = input === undefined; i.value = input ?? ''; i.setAttribute('aria-label', title); i.required = input !== undefined;
  const d = $('confirm'); d.returnValue = 'no'; d.showModal(); if (!i.hidden) i.select();
  // Enter в поле должен подтверждать, а не отменять
  i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (i.value.trim()) d.close('yes'); } };
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'yes' && (i.hidden ? true : i.value.trim())), { once: true }));
}
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); }));

function hint() {
  const s = ed.selection;
  $('hint').textContent = voice.active ? 'Говорите. Нажмите на микрофон ещё раз, чтобы закончить.' : store.busy ? 'Идёт генерация. Камеру можно вращать.' : !ed.objects.length ? 'Опишите модель слева или добавьте готовую фигуру'
    : s.length > 1 ? 'Shift + щелчок: добавить к выбору'
    : s[0]?.pid ? 'Выбрана деталь. Перетаскивайте мышью. Delete: удалить'
    : s.length ? 'Перетаскивайте объект мышью. Двойной щелчок: выбрать отдельную деталь'
    : 'Щелчок: выбрать. Левая кнопка: вращать камеру. Правая: сдвинуть. Колесо: масштаб';
  $('stats').textContent = ed.objects.length ? `${plural(ed.objects.length, 'объект', 'объекта', 'объектов')}, ${plural(ed.partCount, 'деталь', 'детали', 'деталей')}` : '';
}

// ---------- панель свойств ----------
const PALETTE = ['#ffffff', '#c9cdd2', '#8b9098', '#4b5057', '#1e2023', '#f1e4cf', '#c99b6b', '#8a5a3b', '#4a3226', '#8f1d2c', '#d23b30', '#ef7d2d', '#f0c24b', '#7da453', '#2f7a50', '#2a8f96', '#6bb7dd', '#2f62c4', '#223463', '#7650b5'];
const FIELD = { pos: ['Позиция', 0.1], rot: ['Поворот', 5], scale: ['Масштаб', 0.1] };
let uniform = true;
function readNum(i) {
  const s = ed.selection[0]; if (!s) return '';
  const n = ed.nodes.get(s.pid || s.oid), k = +i.dataset.k, f = i.dataset.f, d = ed.target(s);
  const v = f === 'pos' ? n.position.getComponent(k) : f === 'scale' ? n.scale.getComponent(k) : d.rot[k];
  return Math.round(v * 100) / 100;
}
const sect = (title, ...kids) => el('section', {}, title && el('h3', {}, title), ...kids);
function outliner() {
  const sel = ed.selection, tree = el('div', { class: 'tree' });
  const item = (s, name, color, sub) => el('button', { class: sub ? 'sub' : '', 'data-key': s.pid || s.oid, 'aria-pressed': sel.some(x => x.oid === s.oid && x.pid === s.pid), onclick: e => {
    if (store.busy) return;
    const list = sel.filter(x => !x.pid);
    ed.select(e.shiftKey && !s.pid ? (list.some(x => x.oid === s.oid) ? list.filter(x => x.oid !== s.oid) : [...list, s]) : [s]);
  } }, el('i', { class: 'dot', style: `background:${color}` }), el('span', {}, name));
  for (const o of ed.objects) {
    if (!o.parts.length) continue;
    tree.append(item({ oid: o.id, pid: undefined }, o.name, o.parts[0].color));
    if (sel.length === 1 && sel[0].oid === o.id && o.parts.length > 1) tree.append(...o.parts.map(p => item({ oid: o.id, pid: p.id }, p.name, p.color, true)));
  }
  return el('section', { class: 'out' }, el('h3', {}, 'Объекты'), tree.childElementCount ? tree : el('p', { class: 'none' }, 'Сцена пуста'));
}
function props() {
  const sel = ed.selection, s = sel[0];
  if (store.busy || !s) return [];
  if (sel.length > 1) return [sect(`Выбрано: ${plural(sel.length, 'объект', 'объекта', 'объектов')}`, el('div', { class: 'two' }, act('Объединить', () => ed.merge()), act('Дублировать', () => ed.duplicate()), act('Удалить', removeSel, 'danger')))];
  const d = ed.target(s), parts = s.pid ? [d] : ed.find(s.oid).parts, one = v => parts.every(p => p[v] === parts[0][v]) ? parts[0][v] : '';
  const col = one('color'), fin = one('finish');
  const nums = el('div', { class: 'nums' }, el('span'), ...['X', 'Y', 'Z'].map(a => el('span', { class: 'ax' }, a)));
  for (const [f, [label, step]] of Object.entries(FIELD)) nums.append(el('span', {}, label), ...[0, 1, 2].map(k => {
    const i = el('input', { type: 'number', step, 'data-key': f + k, 'aria-label': `${label} ${'XYZ'[k]}`, onchange: e => {
      const v = parseFloat(e.target.value); if (!Number.isFinite(v)) return void (e.target.value = readNum(i));
      const ok = x => f === 'scale' ? Math.max(0.01, Math.min(500, x)) : Math.max(-3600, Math.min(3600, x));
      ed.setTransform(f, a => a.map((x, n) => f === 'scale' && uniform ? ok(x * ok(v) / a[k]) : n === k ? ok(v) : x));
      setTimeout(() => ed.commit());
    } });
    i.dataset.f = f; i.dataset.k = k; i.value = readNum(i); return i;
  }));
  const setColor = c => { ed.paint({ color: c }); ed.commit(); };
  return [
    sect(s.pid ? 'Деталь' : 'Объект', el('input', { class: 'field', value: d.name, maxLength: 60, 'data-key': 'name', 'aria-label': 'Название', onchange: e => { d.name = e.target.value.trim() || d.name; setTimeout(() => ed.commit() || panel()); } })),
    sect('Трансформация', nums, el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: uniform, 'data-key': 'uniform', onchange: e => { uniform = e.target.checked; } }), 'Сохранять пропорции')),
    sect('Материал',
      el('div', { class: 'color' }, el('input', { type: 'color', value: col || '#8b9098', 'data-key': 'color', 'aria-label': 'Цвет', oninput: e => ed.paint({ color: e.target.value }), onchange: () => ed.commit() }),
        el('input', { class: 'field', value: col, placeholder: 'Разные цвета', 'data-key': 'hex', 'aria-label': 'Код цвета', spellcheck: false, onchange: e => { const v = e.target.value.trim().replace(/^#?/, '#'); if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) setTimeout(() => setColor(v.length === 4 ? '#' + [...v.slice(1)].map(x => x + x).join('').toLowerCase() : v.toLowerCase())); else e.target.value = col; } })),
      el('div', { class: 'sw' }, ...PALETTE.map(c => el('button', { style: `background:${c}`, title: c, 'data-key': c, 'aria-label': `Цвет ${c}`, 'aria-pressed': c === col, onclick: () => setColor(c) }))),
      el('label', { class: 'pair' }, el('span', {}, 'Тип'), (() => {
        const m = el('select', { 'data-key': 'finish', onchange: e => { if (e.target.value) { ed.paint({ finish: e.target.value }); ed.commit(); } } }, !fin && el('option', { value: '' }, 'Разные'), ...Object.entries(FINISHES).map(([k, n]) => el('option', { value: k }, n)));
        m.value = fin; return m;
      })())),
    sect('Действия', el('div', { class: 'two' }, act('Дублировать', () => ed.duplicate(), '', 'Ctrl+D'), !s.pid && act('На пол', () => ed.toFloor(), '', 'Поставить на уровень сетки'),
      act('Поворот 90°', () => ed.turn('y', 90)), act('Наклон 90°', () => ed.turn('x', 90)), act('Удалить', removeSel, 'danger', 'Delete'))),
  ];
}
function panel() {
  const box = $('panel'), key = box.contains(document.activeElement) && document.activeElement.dataset.key;
  const at = q => box.querySelector(q)?.scrollTop || 0, a = at('.tree'), b = at('.props');
  box.replaceChildren(outliner(), el('div', { class: 'props' }, ...props()));
  if (box.querySelector('.tree')) box.querySelector('.tree').scrollTop = a;
  box.querySelector('.props').scrollTop = b;
  if (key) box.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
const act = (name, run, cls = '', title = '') => el('button', { class: `btn ${cls}`, title, 'data-key': name, onclick: run }, name);
function removeSel() { if (!ed.selection.length) return; ed.remove(); ed.commit(); ed.select([]); toast('Удалено', 'Вернуть', () => ed.undo()); }

// ---------- кнопки сцены ----------
function modes() { document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === ed.mode)); }
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { ed.setMode(b.dataset.mode); modes(); }));
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => ed.view(b.dataset.view)));
modes();
$('snap').onclick = () => { ed.setSnap(!ed.snap); $('snap').setAttribute('aria-pressed', ed.snap); };
$('undo').onclick = () => !store.busy && ed.undo(); $('redo').onclick = () => !store.busy && ed.redo();
for (const [b, m] of [['addBtn', 'shapes'], ['saveBtn', 'saveMenu']]) $(b).onclick = () => { if (m === 'shapes') shapeMenu(); const open = $(m).hidden; closeMenus(); $(m).hidden = !open; $(b).setAttribute('aria-expanded', open); };
function closeMenus() { $('shapes').hidden = $('saveMenu').hidden = true; $('addBtn').setAttribute('aria-expanded', false); $('saveBtn').setAttribute('aria-expanded', false); }
document.addEventListener('pointerdown', e => { if (!e.target.closest('.menuwrap')) closeMenus(); }, true);

const QUICK = {
  box: { size: [1, 1, 1] }, sphere: { size: [1, 1, 1] }, cylinder: { size: [1, 1, 1] }, cone: { size: [1, 1.2, 1] }, pyramid: { shape: 'pyramid', size: [1.2, 1, 1.2] }, dome: { size: [1.2, 0.6, 1.2] },
  capsule: { size: [0.6, 1.4, 0.6] }, torus: { size: [1.3, 0.36, 1.3] }, roof: { size: [1.4, 0.8, 1.2] }, wedge: { size: [1.4, 0.8, 0.9] }, star: { size: [1.2, 1.2, 0.35] }, heart: { size: [1.1, 1.1, 0.45] },
};
function shapeMenu() {
  if ($('shapes').childElementCount) return;
  // Картинки фигур рисует сам редактор: так видно, что именно появится.
  const tmp = document.createElement('div'); tmp.style.cssText = 'width:112px;height:112px;position:fixed;left:-999px'; document.body.append(tmp);
  const mini = new Editor(tmp); mini.floor.visible = false;
  for (const [k, q] of Object.entries(QUICK)) {
    const name = k === 'pyramid' ? 'Пирамида' : SHAPES[k];
    mini.load({ objects: [{ name, parts: [{ shape: k, color: '#b9bec6', finish: 'matte', ...q }] }] });
    $('shapes').append(el('button', { onclick: () => { if (store.busy) return; closeMenus(); ed.addShape({ shape: k, color: '#b9bec6', ...q }, name); } }, el('img', { src: mini.picture(112, 112).toDataURL(), alt: '' }), name));
  }
  mini.renderer.setAnimationLoop(null); mini.renderer.dispose(); mini.renderer.forceContextLoss(); tmp.remove();
}
document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,dialog')) return;
  const ctrl = e.ctrlKey || e.metaKey, k = e.code;
  if (e.key === 'Escape') { closeMenus(); ed.select([]); }
  if (store.busy) return;
  if (ctrl && k === 'KeyZ') { e.preventDefault(); e.shiftKey ? ed.redo() : ed.undo(); }
  else if (ctrl && k === 'KeyY') { e.preventDefault(); ed.redo(); }
  else if (ctrl && k === 'KeyD') { e.preventDefault(); ed.duplicate(); }
  else if (ctrl && k === 'KeyS') { e.preventDefault(); saveProject(); }
  else if (ctrl) return;
  else if (k === 'Delete' || k === 'Backspace') removeSel();
  else if (k === 'KeyF') ed.view('all');
  else if (['Digit1', 'Digit2', 'Digit3'].includes(k)) { ed.setMode(['translate', 'rotate', 'scale'][k.at(-1) - 1]); modes(); }
});

// ---------- сохранение ----------
const niceName = () => store.project || (ed.objects.length === 1 ? ed.objects[0].name : 'Моя сцена');
const thumb = () => ed.picture(400, 300, getComputedStyle(document.documentElement).getPropertyValue('--bg-top').trim()).toDataURL('image/jpeg', 0.82);
async function saveProject() {
  if (!ed.objects.length) return toast('Сцена пуста, сохранять нечего.');
  const name = await ask({ title: 'Название проекта', yes: 'Сохранить', input: niceName() }); if (!name) return;
  try {
    const body = { name, doc: JSON.parse(ed.snapshot()), thumb: thumb(), overwrite: name === store.project };
    let r = await api('projects/save', body);
    if (r.exists) { if (!await ask({ title: 'Такой проект уже есть', text: `Заменить «${r.name}» новой версией?`, yes: 'Заменить' })) return; r = await api('projects/save', { ...body, overwrite: true }); }
    store.project = r.name; toast(`Проект «${r.name}» сохранён`);
  } catch (e) { toast(e.message); }
}
$('saveMenu').addEventListener('click', async e => {
  const kind = e.target.closest('button')?.dataset.save; if (!kind) return;
  closeMenus();
  if (kind === 'project') return saveProject();
  if (!ed.objects.length) return toast('Сцена пуста, сохранять нечего.');
  try {
    const blob = kind === 'png' ? await new Promise(r => ed.picture(1920, 1440, getComputedStyle(document.documentElement).getPropertyValue('--bg-top').trim()).toBlob(r, 'image/png')) : await ed.file(kind);
    const r = await api(`export?ext=${kind}&name=${encodeURIComponent(niceName())}`, blob);
    WEB ? toast(`Файл скачан: ${r.path}`) : toast(`Сохранено: ${r.path}`, 'Открыть папку', () => api('downloads'));
  } catch (err) { toast(err.message); }
});
$('projectsBtn').onclick = async () => {
  if (store.busy) return toast('Дождитесь конца генерации или нажмите «Стоп».');
  $('projects').showModal(); const box = $('projectList');
  try {
    const { projects } = await api('projects/list');
    if (!projects.length) return box.replaceChildren(el('p', { class: 'empty' }, 'Здесь появятся сохранённые проекты.'));
    box.replaceChildren(...projects.map(p => el('div', { class: 'card' },
      el('button', { onclick: async () => {
        if (!await leave()) return;
        try { const { doc } = await api('projects/load', { name: p.name }); ed.load(doc); store.project = p.name; store.history = []; $('projects').close(); hint(); } catch (e) { toast(e.message); }
      } }, el('img', { src: /^data:image\/jpeg;base64,/.test(p.thumb) ? p.thumb : '', alt: '' }), el('span', {}, p.name)),
      el('button', { class: 'ico', 'aria-label': `Удалить «${p.name}»`, title: 'Удалить', icon: 'trash', onclick: async () => {
        if (!await ask({ title: `Удалить «${p.name}»?`, text: WEB ? 'Вернуть его будет нельзя.' : 'Проект попадёт в корзину.', yes: 'Удалить' })) return;
        await api('projects/delete', { name: p.name }).catch(e => toast(e.message)); if (store.project === p.name) store.project = ''; $('projects').close(); $('projectsBtn').click();
      } }))));
  } catch (e) { box.replaceChildren(el('p', { class: 'bad' }, e.message)); }
};
const leave = async () => !ed.objects.length || !ed.undoStack.length || await ask({ title: 'Открыть другую сцену?', text: 'То, что сейчас на экране и не сохранено как проект, пропадёт.', yes: 'Открыть' });
$('newProject').onclick = async () => { if (!await leave()) return; ed.load({ objects: [] }); store.project = ''; store.history = []; $('projects').close(); $('log').replaceChildren(); hello(); hint(); };

// ---------- ключи ----------
const link = (p, name) => el('button', { type: 'button', class: 'btn main', onclick: () => { api('open', { provider: p.id }); if (!WEB) toast('Сайт открывается в браузере'); } }, name);
function keysView(openId, message) {
  const groups = [['Бесплатные, без банковской карты', 'yes'], ['Платные', 'paid'], ['Локальные модели', 'local']];
  $('providers').replaceChildren(...groups.flatMap(([title, kind]) => [el('h3', {}, title), ...store.state.providers.filter(p => p.free === kind).map(p => {
    const custom = p.id === 'custom', status = el('p', { role: 'status', hidden: true });
    if (p.id === openId && message) { status.hidden = false; status.className = 'good'; status.textContent = message; }
    const key = el('input', { class: 'field', type: 'password', autocomplete: 'off', spellcheck: false, placeholder: p.ready && !custom ? `Ключ сохранён: ${p.masked}` : custom ? 'Ключ (если нужен)' : 'Вставьте ключ сюда', 'aria-label': `Ключ ${p.name}` });
    const url = custom && el('input', { class: 'field', type: 'url', value: store.state.custom_url, placeholder: 'http://localhost:11434/v1', 'aria-label': 'Адрес модели' });
    const save = el('button', { class: 'btn' }, 'Сохранить и проверить');
    const form = el('form', { class: 'in', onsubmit: async e => {
      e.preventDefault(); save.disabled = true; status.hidden = false; status.className = 'note'; status.textContent = 'Проверяю…';
      try {
        const r = await api('key_save', { provider: p.id, key: key.value, url: url ? url.value : undefined });
        store.state = r.state; store.models.delete(p.id); if (r.models.length) store.models.set(p.id, r.models);
        if (!store.state.model) { const m = r.models.find(m => m.best && m.free) || r.models.find(m => m.best) || r.models[0]; if (m) await choose(p.id, m); }
        keysView(p.id, r.warn ? `Ключ сохранён, но проверить его не вышло. ${r.warn}` : `${custom ? 'Подключено' : 'Ключ работает'}. Доступно: ${plural(r.models.length, 'модель', 'модели', 'моделей')}.`); hello();
      } catch (err) { status.className = 'bad'; status.textContent = err.message + (err.detail ? ` (${err.detail.slice(0, 160)})` : ''); save.disabled = false; }
    } },
      p.steps && el('ol', {}, ...p.steps.map(s => el('li', {}, s))),
      p.url && link(p, 'Получить ключ на сайте'), url || null, key,
      el('div', { class: 'row' }, save, p.ready && el('button', { type: 'button', class: 'btn quiet danger', onclick: async () => { const r = await api('key_delete', { provider: p.id }); store.state = r.state; store.models.delete(p.id); modelLabel(); keysView(p.id); hello(); } }, custom ? 'Убрать' : 'Удалить ключ')),
      status, p.caveat && el('p', { class: 'note' }, p.caveat));
    return el('details', { class: 'prov', name: 'prov', open: p.id === openId }, el('summary', {}, el('b', {}, p.name), el('small', {}, p.note), el('span', { class: `state ${p.ready ? 'on' : ''}` }, p.ready ? 'Подключён' : 'Подключить')), form);
  })]));
}
function openKeys(id) { const ready = store.state.providers.some(p => p.ready); keysView(id || (ready ? null : 'gemini')); $('keys').showModal(); $('providers').querySelector('.prov[open] .field')?.focus(); }
$('keysBtn').onclick = () => openKeys();

// ---------- модели ----------
function modelLabel() { const m = store.state.model; $('effort').value = store.state.effort || 'normal'; $('modelName').textContent = m ? m.name || m.id : 'Выбрать модель'; $('modelBtn').title = m ? `${store.state.providers.find(p => p.id === m.provider)?.name}: ${m.id}` : ''; }
$('effort').addEventListener('change', e => { store.state.effort = e.target.value; api('settings', { effort: e.target.value }).catch(x => toast(x.message)); });
async function choose(provider, m) { store.state.model = { provider, id: m.id, name: m.name, free: m.free }; modelLabel(); await api('settings', { model: store.state.model }); }
async function modelsView() {
  const ready = store.state.providers.filter(p => p.ready), box = $('modelList');
  const draw = () => {
    const q = $('modelSearch').value.trim().toLowerCase(), paid = $('paid').checked, cur = store.state.model;
    box.replaceChildren(...ready.flatMap(p => {
      const got = store.models.get(p.id), head = el('h3', {}, p.name);
      if (!got) return [head, el('p', { class: 'note' }, 'Загружаю список…')];
      if (got instanceof Error) return [head, el('p', { class: 'bad' }, got.message)];
      const fit = got.filter(m => (paid || m.free || p.free !== 'yes') && (!q || (m.id + m.name).toLowerCase().includes(q))), list = fit.slice(0, 80);
      if (!list.length) return q ? [] : [head, el('p', { class: 'note' }, 'Подходящих моделей не нашлось.')];
      return [head, ...list.map(m => el('button', { class: 'mod', 'aria-pressed': cur?.provider === p.id && cur.id === m.id, onclick: () => { choose(p.id, m).catch(e => toast(e.message)); $('models').close(); $('text').focus(); } },
        el('span', {}, m.name), m.name !== m.id && el('small', {}, m.id), el('em', { class: m.free ? '' : 'paid' }, m.free ? (m.best ? 'Рекомендуем, бесплатно' : p.free === 'local' ? '' : 'Бесплатно') : m.best ? 'Рекомендуем, платно' : 'Платно')))
        , fit.length > 80 && el('p', { class: 'note' }, 'Показаны первые 80. Остальные найдёт поиск.')].filter(Boolean);
    }));
    if (!box.childElementCount) box.append(el('p', { class: 'empty' }, 'Ничего не нашлось.'));
  };
  $('modelSearch').oninput = $('paid').onchange = draw; draw();
  await Promise.all(ready.filter(p => !Array.isArray(store.models.get(p.id))).map(p => api('models', { provider: p.id }).then(r => store.models.set(p.id, r.models), e => store.models.set(p.id, e)).then(draw)));
}
$('modelBtn').onclick = () => { if (!store.state.providers.some(p => p.ready)) return openKeys(); $('modelSearch').value = ''; $('models').showModal(); modelsView(); };

// ---------- чат ----------
const IDEAS = ['Офисный стул на колёсиках', 'Маяк на скале', 'Спортивный автомобиль 80-х', 'Дрон с четырьмя винтами'];
function hello() {
  const log = $('log'); if (log.childElementCount && !log.querySelector('.hello')) return;
  const ready = store.state.providers.some(p => p.ready);
  const demos = el('div', { class: 'ideas' }, ...Object.keys(DEMOS).map(n => el('button', { onclick: () => demo(n) }, n)));
  log.replaceChildren(el('div', { class: 'hello' }, ...(ready ? [
    el('h2', {}, 'Генерация по описанию'), el('p', {}, 'Опишите модель обычными словами. Чтобы изменить готовую, выберите её и напишите, что поправить.'),
    el('h3', {}, 'Примеры запросов'), el('div', { class: 'ideas' }, ...IDEAS.map(t => el('button', { onclick: () => { $('text').value = t; $('text').focus(); } }, t))), el('h3', {}, 'Готовые модели'), demos,
  ] : [
    el('h2', {}, 'Подключите ИИ'), el('p', {}, 'Для генерации по описанию нужен API-ключ. Его можно получить бесплатно, без банковской карты.'),
    el('button', { class: 'btn main', onclick: () => openKeys('gemini') }, 'Получить бесплатный ключ'), el('h3', {}, 'Посмотреть без ключа'), demos,
  ])));
}
function target() {
  const s = ed.selection, t = $('target'), one = s.length === 1 && ed.target(s[0]);
  t.hidden = !s.length; if (s.length) t.replaceChildren('Изменить: ', el('b', {}, one ? one.name : plural(s.length, 'объект', 'объекта', 'объектов')));
  $('text').placeholder = s.length ? 'Что изменить? Например: сделать ножки тоньше и добавить подлокотники' : 'Опишите модель. Например: офисный стул на колёсиках, чёрный с серым';
}
const say = (...kids) => { const b = el('div', { class: 'bot' }, ...kids); $('log').append(b); down(); return b; };
const down = () => { const l = $('log'); l.scrollTop = l.scrollHeight; };

/** Показывает сборку в 3D-окне: команды встают в очередь и выполняются по одной. */
class Assembly {
  constructor(signal) {
    this.signal = signal; this.queue = []; this.steps = 0; this.thought = ''; this.t0 = Date.now(); this.last = '';
    this.batch = ed.startBatch(); clearTimeout(Assembly.hide);
    $('build').hidden = false; $('build').classList.remove('done'); $('buildSteps').replaceChildren(); $('buildThought').textContent = '';
    signal.addEventListener('abort', () => this.wake?.());
    this.tick = setInterval(() => this.title(), 500); this.title();
    this.finished = this.loop();
  }
  get status() {
    const s = Math.round((Date.now() - this.t0) / 1000);
    return this.steps ? `Шаг ${this.steps}: ${this.last}` : this.thought ? `Модель обдумывает форму, ${s} с` : `Ожидание ответа, ${s} с`;
  }
  title() { $('buildNow').textContent = this.status; this.onstatus?.(this.status); }
  think(text) {
    this.thought += text || ' '; if (this.steps) return;
    $('buildThought').replaceChildren(el('span', {}, this.thought.slice(-700).replace(/\*\*|^#+ /gm, '').replace(/\n{2,}/g, '\n').trim()));
  }
  add(cmd) { this.queue.push(cmd); this.wake?.(); }
  close() { this.closed = true; this.wake?.(); return this.finished; }
  pause(ms) { return new Promise(r => { this.wake = r; if (ms) setTimeout(r, ms); }).then(() => { this.wake = null; }); }
  async loop() {
    for (;;) {
      if (this.signal.aborted) this.queue.length = 0;
      if (!this.queue.length) { if (this.closed) break; await this.pause(); continue; }
      if (!this.step(this.queue.shift())) continue;
      // Чем длиннее очередь, тем быстрее идём. В скрытом окне не ждём вовсе.
      if (!this.signal.aborted && !document.hidden) { const end = Date.now() + Math.max(110, Math.min(650, 12000 / (this.queue.length + 1))); while (Date.now() < end && !this.signal.aborted) await this.pause(end - Date.now()); }
    }
    clearInterval(this.tick);
  }
  step(cmd) {
    let name = cmd.name;
    if (cmd.op === 'delete' || cmd.op === 'remove') name = `Убрать: ${ed.find(cmd.id)?.name || ed.part(ed.owner(cmd.id)?.id, cmd.id)?.name || cmd.id}`;
    const before = this.batch.added + this.batch.edited;
    try { name = ed.apply(cmd) || name; } catch (e) { console.warn('Пропущена команда', cmd, e); return false; }
    const n = this.batch.added + this.batch.edited - before; if (!n) return false;
    const { step } = this.batch, color = step && ed.part(step.oid, step.ids[0])?.color;
    this.steps++; this.last = name || 'Деталь'; $('buildThought').textContent = ''; this.title();
    $('buildSteps').append(el('li', {}, el('i', { class: 'dot', style: `background:${color || 'transparent'}` }), el('span', {}, cmd.op === 'edit' ? `Изменить: ${this.last}` : n > 1 && step ? `${this.last} × ${n}` : this.last)));
    while ($('buildSteps').childElementCount > 6) $('buildSteps').firstChild.remove();
    if (step?.ids.length) { ed.mark(step.ids, this.last); ed.track(step.oid); } else ed.unmark();
    return true;
  }
  /** Завершает сборку: ставит модель на пол и записывает один шаг отмены. */
  finish(complete) {
    ed.endBatch(complete); $('build').classList.add('done');
    $('buildNow').textContent = this.steps ? `${complete ? 'Готово' : 'Остановлено'}: ${plural(this.steps, 'шаг', 'шага', 'шагов')}` : 'Ничего не построено';
    Assembly.hide = setTimeout(() => { $('build').hidden = true; }, this.steps ? 3500 : 0);
  }
}

async function demo(name) {
  if (store.busy) return;
  $('log').querySelector('.hello')?.remove(); store.busy = new AbortController(); lock(true);
  const job = new Assembly(store.busy.signal); let text = '';
  for (const c of DEMOS[name]) { if (c.op === 'say') text = c.text; else job.add(structuredClone(c)); }
  await job.close(); store.busy = null; lock(false); job.finish(!job.signal.aborted); hint(); target();
  const ready = store.state.providers.some(p => p.ready);
  say(el('div', {}, text), el('small', {}, 'Встроенный пример'), !ready && el('div', { class: 'acts' }, el('button', { class: 'btn main', onclick: () => openKeys('gemini') }, 'Подключить ИИ')));
}
function lock(on) {
  ed.locked = on; if (on) ed.gizmo.detach();
  $('mic').disabled = on; $('send').textContent = on ? 'Стоп' : 'Создать'; $('send').classList.toggle('main', !on); panel(); hint();
}

async function run(text, selection = ed.selection) {
  const m = store.state.model, prov = store.state.providers.find(p => p.id === m?.provider);
  if (!prov?.ready) return openKeys();
  $('log').querySelector('.hello')?.remove(); $('log').append(el('div', { class: 'me' }, text));
  const stop = store.busy = new AbortController(), t0 = Date.now();
  const status = el('span', {}, 'Отправка запроса'), box = say(status, el('div', { class: 'prog' }), el('small', {}, m.name || m.id));
  const prompt = buildPrompt({ text, objects: ed.objects, selection, history: store.history, limit: prov.scene_chars || 12000 });
  let reply = '', error = null, finish = '', raw = '', untuned = false;
  lock(true); const job = new Assembly(stop.signal), { batch } = job; job.onstatus = s => { status.textContent = s; };
  const parser = new CommandStream(c => { if (c.op === 'say') reply = String(c.text || '').slice(0, 600); else job.add(c); });
  const filter = new ThoughtFilter(x => parser.push(x), x => job.think(x));
  try { finish = await streamChat({ provider: m.provider, model: m.id, system: SYSTEM, prompt, effort: store.state.effort }, stop.signal, ev => { if (ev.x) untuned = true; else if (ev.t) { raw += ev.t; filter.push(ev.t); } else job.think(ev.r); }); } catch (e) { if (e.name !== 'AbortError') error = e; }
  filter.push('', true); if (!error && !stop.signal.aborted && !reply && !job.steps && !job.queue.length && job.thought.includes('"op"')) parser.push(job.thought);
  parser.end(); await job.close();
  store.busy = null; lock(false); job.finish(!error && !stop.signal.aborted && finish !== 'length'); hint(); target();
  const n = batch.added + batch.edited, stopped = stop.signal.aborted, sec = Math.round((Date.now() - t0) / 1000);
  const again = label => el('button', { class: 'btn', onclick: () => { if (store.busy) return; if (n) { ed.undo(); store.history.pop(); } run(text, selection.filter(s => ed.target(s))); } }, label);
  const other = el('button', { class: 'btn', onclick: () => $('modelBtn').click() }, 'Сменить модель ИИ');
  const put = (...k) => box.replaceChildren(...k.filter(Boolean));
  const detail = error ? error.detail : !n && !stopped && !reply && `${m.id}, ${sec} с, завершение: ${finish || 'нет'}, размышлений: ${job.thought.length} зн., ответ: ${raw.trim().slice(0, 300) || 'пусто'}`;
  const info = detail && el('details', {}, el('summary', {}, 'Подробности'), detail);
  if (n) {
    store.history.push({ text, say: reply });
    const cut = error ? `Не закончено: ${error.message}` : finish === 'length' ? 'Модель упёрлась в лимит длины. Напишите «доделай», и она продолжит.' : stopped ? 'Остановлено. То, что успело появиться, осталось.' : '';
    put(el('div', {}, reply || (stopped || error ? 'Построена только часть модели.' : 'Готово!')), cut && el('small', {}, cut), untuned && el('small', {}, 'У этой модели глубину размышлений изменить нельзя, она думала как обычно.'), info,
      el('small', {}, `${plural(n, 'деталь', 'детали', 'деталей')}, ${sec} с, ${m.name || m.id}`), el('div', { class: 'acts' }, again('Ещё вариант'), el('button', { class: 'btn', onclick: () => !store.busy && ed.undo() }, 'Отменить')));
  } else if (stopped) put(el('small', {}, 'Остановлено'));
  else if (error || !reply) {
    box.classList.add('err'); $('text').value ||= text;
    const why = error ? error.message : finish === 'length' ? 'Модель слишком долго думала и не успела ничего построить.' : finish === 'refusal' ? 'Модель отказалась это делать.' : 'Модель не прислала 3D-объект. Попробуйте ещё раз или возьмите модель посильнее.';
    put(el('div', {}, why), info, el('div', { class: 'acts' }, again('Повторить'), other));
  } else { store.history.push({ text, say: reply }); put(el('div', {}, reply)); }
  down();
}
$('ask').addEventListener('submit', e => {
  e.preventDefault(); if (store.busy) return store.busy.abort();
  const t = $('text').value.trim(); if (!t) return $('text').focus();
  if (!store.state.providers.some(p => p.ready)) return openKeys('gemini');
  if (!store.state.model) return $('modelBtn').click();
  voice.cancel(); $('text').value = ''; run(t);
});
$('text').addEventListener('input', () => voice.cancel()); // начали печатать: голос больше не меняет текст
$('mic').hidden = !voiceSupported();
$('mic').addEventListener('click', () => { if (voice.active) voice.stop(); else voice.start($('text').value); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') voice.cancel(); });
$('text').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!store.busy) $('ask').requestSubmit(); } });

// ---------- старт ----------
setInterval(() => api('ping').catch(() => {}), 45000);
try {
  store.state = await api('state'); modelLabel(); hello();
  const { doc } = await api('autosave/load'); ed.load(doc || { objects: [] });
} catch (e) { toast(e.message); ed.load({ objects: [] }); }
hint(); target();
