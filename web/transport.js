// Связь с локальным сервером. В версии для сайта этот файл заменяет site/transport.js.
export const WEB = false;

export async function api(path, body = {}) {
  let r;
  try {
    r = await fetch('/api/' + path, { method: 'POST', headers: { 'X-Forma-Token': window.FORMA_TOKEN }, body: body instanceof Blob ? body : JSON.stringify(body) });
  } catch { throw Object.assign(new Error('Приложение потеряло связь со своим сервером. Закройте окно и откройте Forma снова.'), { detail: '' }); }
  const j = await r.json();
  if (j.error) throw Object.assign(new Error(j.error), { detail: j.detail });
  return j;
}

export async function streamChat(body, signal, on) {
  const r = await fetch('/api/chat', { method: 'POST', signal, headers: { 'X-Forma-Token': window.FORMA_TOKEN }, body: JSON.stringify(body) });
  if (!r.ok) throw Object.assign(new Error((await r.json()).error || 'Ошибка'), { detail: '' });
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', done = false;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buf += value;
    const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) {
      const ev = JSON.parse(l);
      if (ev.e) throw Object.assign(new Error(ev.e), { detail: ev.detail });
      if (ev.d) done = ev.d; else on(ev);
    }
  }
  if (!done) throw Object.assign(new Error('Связь с моделью оборвалась. Попробуйте ещё раз.'), { detail: '' });
  return done;
}
