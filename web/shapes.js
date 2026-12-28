// Превращает простые описания деталей в 3D-геометрию.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DEG = Math.PI / 180;
export const SHAPES = {
  box: 'Куб', sphere: 'Сфера', cylinder: 'Цилиндр', cone: 'Конус', dome: 'Купол', capsule: 'Капсула',
  torus: 'Тор', roof: 'Крыша', wedge: 'Клин', star: 'Звезда', heart: 'Сердце',
  lathe: 'Фигура вращения', extrude: 'Плоская фигура', tube: 'Трубка',
};
const ALIAS = {
  cube: 'box', ball: 'sphere', ellipsoid: 'sphere', hemisphere: 'dome', donut: 'torus', ring: 'torus',
  pyramid: 'cone', prism: 'cylinder', pipe: 'tube', polygon: 'extrude', revolve: 'lathe', triangle: 'roof', ramp: 'wedge',
};
export const FINISHES = { matte: 'Матовый', plastic: 'Пластик', metal: 'Металл', glass: 'Стекло', glow: 'Светится' };

const num = (v, d = 0, lo = -500, hi = 500) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const round = n => Math.round(n * 10000) / 10000;
export const vec = (v, d = [0, 0, 0], lo, hi) => {
  if (typeof v === 'number') v = [v, v, v];
  if (v && !Array.isArray(v) && typeof v === 'object') v = [v.x, v.y, v.z];
  return Array.isArray(v) ? [0, 1, 2].map(i => round(num(v[i], d[i], lo, hi))) : [...d];
};
export function color(c, fallback = '#aab7b2') {
  c = String(c ?? '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) return '#' + [...c.slice(1)].map(x => x + x).join('');
  const named = THREE.Color.NAMES[c];
  return named === undefined ? fallback : '#' + named.toString(16).padStart(6, '0');
}
const points = (list, dims) => (Array.isArray(list) ? list : [])
  .filter(Array.isArray).slice(0, 200)
  .map(p => Array.from({ length: dims }, (_, i) => round(num(p[i]))));

/** Приводит описание к безопасному виду. Возвращает null, если фигуру не построить. */
export function cleanPart(raw) {
  let shape = String(raw.shape || 'box').toLowerCase();
  const sides0 = shape === 'pyramid' ? 4 : shape === 'prism' ? 6 : 0;
  shape = ALIAS[shape] || shape;
  if (!SHAPES[shape]) shape = 'box';
  const p = {
    name: String(raw.name || SHAPES[shape]).slice(0, 60),
    shape,
    size: vec(raw.size, [1, 1, 1], 0.001, 500).map(Math.abs),
    pos: vec(raw.pos), rot: vec(raw.rot, [0, 0, 0], -3600, 3600),
    scale: vec(raw.scale, [1, 1, 1], 0.001, 500),
    color: color(raw.color),
    finish: FINISHES[raw.finish] ? raw.finish : 'plastic',
  };
  if (raw.round !== undefined) p.round = num(raw.round, 0.1, 0, 1);
  if (raw.top !== undefined && shape === 'cylinder') p.top = num(raw.top, 1, 0, 10);
  const sides = Math.round(num(raw.sides, sides0, 0, 64));
  if (sides >= 3 && ['cylinder', 'cone', 'star'].includes(shape)) p.sides = sides;
  if (shape === 'lathe') p.points = points(raw.points, 2).map(([r, y]) => [Math.abs(r), y]);
  if (shape === 'extrude') { p.points = points(raw.points, 2); p.depth = num(raw.depth, 0.1, 0.001, 500); }
  if (shape === 'tube') {
    p.points = points(raw.points, 3);
    p.radius = num(raw.radius, 0.05, 0.001, 100);
    if (raw.closed) p.closed = true;
  }
  if (p.points && p.points.length < (shape === 'extrude' ? 3 : 2)) return null;
  // «От точки до точки»: удобно для ног, рук и балок.
  if (Array.isArray(raw.from) && Array.isArray(raw.to)) {
    const a = new THREE.Vector3(...vec(raw.from)), b = new THREE.Vector3(...vec(raw.to)), d = b.clone().sub(a);
    if (d.length() > 0.0001) {
      p.size[1] = round(d.length());
      p.pos = a.add(b).multiplyScalar(0.5).toArray().map(round);
      p.rot = toDeg(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    }
  }
  return p;
}

const toDeg = q => { const e = new THREE.Euler().setFromQuaternion(q); return [e.x, e.y, e.z].map(a => round(a / DEG)); };
const toQuat = r => new THREE.Quaternion().setFromEuler(new THREE.Euler(...r.map(a => a * DEG)));
export { toDeg, toQuat, round, num, DEG };

/** Одна строка ИИ может дать несколько деталей: зеркало и повтор. */
export function expandPart(raw) {
  const base = cleanPart(raw);
  if (!base) return [];
  let out = [base];
  const rep = raw.repeat;
  if (rep && typeof rep === 'object') {
    const n = Math.round(num(rep.count, 1, 1, 60));
    const step = Array.isArray(rep.step) ? vec(rep.step) : null;
    const axis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[rep.axis] || [0, 1, 0];
    const center = new THREE.Vector3(...vec(rep.center)), total = num(rep.angle, 360, -3600, 3600);
    const delta = (Math.abs(total) % 360 === 0 ? total / n : total / Math.max(1, n - 1)) * DEG;
    out = Array.from({ length: n }, (_, i) => {
      const p = structuredClone(base);
      if (step) p.pos = p.pos.map((v, k) => round(v + step[k] * i));
      else {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), delta * i);
        p.pos = new THREE.Vector3(...p.pos).sub(center).applyQuaternion(q).add(center).toArray().map(round);
        p.rot = toDeg(q.multiply(toQuat(p.rot)));
      }
      return p;
    });
  }
  if (raw.mirror) out = out.flatMap(p => [p, mirrorPart(p)]);
  return out;
}

export function mirrorPart(p) {
  const m = structuredClone(p);
  m.pos[0] = round(-m.pos[0]);
  m.rot = [m.rot[0], round(-m.rot[1]), round(-m.rot[2])];
  if (m.points && m.shape !== 'lathe') m.points = m.points.map(q => [round(-q[0]), ...q.slice(1)]);
  if (m.shape === 'wedge') { m.shape = 'extrude'; m.depth = m.size[2]; const [w, h] = m.size; m.points = [[w / 2, -h / 2], [-w / 2, -h / 2], [w / 2, h / 2]]; m.round = 0; }
  return m;
}

function fit(geo, size) {
  geo.computeBoundingBox();
  const s = geo.boundingBox.getSize(new THREE.Vector3()), c = geo.boundingBox.getCenter(new THREE.Vector3());
  return geo.translate(-c.x, -c.y, -c.z).scale(size[0] / (s.x || 1), size[1] / (s.y || 1), size[2] / (s.z || 1));
}
const faceted = geo => { const g = geo.index ? geo.toNonIndexed() : geo; g.computeVertexNormals(); return g; };

function smoothCylinder(top, bevel) {
  const pts = [], b = Math.max(0.004, bevel * 0.25), e = 0.002, rt = 0.5 * top;
  const corner = (r, y, from) => {
    const k = Math.min(b, r * 0.9);
    for (let i = 0; i <= 5; i++) {
      const a = (from + i * 18) * DEG;
      pts.push(new THREE.Vector2(r - k + Math.cos(a) * k, y - Math.sign(y) * k + Math.sin(a) * k));
    }
  };
  pts.push(new THREE.Vector2(0, -0.5), new THREE.Vector2(Math.max(0.001, 0.5 - b - e), -0.5));
  corner(0.5, -0.5, -90);
  if (rt > 0.02) { corner(rt, 0.5, 0); pts.push(new THREE.Vector2(Math.max(0.001, rt - Math.min(b, rt * 0.9) - e), 0.5)); }
  pts.push(new THREE.Vector2(0, 0.5));
  return new THREE.LatheGeometry(pts, 56);
}

function flatShape(pts) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); s.closePath(); return s; }
function extruded(shape, depth, bevel) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.0001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 24,
  });
  g.computeBoundingBox();
  return g.translate(0, 0, -(g.boundingBox.max.z + g.boundingBox.min.z) / 2);
}

export function buildGeometry(p) {
  const [w, h, d] = p.size, lo = Math.min(w, h, d);
  switch (p.shape) {
    case 'box': {
      const r = (p.round ?? 0.1) * lo / 2;
      return r > lo * 0.005 ? new RoundedBoxGeometry(w, h, d, 4, r) : new THREE.BoxGeometry(w, h, d);
    }
    case 'sphere': return new THREE.SphereGeometry(0.5, 40, 28).scale(w, h, d);
    case 'dome': return mergeGeometries([
      new THREE.SphereGeometry(0.5, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.CircleGeometry(0.5, 40).rotateX(Math.PI / 2),
    ]).translate(0, -0.25, 0).scale(w, h * 2, d);
    case 'cylinder': case 'cone': {
      const top = p.shape === 'cone' ? 0 : p.top ?? 1;
      if (p.sides && p.sides <= 16) {
        const g = new THREE.CylinderGeometry(0.5 * top, 0.5, 1, p.sides);
        if (p.sides === 4) g.rotateY(Math.PI / 4).scale(Math.SQRT2, 1, Math.SQRT2);
        return faceted(g).scale(w, h, d);
      }
      if (top < 0.05) return new THREE.CylinderGeometry(0.5 * top, 0.5, 1, 56).scale(w, h, d);
      return smoothCylinder(top, p.round ?? 0.12).scale(w, h, d);
    }
    case 'capsule': return h <= w ? new THREE.SphereGeometry(0.5, 40, 28).scale(w, h, d)
      : new THREE.CapsuleGeometry(w / 2, h - w, 12, 32).scale(1, 1, d / w);
    case 'torus': {
      const r = Math.min(h / 2, w / 4 * 0.98);
      return new THREE.TorusGeometry(w / 2 - r, r, 20, 64).rotateX(Math.PI / 2).scale(1, h / 2 / r, d / w);
    }
    case 'roof': return fit(extruded(flatShape([[-w / 2, 0], [w / 2, 0], [0, h]]), d, 0), p.size);
    case 'wedge': return fit(extruded(flatShape([[-w / 2, 0], [w / 2, 0], [-w / 2, h]]), d, 0), p.size);
    case 'star': {
      const n = p.sides || 5;
      const pts = Array.from({ length: n * 2 }, (_, i) => {
        const a = Math.PI / 2 + i * Math.PI / n, r = i % 2 ? 0.22 : 0.5;
        return [Math.cos(a) * r, Math.sin(a) * r];
      });
      return fit(extruded(flatShape(pts), 0.25, 0.03), p.size);
    }
    case 'heart': {
      const s = new THREE.Shape();
      s.moveTo(0, -0.5); s.bezierCurveTo(-0.2, -0.28, -0.5, -0.08, -0.5, 0.17); s.bezierCurveTo(-0.5, 0.5, -0.1, 0.52, 0, 0.24);
      s.bezierCurveTo(0.1, 0.52, 0.5, 0.5, 0.5, 0.17); s.bezierCurveTo(0.5, -0.08, 0.2, -0.28, 0, -0.5);
      return fit(extruded(s, 0.3, 0.06), p.size);
    }
    case 'lathe': return new THREE.LatheGeometry(p.points.map(q => new THREE.Vector2(...q)), 56);
    case 'extrude': {
      const xs = p.points.map(q => q[0]), ys = p.points.map(q => q[1]);
      const span = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      return extruded(flatShape(p.points), p.depth, Math.min(p.depth, span) * 0.12 * (p.round ?? 0.4));
    }
    case 'tube': {
      const pts = p.points.map(q => new THREE.Vector3(...q));
      const curve = new THREE.CatmullRomCurve3(pts, !!p.closed, 'centripetal');
      const parts = [new THREE.TubeGeometry(curve, Math.min(240, pts.length * 14), p.radius, 16, !!p.closed)];
      if (!p.closed) for (const q of [pts[0], pts.at(-1)]) parts.push(new THREE.SphereGeometry(p.radius, 16, 12).translate(q.x, q.y, q.z));
      return mergeGeometries(parts);
    }
  }
}

export function buildMaterial(p) {
  const base = { color: p.color, side: p.shape === 'lathe' ? THREE.DoubleSide : THREE.FrontSide };
  switch (p.finish) {
    case 'matte': return new THREE.MeshStandardMaterial({ ...base, roughness: 0.92 });
    case 'metal': return new THREE.MeshStandardMaterial({ ...base, roughness: 0.24, metalness: 1 });
    case 'glass': return new THREE.MeshStandardMaterial({ ...base, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.38, depthWrite: false });
    case 'glow': return new THREE.MeshStandardMaterial({ ...base, emissive: p.color, emissiveIntensity: 0.9, roughness: 0.6 });
    default: return new THREE.MeshStandardMaterial({ ...base, roughness: 0.42 });
  }
}
