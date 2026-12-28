// 3D-окно: показывает сцену, даёт выбирать и двигать объекты.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { buildGeometry, buildMaterial, cleanPart, expandPart, toQuat, toDeg, vec, round, DEG } from './shapes.js?v=e1789257';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const MAX_PARTS = 1500;

export class Editor extends EventTarget {
  constructor(host) {
    super();
    this.host = host;
    this.objects = [];           // данные сцены: это и есть «файл»
    this.next = 1;
    this.nodes = new Map();      // id -> объект three.js
    this.selection = [];         // [{oid, pid?}]
    this.undoStack = []; this.redoStack = [];
    this.tweens = new Set();
    this.dirty = true;
    this.mode = 'translate';

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    host.append(r.domElement);
    r.domElement.setAttribute('aria-label', 'Трёхмерная сцена');

    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 600);
    this.camera.position.set(4.2, 3.4, 6.2);

    const sun = this.sun = new THREE.DirectionalLight('#fff4e6', 2.1);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5;
    this.scene.add(sun, sun.target);
    this.world = new THREE.Group(); this.scene.add(this.world);
    this.helpers = new THREE.Group(); this.scene.add(this.helpers);
    const floor = this.floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.2 }));
    floor.receiveShadow = true; floor.position.y = -0.002; this.scene.add(floor);
    this.grid = null;

    this.orbit = new OrbitControls(this.camera, r.domElement);
    Object.assign(this.orbit, { enableDamping: !calm.matches, dampingFactor: 0.12, maxPolarAngle: Math.PI * 0.94, minDistance: 0.4, maxDistance: 150, zoomToCursor: true });
    this.orbit.target.set(0, 0.8, 0);
    this.orbit.addEventListener('change', () => this.redraw());

    const g = this.gizmo = new TransformControls(this.camera, r.domElement);
    g.setSize(0.85);
    this.helpers.add(g.getHelper());
    g.addEventListener('change', () => this.redraw());
    g.addEventListener('objectChange', () => this.dispatchEvent(new Event('live')));
    g.addEventListener('dragging-changed', e => { this.orbit.enabled = !e.value; if (!e.value) this.readBack(); });

    this.tag = document.createElement('div'); this.tag.className = 'tag'; this.tag.hidden = true; host.append(this.tag);
    this.orbit.addEventListener('start', () => { this.follow = false; });

    this.bindPointer();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    r.setAnimationLoop(t => this.frame(t));
  }

  // ---------- отрисовка ----------
  redraw() { this.dirty = true; }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.redraw();
  }
  frame(now) {
    if (this.orbit.enabled) this.orbit.update();
    for (const t of this.tweens) {
      const k = Math.min(1, (now - (t.start ??= now)) / t.ms);
      t.step(1 - (1 - k) ** 3); this.dirty = true;
      if (k === 1) { this.tweens.delete(t); t.end?.(); }
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    if (this.tagAt) {
      const v = this.tagAt.clone().project(this.camera);
      this.tag.style.transform = `translate(${((v.x + 1) / 2 * this.host.clientWidth).toFixed(1)}px, ${((1 - v.y) / 2 * this.host.clientHeight).toFixed(1)}px) translate(-50%, calc(-100% - 8px))`;
    }
  }
  tween(ms, step, end) {
    if (calm.matches || document.hidden) { step(1); end?.(); this.redraw(); return; }
    const t = { ms, step, end }; this.tweens.add(t); return t;
  }
  theme({ line, lineStrong, accent }) {
    this.accent = accent;
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid.material.dispose(); }
    this.grid = new THREE.GridHelper(40, 40, lineStrong, line);
    this.grid.material.transparent = true; this.grid.material.opacity = 0.55; this.grid.position.y = -0.004;
    this.scene.add(this.grid);
    this.drawSelection();
  }

  // ---------- данные ----------
  id(prefix) { return prefix + this.next++; }
  find(oid) { return this.objects.find(o => o.id === oid); }
  part(oid, pid) { return this.find(oid)?.parts.find(p => p.id === pid); }
  owner(pid) { return this.objects.find(o => o.parts.some(p => p.id === pid)); }
  target(s) { return s.pid ? this.part(s.oid, s.pid) : this.find(s.oid); }
  get partCount() { return this.objects.reduce((n, o) => n + o.parts.length, 0); }

  snapshot() { return JSON.stringify({ v: 1, next: this.next, objects: this.objects }); }
  /** Проверяет файл и приводит его к безопасному виду. */
  static clean(doc) {
    const objects = []; let top = 0;
    const id = (v, p) => { const n = new RegExp(`^${p}(\\d{1,9})$`).exec(v)?.[1]; if (n) top = Math.max(top, +n); return n ? v : null; };
    for (const o of Array.isArray(doc?.objects) ? doc.objects : []) {
      const parts = (Array.isArray(o?.parts) ? o.parts : []).map(p => { const c = p && cleanPart(p); return c && { id: id(p.id, 'p'), ...c }; }).filter(Boolean);
      if (parts.length) objects.push({ id: id(o.id, 'o'), name: String(o.name || 'Объект').slice(0, 60), pos: vec(o.pos), rot: vec(o.rot, [0, 0, 0], -3600, 3600), scale: vec(o.scale, [1, 1, 1], 0.001, 500), parts });
    }
    for (const o of objects) { o.id ??= 'o' + ++top; for (const p of o.parts) p.id ??= 'p' + ++top; }
    return { objects, next: top + 1 };
  }
  load(doc, { fit = true } = {}) {
    Object.assign(this, Editor.clean(doc));
    this.selection = []; this.rebuildAll();
    this.undoStack = []; this.redoStack = []; this.saved = this.snapshot();
    this.changed(); this.select([]); if (fit) this.frameAll(true);
  }
  /** Зафиксировать изменение как один шаг отмены. */
  commit() {
    const now = this.snapshot();
    if (now === this.saved) return false;
    this.undoStack.push(this.saved); if (this.undoStack.length > 120) this.undoStack.shift();
    this.redoStack = []; this.saved = now; this.changed(); return true;
  }
  restore(state) {
    const d = JSON.parse(state);
    this.objects = d.objects; this.next = d.next; this.saved = state;
    this.selection = this.selection.filter(s => this.target(s));
    this.rebuildAll(); this.changed(); this.select(this.selection);
  }
  undo() { if (!this.undoStack.length) return false; this.redoStack.push(this.saved); this.restore(this.undoStack.pop()); return true; }
  redo() { if (!this.redoStack.length) return false; this.undoStack.push(this.saved); this.restore(this.redoStack.pop()); return true; }
  changed() { this.dispatchEvent(new Event('change')); this.drawSelection(); }

  // ---------- three.js-узлы ----------
  place(node, d) { node.position.set(...d.pos); node.quaternion.copy(toQuat(d.rot)); node.scale.set(...d.scale); node.updateMatrixWorld(true); }
  dropNode(id) {
    const n = this.nodes.get(id); if (!n) return;
    n.traverse(m => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); this.nodes.delete(m.userData.pid); } });
    n.removeFromParent(); this.nodes.delete(id);
  }
  buildPart(o, p, pop = false) {
    this.dropNode(p.id);
    const mesh = new THREE.Mesh(buildGeometry(p), buildMaterial(p));
    mesh.userData = { oid: o.id, pid: p.id };
    mesh.castShadow = p.finish !== 'glass'; mesh.receiveShadow = true;
    this.place(mesh, p);
    this.nodes.get(o.id).add(mesh); this.nodes.set(p.id, mesh);
    if (pop) { const s = mesh.scale.clone(); mesh.scale.multiplyScalar(0.01); this.tween(380, k => mesh.scale.copy(s).multiplyScalar(Math.max(0.01, k)), () => this.drawSelection()); }
    this.redraw();
  }
  buildObject(o) {
    this.dropNode(o.id);
    const g = new THREE.Group(); g.userData = { oid: o.id };
    this.nodes.set(o.id, g); this.world.add(g); this.place(g, o);
    o.parts.forEach(p => this.buildPart(o, p));
  }
  rebuildAll() {
    this.gizmo.detach();
    for (const n of [...this.world.children]) this.dropNode(n.userData.oid);
    this.tweens.clear();
    this.objects.forEach(o => this.buildObject(o)); this.redraw();
  }
  /** Точная рамка объекта в мире. */
  bounds(ids = this.objects.map(o => o.id)) {
    const box = new THREE.Box3();
    for (const id of ids) {
      const n = this.nodes.get(id); if (!n) continue;
      n.updateWorldMatrix(true, true); box.expandByObject(n, true);
    }
    return box;
  }

  // ---------- команды ИИ ----------
  /** Рамка и подпись вокруг деталей, которые строятся прямо сейчас. */
  mark(ids, name) {
    this.unmark();
    const box = new THREE.Box3(), at = new THREE.Object3D();
    for (const id of ids) {
      const mesh = this.nodes.get(id), p = mesh && this.part(mesh.userData.oid, id); if (!p) continue;
      this.place(at, p); mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox.clone().applyMatrix4(at.matrixWorld).applyMatrix4(mesh.parent.matrixWorld));
    }
    if (box.isEmpty()) return;
    box.expandByScalar(0.015);
    this.marker = new THREE.Box3Helper(box, this.accent); this.helpers.add(this.marker);
    this.tagAt = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
    this.tag.textContent = name; this.tag.hidden = false; this.redraw();
  }
  unmark() {
    if (this.marker) { this.marker.removeFromParent(); this.marker.geometry.dispose(); this.marker.material.dispose(); this.marker = null; }
    this.tagAt = null; this.tag.hidden = true; this.redraw();
  }
  /** Камера держит в кадре то, что строится, пока её не тронули мышкой. */
  track(oid) {
    if (!this.follow) return;
    let box = this.bounds([oid]); if (box.isEmpty()) return;
    box = box.expandByScalar(0.25);
    if (this.trackBox && this.trackBox.containsBox(box)) return;
    this.trackBox = this.trackBox ? this.trackBox.union(box) : box.clone();
    this.fly(this.camera.position.clone().sub(this.orbit.target), this.trackBox.clone());
  }
  startBatch() { this.follow = true; this.trackBox = null; this.batch = { cur: null, fresh: new Map(), added: 0, edited: 0, step: null }; return this.batch; }
  apply(cmd) {
    const b = this.batch, op = cmd.op;
    b.step = null;
    if (op === 'object') {
      const known = this.find(cmd.id);
      if (known) { b.cur = known; return this.apply({ ...cmd, op: 'edit', parts: undefined }); }
      const o = { id: this.id('o'), name: String(cmd.name || 'Объект').slice(0, 60), pos: vec(cmd.pos), rot: vec(cmd.rot), scale: vec(cmd.scale, [1, 1, 1], 0.001, 500), parts: [] };
      if (!cmd.pos) { const x = this.freeX(); o.pos = [x, 0, 0]; }
      b.fresh.set(o, !!cmd.pos); b.cur = o;
      this.objects.push(o); this.buildObject(o);
    } else if (op === 'part' || op === 'add') {
      const list = expandPart(cmd); if (!list.length) return null;
      let o = this.find(cmd.object) || b.cur;
      if (!o) { this.apply({ op: 'object', name: 'Объект' }); o = b.cur; }
      b.step = { ids: [], oid: o.id };
      for (const p of list) {
        if (this.partCount >= MAX_PARTS) break;
        p.id = this.id('p'); o.parts.push(p); this.buildPart(o, p, true); b.added++; b.step.ids.push(p.id);
      }
      return cmd.name || null;
    } else if (op === 'edit' || op === 'update') {
      const o = this.find(cmd.id);
      if (o) {
        if (cmd.name) o.name = String(cmd.name).slice(0, 60);
        if (cmd.pos) o.pos = vec(cmd.pos, o.pos); if (cmd.rot) o.rot = vec(cmd.rot, o.rot);
        if (cmd.scale) o.scale = vec(cmd.scale, o.scale, 0.001, 500);
        if (cmd.color || cmd.finish) for (const p of o.parts) { Object.assign(p, cleanPart({ ...p, ...(cmd.color && { color: cmd.color }), ...(cmd.finish && { finish: cmd.finish }) })); this.buildPart(o, p); }
        this.place(this.nodes.get(o.id), o); b.edited++; b.step = { ids: o.parts.map(p => p.id), oid: o.id }; this.redraw(); return o.name;
      }
      const host = this.owner(cmd.id), p = host && this.part(host.id, cmd.id);
      if (!p) return null;
      const { op: _, id, mirror, repeat, ...fields } = cmd;
      const next = cleanPart({ ...p, ...fields }); if (!next) return null;
      for (const k of Object.keys(p)) if (k !== 'id') delete p[k];
      Object.assign(p, next); this.buildPart(host, p, true); b.edited++; b.step = { ids: [p.id], oid: host.id }; return p.name;
    } else if (op === 'delete' || op === 'remove') {
      if (this.remove([this.find(cmd.id) ? { oid: cmd.id } : { oid: this.owner(cmd.id)?.id, pid: cmd.id }])) b.edited++;
    }
    return null;
  }
  endBatch(complete = true) {
    const b = this.batch; this.batch = null; this.unmark(); this.follow = false;
    for (const t of this.tweens) t.step(1);
    this.tweens.clear();
    for (const [o, placed] of b.fresh) {
      if (!o.parts.length) { this.dropNode(o.id); this.objects = this.objects.filter(x => x !== o); b.fresh.delete(o); continue; }
      if (placed) continue;
      const box = this.bounds([o.id]), rest = this.bounds(this.objects.filter(x => x !== o && !(b.fresh.has(x) && this.objects.indexOf(x) > this.objects.indexOf(o))).map(x => x.id));
      if (complete || box.min.y < 0) o.pos[1] = round(o.pos[1] - box.min.y); // поставить на пол; недостроенное не опускаем
      if (!rest.isEmpty()) o.pos[0] = round(o.pos[0] + rest.max.x + 0.6 - box.min.x);
      this.place(this.nodes.get(o.id), o);
    }
    this.redraw();
    const fresh = [...b.fresh.keys()].map(o => ({ oid: o.id }));
    this.selection = this.selection.filter(s => this.target(s));
    if (fresh.length) this.selection = fresh.slice(-1);
    this.commit(); this.select(this.selection);
    if (fresh.length) this.frameAll();
    return b;
  }
  freeX() { const b = this.bounds(); return b.isEmpty() ? 0 : round(b.max.x + 1.6); }

  // ---------- действия пользователя ----------
  addShape(raw, name) {
    const o = { id: this.id('o'), name, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], parts: [{ id: this.id('p'), ...cleanPart({ ...raw, name }) }] };
    const x = this.freeX();
    this.objects.push(o); this.buildObject(o);
    const box = this.bounds([o.id]);
    o.pos = [x ? round(x - 1.2 - box.min.x) : 0, round(-box.min.y), 0];
    this.place(this.nodes.get(o.id), o);
    this.commit(); this.select([{ oid: o.id }]); this.reveal(o.id);
  }
  remove(list = this.selection) {
    let n = 0;
    for (const s of list) {
      const o = this.find(s.oid); if (!o) continue;
      if (s.pid) { const i = o.parts.findIndex(p => p.id === s.pid); if (i < 0) continue; o.parts.splice(i, 1); this.dropNode(s.pid); n++; }
      if (!s.pid || (!o.parts.length && !this.batch)) { this.dropNode(o.id); this.objects = this.objects.filter(x => x !== o); n++; }
    }
    this.selection = this.selection.filter(s => this.target(s));
    this.gizmo.detach(); this.redraw(); return n;
  }
  duplicate() {
    const made = [];
    for (const s of this.selection) {
      const o = this.find(s.oid);
      if (s.pid) {
        const p = structuredClone(this.part(s.oid, s.pid)); p.id = this.id('p'); p.pos[0] = round(p.pos[0] + Math.max(0.15, p.size[0] * p.scale[0] * 0.6));
        o.parts.push(p); this.buildPart(o, p); made.push({ oid: o.id, pid: p.id });
      } else {
        const c = structuredClone(o); c.id = this.id('o'); c.parts.forEach(p => { p.id = this.id('p'); });
        const b = this.bounds([o.id]); c.pos[0] = round(c.pos[0] + b.max.x - b.min.x + 0.3);
        this.objects.push(c); this.buildObject(c); made.push({ oid: c.id });
      }
    }
    this.commit(); this.select(made);
  }
  toFloor() {
    for (const s of this.selection.filter(s => !s.pid)) { const o = this.find(s.oid); o.pos[1] = round(o.pos[1] - this.bounds([o.id]).min.y); this.place(this.nodes.get(o.id), o); }
    this.commit();
  }
  turn(axis, deg) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...{ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis]), deg * DEG);
    for (const s of this.selection) { const d = this.target(s); d.rot = toDeg(q.clone().multiply(toQuat(d.rot))); this.place(this.nodes.get(s.pid || s.oid), d); }
    this.commit();
  }
  setTransform(field, value) {
    for (const s of this.selection) { const d = this.target(s); d[field] = value(d[field]).map(round); this.place(this.nodes.get(s.pid || s.oid), d); }
    this.drawSelection(); this.redraw();
  }
  paint(props) {
    for (const s of this.selection) {
      const o = this.find(s.oid);
      for (const p of s.pid ? [this.part(s.oid, s.pid)] : o.parts) {
        Object.assign(p, props);
        const m = this.nodes.get(p.id); m.material.dispose(); m.material = buildMaterial(p); m.castShadow = p.finish !== 'glass';
      }
    }
    this.redraw();
  }
  /** Склеить несколько объектов в один. */
  merge() {
    const ids = [...new Set(this.selection.map(s => s.oid))]; if (ids.length < 2) return;
    const a = this.find(ids[0]), inv = this.nodes.get(a.id).matrixWorld.clone().invert();
    for (const id of ids.slice(1)) {
      const o = this.find(id);
      for (const p of o.parts) {
        const m = inv.clone().multiply(this.nodes.get(p.id).matrixWorld), t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        m.decompose(t, q, s); p.pos = t.toArray().map(round); p.rot = toDeg(q); p.scale = s.toArray().map(v => Math.max(0.001, round(Math.abs(v)))); a.parts.push(p);
      }
      this.objects = this.objects.filter(x => x !== o);
    }
    this.rebuildAll(); this.commit(); this.select([{ oid: a.id }]);
  }

  // ---------- выбор ----------
  select(list) {
    this.selection = list.filter(s => this.target(s));
    const one = this.selection.length === 1 && this.selection[0];
    if (one && this.mode !== 'none') { this.gizmo.attach(this.nodes.get(one.pid || one.oid)); this.gizmo.setMode(this.mode); this.gizmo.setSpace(this.mode === 'scale' ? 'local' : 'world'); } else this.gizmo.detach();
    this.drawSelection(); this.dispatchEvent(new Event('select'));
  }
  setMode(m) { this.mode = m; this.select(this.selection); }
  setSnap(on) { this.snap = on; this.gizmo.setTranslationSnap(on ? 0.25 : null); this.gizmo.setRotationSnap(on ? 15 * DEG : null); this.gizmo.setScaleSnap(on ? 0.1 : null); }
  drawSelection() {
    this.frames?.forEach(f => { f.removeFromParent(); f.geometry.dispose(); f.material.dispose(); });
    this.frames = this.selection.map(s => {
      const node = this.nodes.get(s.pid || s.oid); if (!node) return null;
      const box = new THREE.Box3();
      if (node.isMesh) { node.geometry.computeBoundingBox(); box.copy(node.geometry.boundingBox); }
      else for (const m of node.children) { m.geometry.computeBoundingBox(); m.updateMatrix(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrix)); }
      const size = box.getSize(new THREE.Vector3()).multiplyScalar(1.02).addScalar(0.02);
      const base = new THREE.BoxGeometry(size.x, size.y, size.z), geo = new THREE.EdgesGeometry(base); base.dispose();
      const f = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: this.accent, transparent: true, opacity: 0.9 }));
      f.raycast = () => {}; f.matrixAutoUpdate = false; f.userData = { node, c: box.getCenter(new THREE.Vector3()) };
      const m = new THREE.Matrix4().makeTranslation(f.userData.c);
      f.onBeforeRender = () => {}; f.updateMatrixWorld = () => { f.matrixWorld.multiplyMatrices(node.matrixWorld, m); };
      this.helpers.add(f); return f;
    }).filter(Boolean);
    this.redraw();
  }
  readBack() {
    for (const s of this.selection) {
      const n = this.nodes.get(s.pid || s.oid), d = this.target(s); if (!n || !d) continue;
      d.pos = n.position.toArray().map(round); d.rot = toDeg(n.quaternion); d.scale = n.scale.toArray().map(v => Math.max(0.01, round(Math.abs(v))));
      this.place(n, d);
    }
    this.commit(); this.redraw();
  }
  hit(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
    (this.ray ??= new THREE.Raycaster()).setFromCamera(v, this.camera);
    return this.ray.intersectObjects(this.world.children, true)[0];
  }
  bindPointer() {
    const el = this.renderer.domElement;
    let down = null, drag = null;
    // capture: успеваем раньше камеры и решаем, кто получит движение мыши
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || this.gizmo.axis) { down = null; return; }
      down = { x: e.clientX, y: e.clientY, hit: this.hit(e) };
      const u = down.hit?.object.userData;
      const s = this.selection.length === 1 && this.selection[0];
      if (!s || !u || e.shiftKey || this.locked || (s.pid ? s.pid !== u.pid : s.oid !== u.oid)) return;
      const node = this.nodes.get(s.pid || s.oid), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -down.hit.point.y);
      drag = { node, plane, from: down.hit.point.clone(), pos: node.getWorldPosition(new THREE.Vector3()), moved: false };
      this.orbit.enabled = false; el.setPointerCapture(e.pointerId);
    }, true);
    el.addEventListener('pointermove', e => {
      if (!drag) { if (!e.buttons) el.style.cursor = this.gizmo.axis || (this.selection.length && this.isSelected(this.hit(e))) ? 'grab' : ''; return; }
      if (!drag.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return;
      drag.moved = true; el.style.cursor = 'grabbing'; this.hit(e);
      const p = this.ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
      if (!p || p.distanceTo(this.camera.position) > 200) return;
      const w = drag.pos.clone().add(p.sub(drag.from)); w.y = drag.pos.y;
      if (this.snap) { w.x = Math.round(w.x * 4) / 4; w.z = Math.round(w.z * 4) / 4; }
      drag.node.position.copy(drag.node.parent.worldToLocal(w)); drag.node.updateMatrixWorld(true); this.redraw(); this.dispatchEvent(new Event('live'));
    }, true);
    const finish = e => {
      if (drag) { this.orbit.enabled = true; const moved = drag.moved; drag = null; el.style.cursor = ''; if (moved) { down = null; this.readBack(); return; } }
      if (!down || e.type === 'pointercancel' || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) { down = null; return; }
      const u = down.hit?.object.userData; down = null;
      if (this.locked) return;
      if (!u) { if (!e.shiftKey) this.select([]); return; }
      if (e.shiftKey) {
        const have = this.selection.some(s => !s.pid && s.oid === u.oid), objs = this.selection.filter(s => !s.pid);
        return this.select(have ? objs.filter(s => s.oid !== u.oid) : [...objs, { oid: u.oid }]);
      }
      // Внутри выбранного объекта клик по другой детали выбирает её, если мы уже работаем с деталями.
      const inside = this.selection.length === 1 && this.selection[0].pid && this.selection[0].oid === u.oid;
      this.select([inside ? { oid: u.oid, pid: u.pid } : { oid: u.oid }]);
    };
    el.addEventListener('pointerup', finish, true); el.addEventListener('pointercancel', finish, true);
    el.addEventListener('dblclick', e => { const u = !this.locked && this.hit(e)?.object.userData; if (u && !this.gizmo.dragging) this.select([{ oid: u.oid, pid: u.pid }]); });
  }
  isSelected(h) { const u = h?.object.userData, s = this.selection[0]; return !!u && (s.pid ? s.pid === u.pid : s.oid === u.oid); }

  // ---------- камера ----------
  fly(dir, box = this.bounds(), instant = false) {
    if (box.isEmpty()) box = new THREE.Box3(new THREE.Vector3(-1.4, 0, -1.4), new THREE.Vector3(1.4, 1.8, 1.4));
    const s = box.getBoundingSphere(new THREE.Sphere()), half = this.camera.fov * DEG / 2;
    const dist = Math.max(1.2, s.radius) / Math.sin(Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect))) * 1.02;
    const to = s.center.clone().add(dir.clone().normalize().multiplyScalar(dist)), p0 = this.camera.position.clone(), t0 = this.orbit.target.clone();
    const reach = Math.max(6, s.radius * 2.2);
    this.sun.position.copy(s.center).add(new THREE.Vector3(0.45, 1, 0.6).multiplyScalar(reach * 1.4)); this.sun.target.position.copy(s.center);
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: reach * 5 }); this.sun.shadow.camera.updateProjectionMatrix();
    const step = k => { this.camera.position.lerpVectors(p0, to, k); this.orbit.target.lerpVectors(t0, s.center, k); this.orbit.update(); };
    this.tweens.delete(this.flight);
    if (instant) { step(1); this.redraw(); } else this.flight = this.tween(520, step);
  }
  frameAll(instant) { this.fly(new THREE.Vector3(0.62, 0.42, 1), undefined, instant); }
  reveal(oid) {
    // Отъезжаем, только если новый объект не виден
    const f = new THREE.Frustum().setFromProjectionMatrix(this.camera.projectionMatrix.clone().multiply(this.camera.matrixWorldInverse)), b = this.bounds([oid]);
    if (!f.containsPoint(b.min) || !f.containsPoint(b.max)) this.frameAll();
  }
  view(name) {
    if (name === 'all') return this.frameAll();
    this.fly(new THREE.Vector3(...{ front: [0, 0.08, 1], side: [1, 0.08, 0.001], top: [0, 1, 0.001] }[name]));
  }

  // ---------- сохранение ----------
  picture(w = 1600, h = 1200, bg = null) {
    const r = this.renderer, cam = this.camera.clone(); cam.aspect = w / h; cam.updateProjectionMatrix();
    const pr = r.getPixelRatio();
    this.helpers.visible = false; if (this.grid) this.grid.visible = false; const old = this.scene.background; if (bg) this.scene.background = new THREE.Color(bg);
    r.setPixelRatio(1); r.setSize(w, h, false); r.render(this.scene, cam);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(r.domElement, 0, 0);
    this.helpers.visible = true; if (this.grid) this.grid.visible = true; this.scene.background = old; r.setPixelRatio(pr); this.resize(); r.render(this.scene, this.camera);
    return c;
  }
  async file(ext) {
    const root = new THREE.Group(); root.name = 'Forma';
    for (const o of this.objects) { const g = this.nodes.get(o.id).clone(true); g.name = o.name; g.userData = {}; g.children.forEach((m, i) => { m.name = o.parts.find(p => p.id === m.userData.pid)?.name || 'part' + i; m.userData = {}; }); root.add(g); }
    if (ext === 'glb') { root.updateMatrixWorld(true); return new Blob([await new GLTFExporter().parseAsync(root, { binary: true })]); }
    // Для 3D-печати: ось Z вверх, 1 клетка = 2 см
    root.rotation.x = Math.PI / 2; root.scale.setScalar(20); root.updateMatrixWorld(true);
    return new Blob([new STLExporter().parse(root, { binary: true })]);
  }
}
