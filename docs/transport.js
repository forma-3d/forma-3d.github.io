// Версия для сайта: сервера нет, браузер сам обращается к платформам ИИ.
// Ключи и настройки лежат в localStorage, проекты в IndexedDB этого браузера.
import { PROVIDERS, NOT_CHAT } from './providers.js?v=e1789257';

export const WEB = true;
const BY_ID = new Map(PROVIDERS.map(p => [p.id, p]));
const skip = new RegExp(NOT_CHAT, 'i');

class UserError extends Error { constructor(text, detail = '', status = 0) { super(text); this.detail = detail; this.status = status; } }

// ---------- хранение ----------
const read = name => { try { const v = JSON.parse(localStorage.getItem('forma.' + name)); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const write = (name, v) => { try { localStorage.setItem('forma.' + name, JSON.stringify(v)); } catch { throw new UserError('Браузер не даёт сохранить данные. Проверьте, что вы не в приватном окне.'); } };

let opening;
const db = () => opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('forma', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'name' }); r.result.createObjectStore('misc'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => { opening = null; no(new UserError('Браузер не даёт хранить проекты. Проверьте, что вы не в приватном окне.')); };
});
async function idb(store, mode, run) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode), q = run(t.objectStore(store));
    t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(new UserError('Не получилось сохранить: в браузере закончилось место.'));
  });
}
const safeName = (s, fallback = 'модель') => String(s ?? '').replace(/[\x00-\x1f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 60) || fallback;

// ---------- запросы к ИИ ----------
function customUrl(raw) {
  let u; const text = String(raw || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  try { u = new URL(text); } catch { u = null; }
  if (!u || !/^https?:$/.test(u.protocol) || u.username || u.search || u.hash) throw new UserError('Адрес должен выглядеть так: http://localhost:11434/v1');
  if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new UserError('С сайта можно обращаться к адресам https:// или к модели на этом же компьютере (localhost).');
  return text;
}
function access(id) {
  const p = BY_ID.get(id); if (!p) throw new UserError('Эта платформа на сайте недоступна.');
  const key = read('keys')[id] || '', base = p.base || read('settings').custom_url || '';
  if (id === 'custom' ? !base : !key) throw new UserError(id === 'custom' ? 'Сначала укажите адрес модели.' : `Нет ключа для ${p.name}. Добавьте его в разделе «API-ключи».`, '', 401);
  return { p, key, base };
}
async function call(a, path, body, signal, retry = true) {
  const { p, key, base } = a, t0 = Date.now();
  const headers = {};
  if (p.kind === 'anthropic') Object.assign(headers, { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
  else if (key) headers.Authorization = `Bearer ${key}`;
  if (body) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'strict-origin' });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    const sec = Math.round((Date.now() - t0) / 1000);
    // Обрыв после долгого ожидания: модель думала, а соединение закрылось. Пробуем ещё один раз.
    if (retry && sec >= 5) return call(a, path, body, signal, false);
    if (sec >= 10) throw new UserError(`${p.name} не ответил за ${sec} с. Попробуйте ещё раз или возьмите модель побыстрее.`, String(e.message));
    throw new UserError(p.id === 'custom' ? `Модель не отвечает. Проверьте адрес и что она запущена. Она должна разрешать запросы с этого сайта: для Ollama запустите её с OLLAMA_ORIGINS=${location.origin}` : `Не получилось связаться с ${p.name}. Проверьте интернет и блокировщик рекламы.`, String(e.message));
  }
  if (!r.ok) throw explain(p, r.status, await r.text().catch(() => ''));
  return r;
}
function errorText(raw) {
  try {
    let j = JSON.parse(raw); if (Array.isArray(j)) j = j[0];
    const e = j?.error ?? j;
    return (typeof e === 'object' && e ? `${e.message || e.detail || JSON.stringify(e)} ${e.metadata?.raw || ''}` : String(e)).trim().slice(0, 600);
  } catch { return raw.replace(/<[^>]+>/g, ' ').trim().slice(0, 300); }
}
function explain(p, code, raw) {
  const detail = errorText(raw), low = detail.toLowerCase(), has = (...w) => w.some(x => low.includes(x)), n = p.name;
  const text = has('location is not supported', 'unsupported_country', 'not available in your') ? `${n} не работает в вашей стране. Попробуйте другую платформу, например OpenRouter.`
    : code === 401 || has('api key not valid', 'valid api key', 'invalid api key', 'incorrect api key', 'api_key_invalid') ? `Ключ ${n} не подошёл. Скопируйте его ещё раз целиком, без пробелов.`
    : code === 402 || has('insufficient', 'credit balance') ? `На счёте ${n} нет денег. Выберите бесплатную модель или другую платформу.`
    : code === 403 ? `${n} не пускает к этой модели. Выберите другую модель или проверьте ключ.`
    : code === 404 ? 'Этой модели больше нет. Выберите другую в списке.'
    : code === 413 || has('too large', 'context length') ? 'Запрос слишком большой для этой модели. Возьмите другую модель или упростите сцену.'
    : code === 429 ? 'Бесплатный лимит на сейчас закончился. Подождите минуту или выберите другую модель.'
    : [500, 502, 503, 504, 529].includes(code) ? `${n} сейчас перегружен. Попробуйте ещё раз или возьмите другую модель.`
    : `${n} вернул ошибку ${code}.`;
  return new UserError(text, detail, code);
}
async function listModels(id) {
  const a = access(id), { p } = a;
  let data; const r = await call(a, p.kind === 'anthropic' ? '/models?limit=1000' : '/models');
  try { data = await r.json(); } catch { throw new UserError('По этому адресу отвечает не ИИ. Проверьте адрес.'); }
  const items = Array.isArray(data) ? data : data?.data, out = [], seen = new Set(), rule = p.free_models;
  for (const m of Array.isArray(items) ? items : []) {
    const mid = String(m?.id || '').replace(/^models\//, '');
    if (!mid || seen.has(mid) || mid.startsWith('~') || skip.test(mid)) continue;
    const kinds = m.architecture?.output_modalities; if (kinds && String(kinds) !== 'text') continue;
    seen.add(mid);
    out.push({ id: mid, name: String(m.display_name || m.name || mid).replace(/^models\//, '').replace(/\s*\(free\)$/, ''), best: p.best.includes(mid), created: +m.created || 0,
      free: rule === 'all' || (Array.isArray(rule) && rule.includes(mid)) || (rule === ':free' && (mid.endsWith(':free') || mid === 'openrouter/free')) });
  }
  const rank = m => m.best ? p.best.indexOf(m.id) : 99;
  return out.sort((x, y) => rank(x) - rank(y) || y.free - x.free || y.created - x.created || (x.id < y.id ? -1 : 1));
}

const publicState = () => {
  const keys = read('keys'), st = read('settings');
  return { model: st.model, effort: st.effort || 'normal', custom_url: st.custom_url || '', providers: PROVIDERS.map(p => {
    const k = keys[p.id] || '';
    return { ...p, ready: p.id === 'custom' ? !!st.custom_url : !!k, masked: k.length > 12 ? '••••' + k.slice(-4) : k ? '••••' : '' };
  }) };
};

// ---------- команды, которые зовёт приложение ----------
const actions = {
  state: publicState,
  ping: () => ({}),
  settings: b => { write('settings', { ...read('settings'), ...b }); return {}; },
  async key_save({ provider, key, url }) {
    const p = BY_ID.get(provider), oldKeys = read('keys'), oldSet = read('settings');
    if (!p) throw new UserError('Эта платформа на сайте недоступна.');
    key = String(key || '').replace(/\s+/g, '').replace(/^["']+|["']+$/g, '');
    if (/[^\x21-\x7e]/.test(key)) throw new UserError('В ключе есть лишние символы. Скопируйте его ещё раз.');
    if (provider === 'custom') write('settings', { ...oldSet, custom_url: customUrl(url) });
    else if (!key) throw new UserError('Вставьте ключ в поле.');
    if (key) write('keys', { ...oldKeys, [provider]: key });
    try {
      if (p.check) await call(access(provider), p.check);
      const models = await listModels(provider);
      return { state: publicState(), models };
    } catch (e) {
      if ([429, 500, 502, 503, 504, 529].includes(e.status)) return { state: publicState(), models: [], warn: e.message };
      write('keys', oldKeys); write('settings', oldSet); throw e;
    }
  },
  key_delete({ provider }) {
    const keys = read('keys'), st = read('settings');
    delete keys[provider]; if (provider === 'custom') delete st.custom_url; if (st.model?.provider === provider) delete st.model;
    write('keys', keys); write('settings', st); return { state: publicState() };
  },
  models: async ({ provider }) => ({ models: await listModels(provider) }),
  open: ({ provider }) => { const u = BY_ID.get(provider)?.url; if (u) window.open(u, '_blank', 'noopener'); return {}; },
  'autosave/load': async () => ({ doc: await idb('misc', 'readonly', s => s.get('autosave')) }),
  'autosave/save': async ({ doc }) => { await idb('misc', 'readwrite', s => s.put(doc, 'autosave')); return {}; },
  'projects/list': async () => ({ projects: (await idb('projects', 'readonly', s => s.getAll())).map(({ name, thumb, time }) => ({ name, thumb, time })).sort((a, b) => b.time - a.time) }),
  async 'projects/save'({ name, doc, thumb, overwrite }) {
    name = safeName(name, 'Без названия');
    if (!overwrite && await idb('projects', 'readonly', s => s.get(name))) return { exists: true, name };
    await idb('projects', 'readwrite', s => s.put({ name, doc, thumb, time: Date.now() })); return { name };
  },
  async 'projects/load'({ name }) { const p = await idb('projects', 'readonly', s => s.get(name)); if (!p) throw new UserError('Не нашёл этот проект.'); return { doc: p.doc }; },
  'projects/delete': async ({ name }) => { await idb('projects', 'readwrite', s => s.delete(name)); return {}; },
};
export async function api(path, body = {}) {
  if (path.startsWith('export?')) {
    const q = new URLSearchParams(path.slice(7)), file = `${safeName(q.get('name'))}.${q.get('ext')}`, a = document.createElement('a');
    a.href = URL.createObjectURL(body); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return { path: file };
  }
  return actions[path](body);
}

async function* sse(r) {
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += value; const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) {
      if (!l.startsWith('data:')) continue;
      const d = l.slice(5).trim(); if (d === '[DONE]') return;
      let j; try { j = JSON.parse(d); } catch { continue; }
      if (j && typeof j === 'object') yield j;
    }
  }
}
// Настройки размышлений, которые платформа не понимает, убираем по одному. Возвращает [ответ, удалось ли выставить глубину].
async function askModel(a, path, model, body, effort, signal) {
  const extras = Object.assign({}, ...Object.entries(a.p.extra || {}).filter(([k]) => model.startsWith(k)).map(([, v]) => v));
  const levels = a.p.effort?.[effort] || [], tries = [...levels.map(l => ({ ...body, ...extras, ...l })), ...(Object.keys(extras).length ? [{ ...body, ...extras }] : []), body];
  for (let i = 0; ; i++) {
    try { return [await call(a, path, tries[i], signal), !levels.length || i < levels.length]; } catch (e) { if (i === tries.length - 1 || ![400, 422].includes(e.status) || e.message.startsWith('Ключ')) throw e; }
  }
}
export async function streamChat({ provider, model, system, prompt, effort }, signal, on) {
  const a = access(provider), { p } = a; let reason = 'stop';
  const parts = async (r, step) => { try { for await (const ev of sse(r)) step(ev); } catch (e) { if (e.name === 'AbortError' || e instanceof UserError) throw e; throw new UserError('Связь с моделью оборвалась. Попробуйте ещё раз.', String(e.message)); } };
  if (p.kind === 'anthropic') {
    const [r, tuned] = await askModel(a, '/messages', model, { model, max_tokens: p.max_tokens, stream: true, system, messages: [{ role: 'user', content: prompt }] }, effort, signal);
    if (!tuned) on({ x: 1 });
    await parts(r, ev => {
      if (ev.type === 'content_block_delta') on(ev.delta?.type === 'text_delta' ? { t: ev.delta.text } : { r: ev.delta?.thinking || '' });
      else if (ev.type === 'message_delta') reason = { max_tokens: 'length', refusal: 'refusal' }[ev.delta?.stop_reason] || 'stop';
      else if (ev.type === 'error') throw explain(p, { overloaded_error: 529, rate_limit_error: 429 }[ev.error?.type] || 500, JSON.stringify(ev));
    });
    return reason;
  }
  const body = { model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] };
  for (const f of ['max_tokens', 'max_completion_tokens']) if (p[f]) body[f] = p[f];
  const [r, tuned] = await askModel(a, '/chat/completions', model, body, effort, signal);
  if (!tuned) on({ x: 1 });
  await parts(r, ev => {
    if (ev.error) throw explain(p, Number.isInteger(ev.error.code) ? ev.error.code : 500, JSON.stringify(ev));
    for (const c of ev.choices || []) {
      const d = c.delta || {};
      const thought = d.reasoning || d.reasoning_content;
      if (d.content) on(d.extra_content?.google?.thought ? { r: d.content } : { t: d.content });
      else if (thought || d.reasoning_details) on({ r: typeof thought === 'string' ? thought : '' });
      reason = c.finish_reason || reason;
    }
  });
  return reason;
}
