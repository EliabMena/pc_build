import * as THREE from 'three';
import { bladeGeometry, canvasTex } from './gpu.js?v=4';

// ===================== COOLERS (aire y liquido) =====================
// Unidades: centimetros. Marco local = marco de la placa con origen sobre la tapa del CPU:
//   X = profundidad (flujo de aire hacia -X, el panel trasero), Y = alto de la placa, Z = sale de la placa.
// AIR:    inspirado en Cooler Master Hyper 212 EVO (torre, 4 heatpipes de contacto directo, 1 ventilador 120 mm).
// LIQUID: inspirado en NZXT Kraken X52 (bomba redonda con anillo RGB tipo espejo infinito, tubos trenzados,
//         radiador de 240 mm con 2 ventiladores; aqui montado arriba, como en el techo de un gabinete).
// Rasgos aproximados a partir de fotos; los logos y textos son dibujos propios, no los oficiales.

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.25, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cyl(p, rT, rB, h, m, x, y, z, axis = 'z', n = '', seg = 48) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rT, rB, h, seg), m);
  if (axis === 'z') mesh.rotation.x = Math.PI / 2; else if (axis === 'x') mesh.rotation.z = -Math.PI / 2;
  mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function polyShape(pts) { const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(([x, y]) => s.lineTo(x, y)); s.closePath(); return s; }
function texPlane(p, tex, w, h, x, y, z, o = {}) {
  const m = o.basic ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })
                    : new THREE.MeshStandardMaterial({ map: tex, transparent: !!o.transparent, roughness: o.rough ?? 0.45, metalness: o.metal ?? 0.6 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.rz) mesh.rotation.z = o.rz; if (o.rx) mesh.rotation.x = o.rx; if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}

// ---------- texturas ----------
const _t = {};
function brushedLogoTex() { // aleta superior: aluminio cepillado + texto estampado
  return _t.top || (_t.top = canvasTex(1200, 512, (g, w, h) => {
    g.fillStyle = '#b9bcc2'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '60,62,68'},${Math.random() * 0.12})`; g.lineWidth = 1; const y = Math.random() * h; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + (Math.random() - 0.5) * 3); g.stroke(); }
    g.fillStyle = '#4b4e56'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 120px Arial'; g.fillText('COOLER MASTER', w / 2, h * 0.42);
    g.font = 'bold 64px Arial'; g.fillText('HYPER 212', w / 2, h * 0.72);
    g.strokeStyle = '#5a5d65'; g.lineWidth = 6; g.strokeRect(24, 24, w - 48, h - 48);
  }));
}
function contactTex() { // base de contacto directo: aluminio con 4 heatpipes aplanados
  return _t.base || (_t.base = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#a9adb4'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { const y = h * (0.16 + i * 0.225); g.fillStyle = '#c07a45'; g.fillRect(0, y, w, h * 0.17); g.fillStyle = 'rgba(255,220,180,0.35)'; g.fillRect(0, y + 6, w, 8); }
  }));
}
function capTexCM() { // sticker del ventilador de la torre
  return _t.cm || (_t.cm = canvasTex(256, 256, (g, w) => {
    g.fillStyle = '#121316'; g.fillRect(0, 0, w, w);
    g.strokeStyle = '#6c6f77'; g.lineWidth = 5; g.beginPath(); g.arc(w / 2, w / 2, w * 0.44, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#e8e9ec'; g.font = 'bold 92px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CM', w / 2, w / 2 + 4);
  }));
}
function capTexNZ() {
  return _t.nz || (_t.nz = canvasTex(256, 256, (g, w) => {
    g.fillStyle = '#17181c'; g.fillRect(0, 0, w, w);
    g.fillStyle = '#d9dbe0'; g.font = 'bold 58px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('NZXT', w / 2, w / 2 + 3);
  }));
}
function braidTex() { // manguera trenzada
  if (_t.braid) return _t.braid;
  const t = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#141519'; g.fillRect(0, 0, w, h);
    for (let k = -h; k < w + h; k += 10) {
      g.strokeStyle = '#2e3037'; g.lineWidth = 4; g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke();
      g.strokeStyle = '#26282e'; g.beginPath(); g.moveTo(k + h, 0); g.lineTo(k, h); g.stroke();
      g.strokeStyle = 'rgba(140,145,160,0.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(k + 2, 0); g.lineTo(k + 2 + h, h); g.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(34, 2); return (_t.braid = t);
}
function radFinTex() { // cara del radiador: tubos planos + aletas en zigzag
  if (_t.rad) return _t.rad;
  const t = canvasTex(2048, 1024, (g, w, h) => {
    g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, w, h);
    const rows = 15, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      g.fillStyle = '#26272c'; g.fillRect(0, y, w, rh * 0.22);              // tubo plano
      g.strokeStyle = '#1c1d21'; g.lineWidth = 2;                            // aletas
      for (let x = 0; x < w; x += 6) { g.beginPath(); g.moveTo(x, y + rh * 0.22); g.lineTo(x + 3, y + rh); g.stroke(); }
    }
  });
  return (_t.rad = t);
}
function ringTex(on = true) { // anillo RGB (gradiente conico)
  const k = on ? 'ringOn' : 'ringOff';
  return _t[k] || (_t[k] = canvasTex(512, 512, (g, w) => {
    if (!on) { g.fillStyle = '#1b1c20'; g.fillRect(0, 0, w, w); return; }
    const c = g.createConicGradient(0, w / 2, w / 2);
    ['#ff2d55', '#ff9f0a', '#ffd60a', '#30d158', '#0ac8ff', '#5e5ce6', '#bf5af2', '#ff2d55'].forEach((col, i, a) => c.addColorStop(i / (a.length - 1), col));
    g.fillStyle = c; g.fillRect(0, 0, w, w);
  }));
}
function mirrorTex(on = true) { // espejo infinito: reflejos del anillo que se alejan hacia el centro
  const k = on ? 'mirOn' : 'mirOff';
  return _t[k] || (_t[k] = canvasTex(512, 512, (g, w) => {
    const R = w / 2; const bg = g.createRadialGradient(R, R, 0, R, R, R); bg.addColorStop(0, '#060607'); bg.addColorStop(1, '#141519');
    g.fillStyle = bg; g.fillRect(0, 0, w, w);
    if (!on) return;
    [[0.92, 0.55, 16], [0.78, 0.32, 12], [0.66, 0.18, 9], [0.56, 0.09, 7]].forEach(([r, a, lw]) => {
      const c = g.createConicGradient(0, R, R);
      ['#ff2d55', '#ffd60a', '#30d158', '#0ac8ff', '#bf5af2', '#ff2d55'].forEach((col, i, arr) => c.addColorStop(i / (arr.length - 1), col));
      g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.arc(R, R, R * r, 0, Math.PI * 2); g.stroke();
    });
    g.globalAlpha = 1;
  }));
}
function logoTex() {
  return _t.logo || (_t.logo = canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.font = 'bold 120px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(255,255,255,0.8)'; g.shadowBlur = 14; g.fillText('NZXT', w / 2, h / 2 + 6);
  }));
}

// ---------- ventilador de 120 mm (marco cuadrado de 25 mm) ----------
function frameGeometry(S, R, D, cr) {
  const s = new THREE.Shape(), a = S / 2;
  s.moveTo(-a + cr, -a); s.lineTo(a - cr, -a); s.quadraticCurveTo(a, -a, a, -a + cr); s.lineTo(a, a - cr); s.quadraticCurveTo(a, a, a - cr, a);
  s.lineTo(-a + cr, a); s.quadraticCurveTo(-a, a, -a, a - cr); s.lineTo(-a, -a + cr); s.quadraticCurveTo(-a, -a, -a + cr, -a);
  const hole = new THREE.Path(); hole.absarc(0, 0, R, 0, Math.PI * 2, true); s.holes.push(hole);
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([i, j]) => { const h = new THREE.Path(); h.absarc(i * (a - 0.75), j * (a - 0.75), 0.22, 0, Math.PI * 2, true); s.holes.push(h); });
  return new THREE.ExtrudeGeometry(s, { depth: D, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2, curveSegments: 48 });
}
export function fan120(p, o, name) {
  const g = new THREE.Group(); g.name = name; p.add(g);
  const S = 12, R = 5.85, D = 2.5;
  const frameM = mat(o.frame ?? 0x141518, { roughness: 0.7, metalness: 0.05 });
  const fm = new THREE.Mesh(frameGeometry(S, R, D, 0.55), frameM); fm.position.z = -D; fm.name = 'fan_frame'; g.add(fm);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, D, 96, 1, true), mat(0x0d0e11, { roughness: 0.85, side: THREE.BackSide }));
  wall.rotation.x = Math.PI / 2; wall.position.z = -D / 2; g.add(wall);
  for (let i = 0; i < 4; i++) { const s = box(g, R, 0.32, 0.25, frameM, 0, 0, -D + 0.15); s.geometry.translate(R / 2, 0, 0); s.rotation.z = i * Math.PI / 2 + Math.PI / 4 + 0.12; }
  cyl(g, 1.9, 1.9, 0.5, frameM, 0, 0, -D + 0.35, 'z', 'fan_motor');
  if (o.rubber) [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([i, j]) => [0.08, -D + 0.08].forEach(z =>
    box(g, 1.3, 1.3, 0.2, mat(o.rubber, { roughness: 0.95, metalness: 0 }), i * (S / 2 - 0.65), j * (S / 2 - 0.65), z, 'rubber_pad')));
  const rotor = new THREE.Group(); rotor.name = 'fan_rotor'; rotor.userData.speed = o.speed ?? 6; rotor.position.z = -1.05; g.add(rotor);
  const bgeo = bladeGeometry(1.65, 5.62, o.blades ?? 7, { sweep: o.sweep ?? 0.85, pitch: 0.95, wRoot: 0.72, wTip: o.wTip ?? 0.98, thick: 0.07 });
  const bladeM = new THREE.MeshPhysicalMaterial({ color: o.blade ?? 0x18191d, roughness: 0.45, metalness: 0.05, clearcoat: 0.3, clearcoatRoughness: 0.4, side: THREE.DoubleSide });
  for (let i = 0; i < (o.blades ?? 7); i++) { const b = new THREE.Mesh(bgeo, bladeM); b.rotation.z = i * 2 * Math.PI / (o.blades ?? 7); rotor.add(b); }
  cyl(rotor, 1.75, 1.75, 1.1, mat(0x16171b, { roughness: 0.5 }), 0, 0, 0, 'z', 'fan_hub', 64);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(1.6, 64), new THREE.MeshStandardMaterial({ map: o.capTex, roughness: 0.4, metalness: 0.2 }));
  cap.position.z = 0.56; rotor.add(cap);
  return g;
}

// ---------- AIRE: torre tipo Hyper 212 EVO ----------
function buildAir(root) {
  const D = 5.1, W = 12.0, Z0 = 3.4, Z1 = 15.4, N = 46;
  const alu = new THREE.MeshStandardMaterial({ color: 0xc8cbd0, metalness: 0.85, roughness: 0.3 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xc27a43, metalness: 0.9, roughness: 0.28 });
  const steel = mat(0x8d9199, { metalness: 0.8, roughness: 0.35 });

  // aletas con bordes dentados en la entrada y salida del aire
  const teeth = 12, th = W / teeth, t = 0.32, pts = [[-D / 2, -W / 2], [D / 2, -W / 2]];
  for (let i = 0; i < teeth; i++) { const y0 = -W / 2 + i * th; pts.push([D / 2 - t, y0 + th / 2], [D / 2, y0 + th]); }
  pts.push([-D / 2, W / 2]);
  for (let i = 0; i < teeth - 1; i++) { const y0 = W / 2 - i * th; pts.push([-D / 2 + t, y0 - th / 2], [-D / 2, y0 - th]); }
  pts.push([-D / 2 + t, -W / 2 + th / 2]);
  const finGeo = new THREE.ExtrudeGeometry(polyShape(pts), { depth: 0.035, bevelEnabled: false });
  const fins = new THREE.InstancedMesh(finGeo, alu, N); fins.name = 'fin_stack';
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < N; i++) fins.setMatrixAt(i, m4.makeTranslation(0, 0, Z0 + i * (Z1 - Z0) / (N - 1)));
  root.add(fins);

  // aleta superior con logo + 8 puntas de heatpipe
  box(root, D, W, 0.1, alu, 0, 0, Z1 + 0.09, 'top_fin');
  texPlane(root, brushedLogoTex(), W - 0.3, D - 0.3, 0, 0, Z1 + 0.145, { rz: Math.PI / 2, name: 'top_logo' });

  // 4 heatpipes en U, escalonados, con contacto directo en la base
  const legs = [];
  for (let i = 0; i < 4; i++) {
    const y = -1.35 + i * 0.9, xl = i % 2 ? 1.75 : 1.15, zb = 0.33;
    const path = new THREE.CurvePath();
    const v = (x, z) => new THREE.Vector3(x, y, z);
    path.add(new THREE.LineCurve3(v(-xl, Z1 + 0.25), v(-xl, 2.0)));
    path.add(new THREE.QuadraticBezierCurve3(v(-xl, 2.0), v(-xl, zb), v(-xl + 1.1, zb)));
    path.add(new THREE.LineCurve3(v(-xl + 1.1, zb), v(xl - 1.1, zb)));
    path.add(new THREE.QuadraticBezierCurve3(v(xl - 1.1, zb), v(xl, zb), v(xl, 2.0)));
    path.add(new THREE.LineCurve3(v(xl, 2.0), v(xl, Z1 + 0.25)));
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(path, 160, 0.3, 14), copper); pipe.name = 'heatpipe_' + i; root.add(pipe);
    legs.push([-xl, y], [xl, y]);
  }
  legs.forEach(([x, y]) => { cyl(root, 0.3, 0.3, 0.1, copper, x, y, Z1 + 0.3, 'z', 'pipe_end', 24);
    const nub = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), steel); nub.position.set(x, y, Z1 + 0.37); root.add(nub); });

  // bloque base de aluminio + superficie de contacto (heatpipes aplanados)
  box(root, 4.0, 4.0, 0.7, alu, 0, 0, 0.55, 'base_block');
  for (let k = -1; k <= 1; k += 2) box(root, 4.0, 0.25, 0.45, alu, 0, k * 1.75, 1.1, 'base_rib');
  const cp = texPlane(root, contactTex(), 4.0, 4.0, 0, 0, 0.01, { rx: Math.PI, metal: 0.8, rough: 0.25, name: 'contact_surface' });
  cp.rotation.z = Math.PI / 2;
  [[-1.4, 1.4], [1.4, -1.4]].forEach(([x, y]) => cyl(root, 0.22, 0.22, 0.1, steel, x, y, 0.95, 'z', 'base_screw', 16));
  // barra de montaje de acero + tornillos con resorte
  box(root, 1.4, 9.6, 0.22, steel, 0, 0, 1.45, 'mount_bar');
  [-4.4, 4.4].forEach(y => {
    cyl(root, 0.45, 0.45, 0.35, steel, 0, y, 1.75, 'z', 'thumb_screw', 24);
    for (let k = 0; k < 4; k++) { const s = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 20), steel); s.position.set(0, y, 0.35 + k * 0.22); root.add(s); }
  });

  // ventilador 120 mm del lado de la RAM (empuja el aire hacia el panel trasero)
  const fx = D / 2 + 2.55, fz = (Z0 + Z1) / 2;
  const f = fan120(root, { blades: 7, capTex: capTexCM(), speed: 6 }, 'tower_fan');
  f.position.set(fx, 0, fz); f.rotation.y = Math.PI / 2;
  // grapas de alambre que sujetan el ventilador a las aletas
  const wire = mat(0x9a9ea6, { metalness: 0.9, roughness: 0.3 });
  [-1, 1].forEach(sz => {
    const z = fz + sz * 6.12;
    [-4.3, 4.3].forEach(y => cyl(root, 0.05, 0.05, fx - D / 2 + 0.6, wire, (D / 2 - 0.6 + fx) / 2, y, z, 'x', 'wire_clip', 8));
    cyl(root, 0.05, 0.05, 8.6, wire, fx - 0.3, 0, z, 'y', 'wire_clip', 8);
  });
  // cable del ventilador
  box(root, 0.25, 0.12, 3.0, mat(0x0d0d0f), fx - 1.2, -6.1, fz - 5.0, 'fan_cable');

  Object.assign(root.userData, {
    model_key: 'cooler_air', type: 'Aire (torre)', inspired_by: 'Cooler Master Hyper 212 EVO',
    height_mm: 159, dims: '120 × 80 × 159 mm (aprox.)', fans: '1 × 120 mm', heatpipes: '4 × 6 mm, contacto directo', rgb: false,
  });
}

// ---------- LIQUIDO: AIO 240 tipo Kraken X52 ----------
function buildLiquid(root) {
  const dark = mat(0x18191d, { metalness: 0.45, roughness: 0.4 });
  const black = mat(0x0f1013, { metalness: 0.2, roughness: 0.6 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xc27a43, metalness: 0.9, roughness: 0.25 });
  const steel = mat(0x8d9199, { metalness: 0.8, roughness: 0.35 });

  // bomba
  cyl(root, 2.9, 2.9, 0.18, copper, 0, 0, 0.09, 'z', 'cold_plate', 64);
  cyl(root, 4.05, 4.1, 0.9, black, 0, 0, 0.63, 'z', 'pump_base', 96);
  for (let i = 0; i < 4; i++) { // soporte de montaje con 4 brazos y tornillos manuales
    const a = Math.PI / 4 + i * Math.PI / 2, arm = box(root, 1.8, 0.9, 0.3, black, 0, 0, 0.5);
    arm.position.set(Math.cos(a) * 4.4, Math.sin(a) * 4.4, 0.5); arm.rotation.z = a;
    cyl(root, 0.42, 0.42, 0.7, steel, Math.cos(a) * 5.2, Math.sin(a) * 5.2, 0.6, 'z', 'thumb_screw', 24);
  }
  cyl(root, 3.78, 3.95, 3.6, dark, 0, 0, 2.88, 'z', 'pump_body', 96);
  const band = new THREE.Mesh(new THREE.TorusGeometry(3.86, 0.05, 8, 96), steel); band.position.z = 1.4; root.add(band);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(3.74, 0.13, 12, 96), mat(0x24262b, { metalness: 0.7, roughness: 0.22 })); bezel.position.z = 4.68; root.add(bezel);
  // espejo infinito: disco con reflejos + anillo RGB + logo + vidrio
  const mirM = new THREE.MeshBasicMaterial({ map: mirrorTex(true), toneMapped: false });
  const mirror = new THREE.Mesh(new THREE.CircleGeometry(3.66, 96), mirM); mirror.position.z = 4.69; mirror.name = 'infinity_mirror'; root.add(mirror);
  const ringM = new THREE.MeshBasicMaterial({ map: ringTex(true), toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.95, 3.5, 128), ringM); ring.position.z = 4.70; ring.name = 'rgb_ring'; root.add(ring);
  const logo = texPlane(root, logoTex(), 2.5, 0.78, 0, 0, 4.72, { basic: true, name: 'pump_logo' });
  const glass = new THREE.Mesh(new THREE.CircleGeometry(3.66, 96), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, roughness: 0.05, metalness: 0, clearcoat: 1 }));
  glass.position.z = 4.74; root.add(glass);
  // racores giratorios hacia +Y
  const fitM = mat(0x2a2c31, { metalness: 0.75, roughness: 0.3 });
  [-0.95, 0.95].forEach(x => { cyl(root, 0.48, 0.48, 1.0, fitM, x, 4.1, 3.3, 'y', 'pump_fitting', 32); cyl(root, 0.55, 0.55, 0.15, steel, x, 4.4, 3.3, 'y', 'fitting_collar', 32); });
  // cable de la bomba
  box(root, 0.3, 2.6, 0.2, mat(0x0d0d0f), -3.0, -4.6, 2.2, 'pump_cable');

  // radiador 240 montado arriba (techo del gabinete), centro en el marco local
  const rad = new THREE.Group(); rad.name = 'radiator_240'; rad.position.set(1.5, 8.65, 8.8); root.add(rad);
  const finT = radFinTex();
  const faceM = new THREE.MeshStandardMaterial({ map: finT, roughness: 0.75, metalness: 0.3 });
  box(rad, 23.6, 2.7, 11.8, [black, black, faceM, faceM, black, black], 0, 0, 0, 'radiator_core');
  [-1, 1].forEach(s => box(rad, 23.6, 2.9, 0.25, mat(0x141518, { metalness: 0.5, roughness: 0.4 }), 0, 0, s * 6.02, 'side_rail'));
  [-1, 1].forEach(s => {
    box(rad, 1.8, 3.2, 12.4, mat(0x111214, { roughness: 0.55, metalness: 0.2 }), s * 12.7, 0, 0, 'end_tank');
    for (let k = -1; k <= 1; k += 2) box(rad, 1.82, 0.12, 12.2, mat(0x2a2c31, { metalness: 0.6, roughness: 0.3 }), s * 12.7, k * 1.4, 0, 'tank_seam');
  });
  cyl(rad, 0.3, 0.3, 0.3, steel, -12.7, 0, -6.35, 'z', 'fill_port', 20);
  const radFit = [0.7, 3.2];
  radFit.forEach(z => { cyl(rad, 0.48, 0.48, 1.0, fitM, 12.7, -2.05, z, 'y', 'rad_fitting', 32); cyl(rad, 0.55, 0.55, 0.15, steel, 12.7, -1.7, z, 'y', 'fitting_collar', 32); });
  // 2 ventiladores encima del radiador (sacan el aire por el techo)
  [-6.0, 6.0].forEach((x, i) => { const f = fan120(rad, { blades: 9, sweep: 1.0, wTip: 0.9, rubber: 0x55585f, capTex: capTexNZ(), speed: 5 }, 'rad_fan_' + i); f.position.set(x, 1.35 + 2.5, 0); f.rotation.x = -Math.PI / 2; });

  // tubos trenzados de la bomba al radiador (pasan por encima de la RAM)
  const tubeM = new THREE.MeshStandardMaterial({ map: braidTex(), roughness: 0.8, metalness: 0.1 });
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  [[-0.95, 12.0, 9.2], [0.95, 9.5, 7.6]].forEach(([x0, zf, zm], i) => {
    const curve = new THREE.CatmullRomCurve3([V(x0, 4.6, 3.3), V(x0, 5.7, 4.4), V(x0 + 1.6, 6.1, zm), V(7.5, 5.9, zf), V(12.2, 5.7, zf), V(14.2, 6.1, zf)], false, 'centripetal');
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 200, 0.55, 18), tubeM); tube.name = 'braided_tube_' + i; root.add(tube);
  });

  let on = true, a = 0;
  root.userData.tick = (dt) => { if (on) { a += dt * 0.9; ring.rotation.z = a; mirror.rotation.z = a; } };
  root.userData.setLed = (v) => { on = v; ringM.map = ringTex(v); mirM.map = mirrorTex(v); ringM.needsUpdate = mirM.needsUpdate = true; logo.material.opacity = v ? 1 : 0.35; };
  Object.assign(root.userData, {
    model_key: 'cooler_liquid', type: 'Líquido AIO', inspired_by: 'NZXT Kraken X52',
    radiator_mm: 240, dims: 'radiador 275 × 123 × 30 mm (aprox.)', fans: '2 × 120 mm', rgb: true,
  });
}

export const COOLER_SKINS = { AIR: { model_key: 'cooler_air' }, LIQUID: { model_key: 'cooler_liquid' } };

export function buildCooler(kind = 'AIR') {
  const root = new THREE.Group(); root.name = kind === 'LIQUID' ? 'cooler_liquid' : 'cooler_air';
  root.userData = { tick: () => {}, setLed: () => {} };
  if (kind === 'LIQUID') buildLiquid(root); else buildAir(root);
  root.traverse(o => { if (o.isMesh) { o.castShadow = !(o.material && o.material.isMeshBasicMaterial); o.receiveShadow = true; } });
  const rotors = []; root.traverse(o => { if (o.name === 'fan_rotor') rotors.push(o); }); root.userData.rotors = rotors;
  return root;
}
