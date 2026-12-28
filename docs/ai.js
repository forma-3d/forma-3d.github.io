// Общение с моделью: инструкция, описание сцены и разбор ответа на лету.

export const SYSTEM = `You are a 3D modeller inside a simple 3D editor. You build and edit models by printing commands, ONE JSON object per line (JSONL). No markdown, no code fences, no comments, nothing else.

COMMANDS
{"op":"object","name":"Стул"}  start a new object; following parts belong to it. Optional "pos":[x,y,z] only if the user asked for a specific place.
{"op":"part","name":"Сиденье","shape":"box","size":[w,h,d],"pos":[x,y,z],"rot":[x,y,z],"color":"#rrggbb","finish":"plastic"}
{"op":"part","object":"o3", ...}  add a part to an existing object.
{"op":"edit","id":"p12","color":"#ff0000"}  change only the listed fields of an existing part (p..) or object (o..; fields name,pos,rot,scale).
{"op":"delete","id":"p12"}
{"op":"say","text":"..."}  exactly one, the last line: one short sentence about what you did.

SPACE  Y is up, the floor is y=0, the front of a model faces +Z, +X is right. Rotations are degrees. "pos" is the CENTRE of a part, relative to its object. A normal object is about 2 units big and stands on the floor.

SHAPES  "size" is always the full bounding box [width x, height y, depth z] before rotation.
box (round 0..1 softens edges, default 0.1), sphere, dome (flat side down), cylinder (top = top/bottom width ratio; sides 3..16 = faceted prism), cone (sides 4 = pyramid), capsule (upright), torus (lies flat like a donut; height = thickness), roof (triangular prism, ridge along Z), wedge (ramp, tall side at -X), star and heart (stand upright, facing Z)
lathe: "points":[[radius,y],...] profile spun around Y: vases, bottles, bowls, wheels. Ignores size.
extrude: "points":[[x,y],...] outline, "depth": thickness along Z: wings, fins, letters, leaves. Ignores size.
tube: "points":[[x,y,z],...], "radius", optional "closed":true: tails, handles, wires, smiles. Ignores size.
For cylinder, cone, capsule and box you may give "from":[x,y,z],"to":[x,y,z] instead of pos and rot: the part stretches between the points, size gives only the thickness [w,_,d]. Best for legs, arms, branches, beams.

SAVE LINES
"mirror":true  also adds the copy mirrored to the other side (x -> -x): eyes, ears, legs, wings, wheels.
"repeat":{"count":8,"axis":"y"}  copies around the axis through [0,0,0] (optional "center","angle"): petals, spokes, columns.
"repeat":{"count":5,"step":[0.3,0,0]}  copies in a row: steps, fence, windows.

FINISH  matte, plastic, metal, glass, glow.

QUALITY
- First think about the silhouette and proportions, then print large masses, then details.
- Parts must touch or overlap slightly. Nothing floats. Small details (eyes, buttons, windows) must stick out of the surface, not hide inside: compute where the surface is.
- Usually 12-45 lines. Add the details that make the thing recognisable. Choose the shape that fits the real object; avoid stacks of plain boxes.
- Use 3-6 realistic colours that work together. Default to a realistic, well-designed look unless the user wants another style.
- If the user asks to change something, use edit/delete/part on the existing ids and touch only what is needed. "Selected" is what the user means by "it" or "this". If they ask for a new thing, use object.
- Names and "say" are in the user's language. Numbers have at most 3 decimals.

EXAMPLE (request: "настольная лампа")
{"op":"object","name":"Настольная лампа"}
{"op":"part","name":"Основание","shape":"cylinder","size":[0.95,0.1,0.95],"pos":[0,0.05,0],"color":"#2b2e33","finish":"metal"}
{"op":"part","name":"Нижнее плечо","shape":"capsule","from":[0,0.1,0],"to":[-0.45,1.05,0],"size":[0.07,1,0.07],"color":"#c9a35c","finish":"metal"}
{"op":"part","name":"Шарнир","shape":"sphere","size":[0.16,0.16,0.16],"pos":[-0.45,1.05,0],"color":"#2b2e33"}
{"op":"part","name":"Верхнее плечо","shape":"capsule","from":[-0.45,1.05,0],"to":[0.3,1.75,0],"size":[0.07,1,0.07],"color":"#c9a35c","finish":"metal"}
{"op":"part","name":"Абажур","shape":"lathe","points":[[0.09,0.2],[0.15,0.18],[0.4,-0.2],[0.38,-0.2],[0.13,0.15]],"pos":[0.4,1.62,0],"rot":[0,0,20],"color":"#2b2e33","finish":"matte"}
{"op":"part","name":"Лампочка","shape":"sphere","size":[0.22,0.22,0.22],"pos":[0.43,1.53,0],"color":"#ffe2a6","finish":"glow"}
{"op":"say","text":"Готово: настольная лампа с двумя плечами на шарнире."}`;

const short = v => Array.isArray(v) ? v.map(short) : typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
function packPart(p) {
  const o = { id: p.id, name: p.name, shape: p.shape };
  if (!p.points) o.size = p.size;
  for (const k of ['points', 'depth', 'radius', 'top', 'sides', 'pos']) if (p[k] !== undefined) o[k] = p[k];
  if (p.rot.some(Boolean)) o.rot = p.rot;
  if (p.scale.some(s => s !== 1)) o.scale = p.scale;
  o.color = p.color; o.finish = p.finish;
  for (const k in o) o[k] = short(o[k]);
  return o;
}

export function buildPrompt({ text, objects, selection, history, limit }) {
  const chosen = new Set(selection.map(s => s.oid));
  const head = o => ({ id: o.id, name: o.name, pos: short(o.pos), rot: short(o.rot), scale: short(o.scale) });
  const lines = [];
  let used = 0;
  // Выбранное описываем подробно первым, остальное пока хватает места.
  for (const o of [...objects].sort((a, b) => chosen.has(b.id) - chosen.has(a.id))) {
    const full = JSON.stringify({ ...head(o), parts: o.parts.map(packPart) });
    const brief = JSON.stringify({ ...head(o), parts: `${o.parts.length} parts, details omitted` });
    const s = used + full.length <= limit ? full : brief;
    if (used + s.length > limit * 1.3) { lines.push('(more objects omitted)'); break; }
    used += s.length; lines.push(s);
  }
  const out = ['SCENE' + (lines.length ? '' : ': empty'), ...lines];
  if (selection.length) out.push('Selected: ' + selection.map(s => s.pid ? `part ${s.pid} of object ${s.oid}` : `object ${s.oid}`).join(', '));
  if (history.length) out.push('', 'EARLIER REQUESTS', ...history.slice(-4).map(h => `- ${h.text.slice(0, 200)}${h.say ? ' -> ' + h.say.slice(0, 160) : ''}`));
  out.push('', 'REQUEST', text);
  return out.join('\n');
}

/** Достаёт JSON-объекты из потока, даже если модель добавила ```, запятые или обернула всё в список. */
export class CommandStream {
  constructor(onCommand) { this.on = onCommand; this.buf = ''; this.pos = 0; this.start = -1; this.stack = []; this.str = false; this.esc = false; this.text = ''; this.count = 0; }
  end() { this.push('', true); }
  push(chunk, last = false) {
    this.buf += chunk;
    for (; this.pos < this.buf.length; this.pos++) {
      const c = this.buf[this.pos];
      if (this.start < 0) {
        if (c === '{') { this.start = this.pos; this.stack = ['{']; this.str = this.esc = false; } else this.text += c;
        continue;
      }
      if (this.str) {
        if (this.esc) this.esc = false; else if (c === '\\') this.esc = true; else if (c === '"') this.str = false;
        // Перенос строки внутри кавычек в JSON невозможен: модель сбилась, начинаем со следующей строки.
        if (c === '\n') { this.start = -1; this.str = false; }
        continue;
      }
      if (c === '"') this.str = true;
      else if (c === '{' || c === '[') this.stack.push(c);
      else if (c === '}' || c === ']') {
        this.stack.pop();
        if (!this.stack.length) { this.emit(this.buf.slice(this.start, this.pos + 1)); this.start = -1; }
      } else if (c === '\n' && !last && this.buf.length - this.pos < 13) return; // ждём начало следующей строки
      else if (c === '\n' && this.buf[this.pos + 1] === '{' && /^\{\s*"op"/.test(this.buf.slice(this.pos + 1, this.pos + 12))) this.start = -1;
    }
    if (this.start < 0) { this.buf = ''; this.pos = 0; }
  }
  emit(src) {
    let o;
    try { o = JSON.parse(src); } catch {
      try { o = JSON.parse(src.replace(/\/\/[^\n"]*$/gm, '').replace(/,\s*([}\]])/g, '$1')); } catch { return; }
    }
    this.flat(o);
  }
  flat(o) {
    if (!o || typeof o !== 'object') return;
    const lists = ['commands', 'ops', 'objects'].filter(k => Array.isArray(o[k]));
    if (!o.op && lists.length) return lists.forEach(k => o[k].forEach(x => this.flat(k === 'objects' && !x?.op ? { op: 'object', ...x } : x)));
    if (!o.op) o.op = Array.isArray(o.parts) ? 'object' : o.shape && !/^p\d+$/.test(o.id) ? 'part' : o.id ? 'edit' : o.text ? 'say' : '';
    if (!o.op) return;
    this.count++;
    this.on(o);
    if (o.op === 'object' && Array.isArray(o.parts)) o.parts.forEach(p => p && this.flat({ ...p, op: 'part' }));
  }
}

/** Отделяет размышления в тегах <think> или <thought> от самого ответа. */
export class ThoughtFilter {
  constructor(onText, onThought) { this.text = onText; this.thought = onThought; this.buf = ''; this.inside = false; }
  push(chunk, last = false) {
    this.buf += chunk;
    for (;;) {
      const m = (this.inside ? /<\/(?:think|thought)>/ : /<(?:think|thought)>/).exec(this.buf);
      if (!m) break;
      this.send(this.buf.slice(0, m.index)); this.buf = this.buf.slice(m.index + m[0].length); this.inside = !this.inside;
    }
    // Хвост вида «<thou» придерживаем: тег мог прийти не целиком.
    const cut = last ? -1 : this.buf.search(/<\/?[a-z]{0,8}$/), keep = cut < 0 ? this.buf.length : cut;
    this.send(this.buf.slice(0, keep)); this.buf = this.buf.slice(keep);
  }
  send(s) { if (s) (this.inside ? this.thought : this.text)(s); }
}
