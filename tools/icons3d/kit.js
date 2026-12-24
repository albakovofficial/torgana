import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
export const C = { blue: '#3f69cf', navy: '#4c5675', dark: '#4a5163', white: '#e2e7f1', red: '#d65f55', yellow: '#e6b440', orange: '#dd8646', green: '#63ae80', teal: '#3fa698', violet: '#8068c8', steel: '#a5aec0', sky: '#82b3e6', brown: '#a06f49', sand: '#e2bd85' }; // 24.12, владелец: «3D, но не слишком яркие», затем «получше видимость»
const FLAT = { white: '#e6ebf6', steel: '#b3bccd', sky: '#a9d0ff' }; // на белой плитке белое чуть темнее, чтобы не терялось
export const cfg = { flat: false };
const ramp = () => { const t = new THREE.DataTexture(new Uint8Array([120, 200, 255]), 3, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
const mat = (c, o = {}) => cfg.flat ? new THREE.MeshToonMaterial({ color: FLAT[c] || C[c] || c, gradientMap: ramp(), ...o }) : new THREE.MeshPhysicalMaterial({ color: C[c] || c, roughness: .42, metalness: 0, clearcoat: .45, clearcoatRoughness: .25, ...o });
export const K = (g) => {
  const add = (geo, c, [x, y, z] = [0, 0, 0], [a, b, d] = [0, 0, 0], o) => { const m = new THREE.Mesh(geo, mat(c, o)); m.position.set(x, y, z); m.rotation.set(a, b, d); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const lathe = (r, h, e, n = 64) => { e = Math.min(e, h / 2, r); const p = [new THREE.Vector2(0, -h / 2)]; for (let i = 0; i <= 8; i++) { const t = -Math.PI / 2 + i / 8 * Math.PI / 2; p.push(new THREE.Vector2(r - e + Math.cos(t) * e, -h / 2 + e + Math.sin(t) * e)); } for (let i = 0; i <= 8; i++) { const t = i / 8 * Math.PI / 2; p.push(new THREE.Vector2(r - e + Math.cos(t) * e, h / 2 - e + Math.sin(t) * e)); } p.push(new THREE.Vector2(0, h / 2)); return new THREE.LatheGeometry(p, n); };
  return {
    THREE, add,
    box: (w, h, d, c, p, r, e = .12) => add(new RoundedBoxGeometry(w, h, d, 6, Math.min(e, w / 2.01, h / 2.01, d / 2.01)), c, p, r),
    cyl: (rad, h, c, p, r, e = .06) => add(lathe(rad, h, e), c, p, r),
    ball: (rad, c, p, s = [1, 1, 1]) => { const m = add(new THREE.SphereGeometry(rad, 48, 32), c, p); m.scale.set(...s); return m; },
    ring: (R, t, c, p, r, arc = Math.PI * 2) => add(new THREE.TorusGeometry(R, t, 24, 80, arc), c, p, r),
    tube: (pts, t, c) => { const cv = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), false, 'catmullrom', .3); add(new THREE.TubeGeometry(cv, 60, t, 16), c); [pts[0], pts.at(-1)].forEach((q) => add(new THREE.SphereGeometry(t, 16, 12), c, q)); },
    lath: (pts, c, p, r, o) => add(new THREE.LatheGeometry(new THREE.SplineCurve(pts.map((q) => new THREE.Vector2(...q))).getPoints(80), 72), c, p, r, { side: THREE.DoubleSide, ...o }),
    dome: (rad, c, p, s = [1, 1, 1], r) => { const m = add(new THREE.SphereGeometry(rad, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), c, p, r, { side: THREE.DoubleSide }); m.scale.set(...s); return m; },
    cone: (r1, r2, h, c, p, r) => add(new THREE.CylinderGeometry(r1, r2, h, 48), c, p, r),
    plate: (w, h, d, c, p, r, q = .2, e = .04) => { const s = new THREE.Shape(); const a = w / 2 - e, b = h / 2 - e; q = Math.min(q, a, b); s.moveTo(-a + q, -b); s.lineTo(a - q, -b); s.absarc(a - q, -b + q, q, -Math.PI / 2, 0); s.lineTo(a, b - q); s.absarc(a - q, b - q, q, 0, Math.PI / 2); s.lineTo(-a + q, b); s.absarc(-a + q, b - q, q, Math.PI / 2, Math.PI); s.lineTo(-a, -b + q); s.absarc(-a + q, -b + q, q, Math.PI, Math.PI * 1.5); const g2 = new THREE.ExtrudeGeometry(s, { depth: Math.max(.001, d - 2 * e), bevelEnabled: true, bevelSize: e, bevelThickness: Math.min(e, d / 2), bevelSegments: 5, curveSegments: 20 }); g2.translate(0, 0, -d / 2 + e); return add(g2, c, p, r); },
    star: (R1, R2, d, c, p, r, n = 5) => { const s = new THREE.Shape(); for (let i = 0; i < n * 2; i++) { const a = Math.PI / 2 + i * Math.PI / n; const q = i % 2 ? R2 : R1; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } const g2 = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: .04, bevelThickness: .04, bevelSegments: 4 }); return add(g2, c, p, r); },
    at: (p, r, fn, sc = 1) => { const q = new THREE.Group(); q.position.set(...p); q.rotation.set(...(r || [0, 0, 0])); q.scale.setScalar(sc); g.add(q); fn(K(q)); },
    // выдавленный контур в плоскости xy
    ext: (pts, d, c, p, r, e = .06) => { const s = new THREE.Shape(); if (typeof pts === 'function') pts(s); else pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); const q = new THREE.ExtrudeGeometry(s, { depth: d - 2 * e, bevelEnabled: true, bevelSize: e, bevelThickness: e, bevelSegments: 6, curveSegments: 32 }); q.translate(0, 0, -d / 2 + e); return add(q, c, p, r); },
    wheel: (x, y, z, rad, w, hub = 'white') => { add(lathe(rad, w, w * .35), 'dark', [x, y, z], [Math.PI / 2, 0, 0]); add(lathe(rad * .56, w + .05, .03), hub, [x, y, z], [Math.PI / 2, 0, 0]); }
  };
};
let R;
export function render(build, W = 640, H = 480) {
  if (cfg.flat) return flat(build, W, H);
  if (!R) { R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); R.shadowMap.enabled = true; R.shadowMap.type = THREE.VSMShadowMap; R.toneMapping = THREE.NeutralToneMapping; document.body.append(R.domElement); }
  R.setSize(W, H, false);
  const S = new THREE.Scene(); const pm = new THREE.PMREMGenerator(R); S.environment = pm.fromScene(new RoomEnvironment(), .06).texture; S.environmentIntensity = .42;
  const g = new THREE.Group(); const opt = build(K(g), g) || {}; g.rotation.y = opt.turn ?? 0; S.add(g);
  const bb = new THREE.Box3().setFromObject(g); g.position.y -= bb.min.y; bb.setFromObject(g);
  const ce = bb.getCenter(new THREE.Vector3());
  const L = new THREE.DirectionalLight('#fff', 1.8); L.position.set(ce.x - 5, 9, 5); L.target.position.copy(ce); S.add(L, L.target); L.castShadow = true; L.shadow.mapSize.set(2048, 2048); Object.assign(L.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: .1, far: 30 }); L.shadow.radius = 5; L.shadow.blurSamples = 20; L.shadow.bias = -.0006; L.shadow.normalBias = .02;
  S.add(new THREE.AmbientLight('#dfe6ff', .28));
  const f = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: .26, color: '#141b33' })); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; S.add(f);
  const cam = new THREE.PerspectiveCamera(20, W / H, .1, 100); const dir = new THREE.Vector3(-.62, .5, 1).normalize();
  // вписываем модель в кадр по вершинам коробки каждой детали
  let D = 14; const at = ce.clone();
  const ext = () => { cam.position.copy(at).addScaledVector(dir, D); cam.lookAt(at); cam.updateMatrixWorld(); const b = new THREE.Box2(); g.updateMatrixWorld(true); g.traverse((m) => { if (!m.isMesh) return; const q = m.geometry.attributes.position; const v = new THREE.Vector3(); for (let i = 0; i < q.count; i += 5) { v.fromBufferAttribute(q, i).applyMatrix4(m.matrixWorld).project(cam); b.expandByPoint(new THREE.Vector2(v.x, v.y)); } }); return b; };
  for (let k = 0; k < 6; k++) { const b = ext(); const c = b.getCenter(new THREE.Vector2()); const s = b.getSize(new THREE.Vector2()); const h = Math.tan(cam.fov * Math.PI / 360) * D; at.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), c.x * h * W / H); at.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), c.y * h); D *= Math.max(s.x, s.y) / 1.72; }
  ext(); R.render(S, cam); return R.domElement.toDataURL('image/png');
}

export function flat(build, W, H) {
  if (!R) { R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); document.body.append(R.domElement); }
  R.toneMapping = THREE.NoToneMapping; R.setSize(W * 2, H * 2, false);
  const S = new THREE.Scene(); const g = new THREE.Group(); build(K(g), g); S.add(g); g.traverse((m) => { m.castShadow = m.receiveShadow = false; });
  const L = new THREE.DirectionalLight('#fff', 2.2); L.position.set(-2.2, 5, 4); S.add(L, new THREE.AmbientLight('#fff', 1.05));
  const dir = new THREE.Vector3(-.28, .2, 1).normalize(); const bb = new THREE.Box3().setFromObject(g); const at = bb.getCenter(new THREE.Vector3());
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 100); cam.position.copy(at).addScaledVector(dir, 30); cam.lookAt(at); cam.updateMatrixWorld(); g.updateMatrixWorld(true);
  const b = new THREE.Box2(); const v = new THREE.Vector3(); g.traverse((m) => { if (!m.isMesh) return; const q = m.geometry.attributes.position; for (let i = 0; i < q.count; i += 3) { v.fromBufferAttribute(q, i).applyMatrix4(m.matrixWorld).applyMatrix4(cam.matrixWorldInverse); b.expandByPoint(new THREE.Vector2(v.x, v.y)); } });
  const c = b.getCenter(new THREE.Vector2()), z = b.getSize(new THREE.Vector2()); const h = Math.max(z.y, z.x * H / W) / 2 * 1.05, w = h * W / H;
  Object.assign(cam, { left: c.x - w, right: c.x + w, top: c.y + h, bottom: c.y - h }); cam.updateProjectionMatrix(); R.render(S, cam); return R.domElement.toDataURL('image/png');
}
