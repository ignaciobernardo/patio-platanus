// The Platanus patio at night, built from primitives (no people). One-point view down the patio:
// big plants on the left and the back wall, the glass front of the cowork on the right, shade sail and
// string lights overhead, and at the far end three poker tables under the crooked neon sign, which is
// the key light. Units are metres; x right, y up, the camera looks toward -z.
import * as THREE from "three";
import { MARK_PATHS } from "./mark.js";

// Light levels are written as if mid-grey were 0.18; the film is exposed 5.2 stops down, so everything
// is lifted by that much here.
const K = 2 ** 5.2079;

export const LEVELS = { neon: 1, bulbs: 1, cowork: 1, night: 1, signTilt: -4.5 };

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---- instanced primitives ---------------------------------------------------------------------------
class Batch {
  constructor(geometry, material) { this.geometry = geometry; this.material = material; this.items = []; }
  add(matrix, color) { this.items.push([matrix, color]); }
  box(parent, x, y, z, sx, sy, sz, color, ry = 0) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));
    this.add(parent ? parent.clone().multiply(m) : m, color);
  }
  build(shadows = true) {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.items.length);
    const c = new THREE.Color();
    this.items.forEach(([m, col], i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, Array.isArray(col) ? c.setRGB(...col) : c.set(col)); });
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.frustumCulled = false;
    return mesh;
  }
}
const at = (x, y, z, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));

// ---- textures ---------------------------------------------------------------------------------------
function floorTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 1024;
  const g = c.getContext("2d"), r = rng(7);
  g.fillStyle = "#6b6a66"; g.fillRect(0, 0, 1024, 1024);
  const n = 4, s = 1024 / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = 96 + Math.floor(r() * 26);
    g.fillStyle = `rgb(${v},${v - 1},${v - 4})`; g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
  }
  for (let i = 0; i < 9000; i++) { const v = r() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${0.03 + r() * 0.04})`; g.fillRect(r() * 1024, r() * 1024, 1 + r() * 3, 1 + r() * 3); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function concreteTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d"), r = rng(11);
  g.fillStyle = "#8a8985"; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) { const v = 110 + r() * 60; g.fillStyle = `rgba(${v},${v},${v - 4},0.07)`; g.beginPath(); g.ellipse(r() * 512, r() * 512, 20 + r() * 90, 10 + r() * 50, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.07})`; g.fillRect(r() * 512, r() * 512, 2, 2); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// the sign: mark + lowercase wordmark, white on black; used as an additive emitter
function signTexture() {
  const c = document.createElement("canvas"); c.width = 2048; c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff";
  g.save(); g.translate(120, 76); g.scale(11.2, 11.2);
  for (const m of MARK_PATHS.matchAll(/<path transform="translate\(([-\d.]+) ([-\d.]+)\)" d="([^"]+)"/g)) { g.save(); g.translate(+m[1], +m[2]); g.fill(new Path2D(m[3])); g.restore(); }
  g.restore();
  g.font = '700 330px "Arial Rounded MT Bold", ui-rounded, "Nunito", "Helvetica Neue", Arial, sans-serif';
  g.textBaseline = "alphabetic";
  g.fillText("platanus", 560, 372);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---- plants -----------------------------------------------------------------------------------------
function leafGeometry() {
  // an oval blade, slightly cupped along the midrib: unit length along +y
  const g = new THREE.BufferGeometry(), v = [0, 0, 0], idx = [], n = 7;
  for (let i = 1; i < n; i++) { const t = i / n, w = 0.24 * Math.sin(Math.PI * Math.pow(t, 0.8)); v.push(-w, t, 0.25 * w, 0, t, 0, w, t, 0.25 * w); }
  v.push(0, 1, 0.03);
  const row = i => 1 + (i - 1) * 3, tip = 1 + (n - 1) * 3;
  idx.push(0, row(1) + 1, row(1), 0, row(1) + 2, row(1) + 1);
  for (let i = 1; i < n - 1; i++) { const a = row(i), b = row(i + 1); idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1); }
  const a = row(n - 1); idx.push(a, a + 1, tip, a + 1, a + 2, tip);
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function plant(group, leaves, r, { x, z, height, spread, count, size, flat = 1, stems = 4 }) {
  const bark = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.9 });
  const curves = [];
  for (let i = 0; i < stems; i++) {
    const a = r() * Math.PI * 2, d = spread * (0.35 + r() * 0.65), h = height * (0.6 + r() * 0.4);
    const top = new THREE.Vector3(x + Math.cos(a) * d, h, z + Math.sin(a) * d * flat);
    const mid = new THREE.Vector3(x + Math.cos(a) * d * 0.15 + (r() - 0.5) * 0.3, h * 0.55, z + Math.sin(a) * d * 0.15 * flat);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x + (r() - 0.5) * 0.15, 0, z + (r() - 0.5) * 0.15 * flat), mid, top);
    curves.push(curve);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.012 + height * 0.004, 5), bark);
    tube.castShadow = true; group.add(tube);
  }
  const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const curve = curves[Math.floor(r() * curves.length)], t = 0.3 + Math.pow(r(), 0.7) * 0.7;
    curve.getPoint(t, p);
    const k = spread * 0.3 * (0.4 + t);
    p.x += (r() + r() - 1) * k; p.y += (r() + r() - 1) * k * 0.9; p.z += (r() + r() - 1) * k * flat;
    if (p.y < 0.25) p.y = 0.25 + r() * 0.4;
    e.set(Math.PI * (0.2 + r() * 0.55), r() * Math.PI * 2, (r() - 0.5) * 0.8, "YXZ");   // leaning out and drooping
    const k2 = size * (0.6 + r() * 0.8);
    const tone = 0.7 + r() * 0.6;
    leaves.add(new THREE.Matrix4().compose(p, q.setFromEuler(e), s.set(k2, k2, k2)), [0.04 * tone, 0.12 * tone, 0.045 * tone]);
  }
}

// ---- poker table ------------------------------------------------------------------------------------
function stadium(L, R) {
  const s = new THREE.Shape();
  s.moveTo(-L, -R); s.lineTo(L, -R); s.absarc(L, 0, R, -Math.PI / 2, Math.PI / 2, false); s.lineTo(-L, R); s.absarc(-L, 0, R, Math.PI / 2, Math.PI * 1.5, false);
  return s;
}
function pokerTable(group, boxes, chips, r, x, z, ry) {
  const M = at(x, 0, z, ry), root = new THREE.Group();
  root.position.set(x, 0, z); root.rotation.y = ry; group.add(root);
  const felt = new THREE.Mesh(new THREE.ExtrudeGeometry(stadium(0.45, 0.42), { depth: 0.03, bevelEnabled: false, curveSegments: 20 }),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.3, 0.11), roughness: 0.95 }));
  felt.rotation.x = -Math.PI / 2; felt.position.y = 0.74; felt.receiveShadow = true; root.add(felt);
  const ring = stadium(0.45, 0.52); ring.holes.push(stadium(0.45, 0.41));
  const rail = new THREE.Mesh(new THREE.ExtrudeGeometry(ring, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.022, bevelSegments: 4, curveSegments: 20 }),
    new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 0.38 }));
  rail.rotation.x = -Math.PI / 2; rail.position.y = 0.765; rail.castShadow = rail.receiveShadow = true; root.add(rail);
  const wood = [0.05, 0.03, 0.018];
  boxes.box(M, 0, 0.7, 0, 1.5, 0.07, 0.7, wood);
  for (const sx of [-0.5, 0.5]) { boxes.box(M, sx, 0.36, 0, 0.16, 0.66, 0.16, wood); boxes.box(M, sx, 0.025, 0, 0.5, 0.05, 0.6, wood); }

  // eight seats: three per long side, one per end
  const seats = [[-0.5, 1], [0, 1], [0.5, 1], [-0.5, -1], [0, -1], [0.5, -1]].map(([sx, side]) => [sx, side * 0.86, side > 0 ? Math.PI : 0])
    .concat([[1.33, 0, -Math.PI / 2], [-1.33, 0, Math.PI / 2]]);
  const black = [0.085, 0.055, 0.035], palette = [[0.5, 0.03, 0.03], [0.02, 0.2, 0.07], [0.02, 0.02, 0.025], [0.75, 0.74, 0.7], [0.85, 0.68, 0.06]];
  for (const [sx, sz, face] of seats) {
    const pull = 0.18 + r() * 0.3, skew = (r() - 0.5) * 0.5;                       // chairs left the way people leave them
    const C = M.clone().multiply(at(sx + Math.sin(face) * -pull, 0, sz + Math.cos(face) * -pull, face + skew));
    boxes.box(C, 0, 0.45, 0, 0.42, 0.05, 0.42, black);
    boxes.box(C, 0, 0.66, -0.2, 0.42, 0.34, 0.035, black);
    for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) boxes.box(C, lx, 0.22, lz, 0.03, 0.44, 0.03, black);
    // the hand in front of the seat: two cards face down and a few stacks
    const inx = sx * 0.72, inz = sz * 0.36, a = face + (r() - 0.5) * 0.6;
    for (let i = 0; i < 2; i++) boxes.box(M, inx + i * 0.035 - 0.02, 0.772 + i * 0.001, inz + i * 0.01, 0.063, 0.0015, 0.088, [0.55, 0.05, 0.05], a + i * 0.25);
    const stacks = 1 + Math.floor(r() * 3);
    for (let i = 0; i < stacks; i++) {
      const n = 2 + Math.floor(r() * 11), h = n * 0.0033;
      const px = inx + Math.cos(face) * (0.1 + i * 0.045) * (sz === 0 ? 0 : 1) + (sz === 0 ? 0 : 0) + (r() - 0.5) * 0.02;
      const pz = inz + (sz === 0 ? (0.1 + i * 0.045) : 0) + (r() - 0.5) * 0.02;
      chips.add(M.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(px, 0.77 + h / 2, pz), new THREE.Quaternion(), new THREE.Vector3(0.02, h, 0.02))), palette[Math.floor(r() * palette.length)]);
    }
  }
  for (let i = 0; i < 5; i++) boxes.box(M, (i - 2) * 0.075, 0.772, 0, 0.063, 0.0015, 0.088, [0.82, 0.81, 0.78], (r() - 0.5) * 0.08);
  for (let i = 0; i < 7; i++) {
    const n = 3 + Math.floor(r() * 9), h = n * 0.0033;
    chips.add(M.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3((r() - 0.5) * 0.3, 0.77 + h / 2, 0.14 + (r() - 0.5) * 0.1), new THREE.Quaternion(), new THREE.Vector3(0.02, h, 0.02))), palette[Math.floor(r() * palette.length)]);
  }
}

// ---- the patio --------------------------------------------------------------------------------------
export function buildPatio() {
  const scene = new THREE.Scene();
  const r = rng(26);
  const W = 3, Z0 = -8, Z1 = 10, H = 2.75;                    // half width, back wall, behind the camera, glazing height
  const night = new THREE.Color(0.004, 0.008, 0.03);
  scene.background = night.clone().multiplyScalar(K * 0.6);

  const boxes = new Batch(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.62 }));
  const glow = new Batch(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const chips = new Batch(new THREE.CylinderGeometry(1, 1, 1, 14), new THREE.MeshStandardMaterial({ roughness: 0.45 }));
  const leaves = new Batch(leafGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }));

  // ground
  const ft = floorTexture(); ft.repeat.set(2.5, 7.5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, Z1 - Z0), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.68, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, (Z0 + Z1) / 2); floor.receiveShadow = true; scene.add(floor);
  const soil = new THREE.Mesh(new THREE.PlaneGeometry(8, Z1 - Z0), new THREE.MeshStandardMaterial({ color: 0x0b0906, roughness: 1 }));
  soil.rotation.x = -Math.PI / 2; soil.position.set(-W - 4, -0.01, (Z0 + Z1) / 2); soil.receiveShadow = true; scene.add(soil);

  // concrete: back wall with the beam that carries the sign, garden wall far left
  const ct = concreteTexture(); ct.repeat.set(3, 1.2);
  const concrete = new THREE.MeshStandardMaterial({ map: ct, roughness: 0.9 });
  const slab = (x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), concrete); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  slab(1, 2.3, Z0 - 0.15, 22, 4.6, 0.3);
  slab(0, 3.15, Z0 + 0.22, 2 * W + 0.6, 0.9, 0.45);            // beam
  slab(-W - 8, 2.3, 1, 0.3, 4.6, 18.6);

  // left: white columns and the beam on top of them
  const white = [0.62, 0.61, 0.58];
  for (const z of [-8, -4.4, -0.8, 2.8, 6.4]) boxes.box(null, -W - 0.05, 1.5, z + 0.1, 0.24, 3.0, 0.24, white);
  boxes.box(null, -W - 0.05, 3.12, 1, 0.3, 0.26, 18.4, white);

  // right: glazing of the cowork, floor to H, concrete fascia above
  const frame = [0.2, 0.2, 0.2];
  for (let z = Z0 + 0.03; z <= Z1; z += 2.25) boxes.box(null, W, H / 2, z, 0.06, H, 0.09, frame);
  boxes.box(null, W, H + 0.03, 1, 0.08, 0.07, 18.4, frame);
  boxes.box(null, W, 0.035, 1, 0.08, 0.07, 18.4, frame);
  slab(W + 0.2, H + 0.5, 1, 0.5, 0.86, 18.4);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(Z1 - Z0, H), new THREE.MeshStandardMaterial({ color: 0x9fb6c4, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }));
  glass.rotation.y = -Math.PI / 2; glass.position.set(W, H / 2, (Z0 + Z1) / 2); scene.add(glass);

  // the cowork behind the glass: pale room, rows of desks with monitors and chairs, LED strips mostly dimmed
  const room = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.9 });
  const panel = (x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), room); m.position.set(x, y, z); m.receiveShadow = true; scene.add(m); };
  panel(W + 3, -0.03, 1, 6, 0.06, 18.4); panel(W + 6, 1.4, 1, 0.1, 2.9, 18.4); panel(W + 3, H + 0.08, 1, 6, 0.1, 18.4);
  const deskTop = [0.7, 0.69, 0.66], dark = [0.015, 0.015, 0.018];
  for (const dx of [W + 1.5, W + 3.9]) for (let z = Z0 + 1.6; z < Z1 - 1; z += 2.05) {
    const D = at(dx, 0, z, (r() - 0.5) * 0.04);
    boxes.box(D, 0, 0.73, 0, 1.25, 0.03, 1.5, deskTop);
    for (const [lx, lz] of [[-0.58, -0.7], [0.58, -0.7], [-0.58, 0.7], [0.58, 0.7]]) boxes.box(D, lx, 0.36, lz, 0.04, 0.72, 0.04, frame);
    for (const side of [-1, 1]) {
      boxes.box(D, side * 0.12, 1.02, side * 0.02 + (r() - 0.5) * 0.5, 0.02, 0.33, 0.56, dark);       // monitor
      boxes.box(D, side * 0.12, 0.8, (r() - 0.5) * 0.3, 0.14, 0.1, 0.03, dark);
      const C = D.clone().multiply(at(side * (0.95 + r() * 0.25), 0, (r() - 0.5) * 0.7, side * Math.PI / 2 + Math.PI + (r() - 0.5) * 1.2));
      boxes.box(C, 0, 0.46, 0, 0.46, 0.07, 0.46, dark); boxes.box(C, 0, 0.8, -0.21, 0.44, 0.5, 0.05, dark); boxes.box(C, 0, 0.22, 0, 0.06, 0.42, 0.06, dark); boxes.box(C, 0, 0.03, 0, 0.5, 0.04, 0.5, dark);
    }
  }
  const led = [];
  for (const dx of [W + 1.5, W + 3.9]) { led.push(glow.items.length); glow.box(null, dx, H, 1, 0.05, 0.03, 16.5, [1, 0.93, 0.8]); }
  const screenOn = glow.items.length; glow.box(null, W + 1.635, 1.02, -3.2, 0.005, 0.3, 0.52, [0.35, 0.55, 1]);

  // shade sail: a sagging sheet over the far half; it catches the sign from below
  const sailGeo = new THREE.PlaneGeometry(2 * W + 0.4, 8.5, 18, 18);
  const sp = sailGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const u = sp.getX(i) / (W + 0.2), v = sp.getY(i) / 4.25;
    sp.setZ(i, -0.42 * (1 - u * u) * (1 - v * v) + 0.06 * Math.sin(u * 5 + v * 3) + 0.18 * v);
  }
  sailGeo.computeVertexNormals();
  const sail = new THREE.Mesh(sailGeo, new THREE.MeshStandardMaterial({ color: 0x9c8f78, roughness: 1, side: THREE.DoubleSide }));
  sail.rotation.x = Math.PI / 2; sail.position.set(0, 3.55, -2.6); sail.castShadow = false; sail.receiveShadow = true; scene.add(sail);

  // string lights: three sagging runs of warm bulbs
  const bulbGeo = new THREE.SphereGeometry(0.032, 10, 8), bulbs = [], wire = new THREE.LineBasicMaterial({ color: 0x050505 });
  for (const [za, zb, n] of [[-5.6, -4.4, 9], [-2.2, -0.4, 10], [1.2, 3.6, 10], [5.4, 6.2, 9]]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push(new THREE.Vector3(-W + t * 2 * W, 3.05 - 0.42 * 4 * t * (1 - t), za + (zb - za) * t)); }
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wire));
    for (let i = 0; i < n; i++) { const p = pts[Math.round((i + 0.5) / n * 40)]; bulbs.push(new THREE.Vector3(p.x, p.y - 0.07, p.z)); }
  }
  const bulbMat = new THREE.MeshBasicMaterial();
  const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbs.length);
  bulbs.forEach((p, i) => bulbMesh.setMatrixAt(i, new THREE.Matrix4().setPosition(p)));
  bulbMesh.frustumCulled = false; scene.add(bulbMesh);

  // plants: very large ones along the left, climbers on the back wall, one big pot in the right foreground
  const green = new THREE.Group(); scene.add(green);
  for (const [z, h] of [[-6.6, 4.4], [-3.0, 5.0], [0.9, 4.2], [4.3, 5.2], [7.6, 4.6]])
    plant(green, leaves, r, { x: -W - 0.5 - r() * 0.5, z, height: h, spread: 1.9, count: 620, size: 0.36, stems: 6 });
  for (const x of [-2.4, -1.1, 0.4, 1.9])
    plant(green, leaves, r, { x, z: Z0 + 0.45, height: 2.5 + r() * 0.5, spread: 1.0, count: 480, size: 0.2, flat: 0.3, stems: 6 });
  plant(green, leaves, r, { x: 2.2, z: 4.4, height: 2.6, spread: 0.8, count: 300, size: 0.34, stems: 5 });
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.23, 0.55, 18), new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6 }));
  pot.position.set(2.2, 0.275, 4.4); pot.castShadow = pot.receiveShadow = true; scene.add(pot);

  // three poker tables at the far end
  const tables = new THREE.Group(); scene.add(tables);
  pokerTable(tables, boxes, chips, r, -1.4, -5.3, 0.12);
  pokerTable(tables, boxes, chips, r, 1.45, -4.9, -0.16);
  pokerTable(tables, boxes, chips, r, 0.0, -2.2, 0.04);

  scene.add(boxes.build(), chips.build(), leaves.build());
  const glowMesh = glow.build(false); scene.add(glowMesh);

  // the neon sign on the beam, hung a little crooked: emitter + the light it throws
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.675), new THREE.MeshBasicMaterial({ map: signTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sign.position.set(-0.35, 3.13, Z0 + 0.47); scene.add(sign);
  const neonColor = new THREE.Color(1, 0.88, 0.42);                                 // #FFEC40, warmer as a lamp
  const key = new THREE.SpotLight(neonColor, 1, 26, 1.25, 1, 1.6);
  key.position.set(-0.35, 3.1, Z0 + 0.55); key.target.position.set(-0.2, 0, -1.5);
  key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0008; key.shadow.normalBias = 0.02; key.shadow.camera.near = 0.3; key.shadow.camera.far = 24; key.shadow.radius = 2;
  scene.add(key, key.target);
  const wash = new THREE.PointLight(neonColor, 1, 9, 1.8); wash.position.set(-0.35, 3.05, Z0 + 0.8); scene.add(wash);

  // fill: night sky, the string lights (two stand-ins), the dimmed cowork
  const sky = new THREE.HemisphereLight(new THREE.Color(0.05, 0.1, 0.42), new THREE.Color(0.01, 0.012, 0.03), 1); scene.add(sky);
  const warm = new THREE.Color(1, 0.55, 0.2);
  const b1 = new THREE.PointLight(warm, 1, 9, 2); b1.position.set(0.1, 2.75, -0.6);
  const b2 = new THREE.PointLight(warm, 1, 9, 2); b2.position.set(0.2, 2.7, 4.6);
  const office = new THREE.PointLight(new THREE.Color(0.75, 0.85, 1), 1, 14, 1.6); office.position.set(W + 2.7, 2.3, -1);
  scene.add(b1, b2, office);

  const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 80);
  camera.position.set(0.25, 2.0, 7.6);
  const aim = new THREE.Vector3(0.0, 0.95, -8);
  camera.lookAt(aim);

  const c = new THREE.Color();
  function apply(L) {
    sign.rotation.z = THREE.MathUtils.degToRad(L.signTilt);
    sign.material.color.copy(neonColor).multiplyScalar(K * 30 * L.neon);
    key.intensity = K * 48 * L.neon; wash.intensity = K * 1.6 * L.neon;
    bulbMat.color.copy(warm).multiplyScalar(K * 14 * L.bulbs);
    b1.intensity = K * 7 * L.bulbs; b2.intensity = K * 3 * L.bulbs;
    office.intensity = K * 2.2 * L.cowork;
    for (const i of led) glowMesh.setColorAt(i, c.setRGB(1, 0.93, 0.8).multiplyScalar(K * 1.6 * L.cowork));
    glowMesh.setColorAt(screenOn, c.setRGB(0.35, 0.55, 1).multiplyScalar(K * 1.2 * L.cowork));
    glowMesh.instanceColor.needsUpdate = true;
    sky.intensity = K * 1.7 * L.night;
    scene.background.copy(night).multiplyScalar(K * 0.6 * L.night);
  }
  apply(LEVELS);
  return { scene, camera, aim, apply };
}
