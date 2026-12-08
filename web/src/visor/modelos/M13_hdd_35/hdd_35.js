import * as THREE from 'three';
import { canvasTex } from '../M3_gpu_generic/gpu_shared_helpers.js';

// M.13 · HDD 3.5" SATA (model_key: hdd_35)
// Inspirado en un Seagate BarraCuda 3.5" (foto de referencia CC BY-SA 4.0, ITEagle Europe).
// Medidas estandar 3.5": 147 x 101.6 x 26.1 mm (la altura incluye la PCB inferior).
// Piezas: base fundida de aluminio, tapa de acero estampada (relieve con bumpMap), etiqueta verde/negra,
// 6 tornillos Torx, 4 amortiguadores negros en las esquinas, junta negra, agujeros de montaje (3 por lado + 4 abajo),
// PCB verde con chips, contactos del motor, conectores SATA (datos 7 pines + energia 15 pines)
// y soporte propio (2 rieles en L con tornillos) para que no dependa del gabinete.
// Logos, numeros de serie y de parte son dibujos de ejemplo, no los oficiales.
// Unidades: centimetros. Marco local: X = largo (conectores en -X), Y = grosor, Z = ancho.

const L = 14.7, W = 10.16, H = 2.61;
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.2, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cyl(p, r, h, m, x, y, z, n = '', seg = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function chamfRect(w, h, c) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + c, y); s.lineTo(x + w - c, y); s.lineTo(x + w, y + c); s.lineTo(x + w, y + h - c); s.lineTo(x + w - c, y + h);
  s.lineTo(x + c, y + h); s.lineTo(x, y + h - c); s.lineTo(x, y + c); s.closePath(); return s;
}
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }
function remapUV(g, w, h) { // UV = posicion normalizada dentro de w x h
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  uv.needsUpdate = true; return g;
}

const _t = {};
// ---------- textura de la tapa (retrato: arriba = +X, derecha = +Z) ----------
function coverPaths(g, w, h) {
  g.beginPath(); g.moveTo(0.58 * w, 0.115 * h); g.bezierCurveTo(0.72 * w, 0.085 * h, 0.93 * w, 0.11 * h, 0.94 * w, 0.2 * h); g.lineTo(0.94 * w, 0.47 * h);
  g.stroke();
  g.beginPath(); g.moveTo(0.10 * w, 0.27 * h); g.bezierCurveTo(0.04 * w, 0.4 * h, 0.05 * w, 0.55 * h, 0.10 * w, 0.68 * h); g.stroke();
  g.beginPath(); g.arc(0.30 * w, 0.31 * h, 0.11 * w, -0.45 * Math.PI, 1.05 * Math.PI); g.stroke();
  g.beginPath(); g.moveTo(0.50 * w, 0.18 * h); g.lineTo(0.78 * w, 0.18 * h); g.stroke();
}
function coverColorTex() {
  return _t.cc || (_t.cc = canvasTex(1016, 1470, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#c4c8ce'); gr.addColorStop(0.5, '#b2b6bc'); gr.addColorStop(1, '#c0c4ca');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const r = rng(7);
    for (let i = 0; i < 6000; i++) { const x = r() * w, y = r() * h, l = 20 + r() * 220; g.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (r() - 0.5) * 2); g.stroke(); }
    g.strokeStyle = '#85898f'; g.lineWidth = 16; g.strokeRect(30, 30, w - 60, h - 60);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.strokeRect(41, 41, w - 82, h - 82);
    g.strokeStyle = '#80848a'; g.lineWidth = 18; g.lineCap = 'round'; coverPaths(g, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 4; g.save(); g.translate(-5, -5); coverPaths(g, w, h); g.restore();
    // sticker rosa del respiradero
    g.fillStyle = '#d9a39b'; g.beginPath(); g.arc(0.33 * w, 0.115 * h, 40, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#a9726b'; g.lineWidth = 3; g.stroke();
    // placa estampada superior
    g.fillStyle = '#9a9ea4'; g.fillRect(0.38 * w, 0.045 * h, 0.2 * w, 0.025 * h);
    g.fillStyle = '#44484e'; g.font = 'bold 24px Arial'; g.fillText('HDD-3.5 · SATA', 0.4 * w, 0.064 * h);
    // zona de la serie de relieves inferior
    g.strokeStyle = '#8c9096'; g.lineWidth = 5; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0.58 * w + i * 22, 0.935 * h); g.lineTo(0.58 * w + i * 22, 0.965 * h); g.stroke(); }
  }));
}
function coverBumpTex() {
  return _t.cb || (_t.cb = canvasTex(1016, 1470, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    g.strokeStyle = '#c8c8c8'; g.lineWidth = 16; g.strokeRect(30, 30, w - 60, h - 60);
    g.strokeStyle = '#404040'; g.lineWidth = 6; g.strokeRect(46, 46, w - 92, h - 92);
    g.strokeStyle = '#f0f0f0'; g.lineWidth = 18; coverPaths(g, w, h);
    g.strokeStyle = '#303030'; g.lineWidth = 5; g.save(); g.translate(14, 14); coverPaths(g, w, h); g.restore();
    g.fillStyle = '#b0b0b0'; g.beginPath(); g.arc(0.33 * w, 0.115 * h, 40, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d0d0d0'; g.fillRect(0.38 * w, 0.045 * h, 0.2 * w, 0.025 * h);
  }));
}
// ---------- etiqueta (retrato 700 x 1270; arriba = +X) ----------
function qr(g, x, y, s, seed) {
  const r = rng(seed), n = 25, c = s / n; g.fillStyle = '#fff'; g.fillRect(x, y, s, s); g.fillStyle = '#111';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (r() > 0.52) g.fillRect(x + i * c, y + j * c, c, c);
  [[0, 0], [n - 7, 0], [0, n - 7]].forEach(([i, j]) => { g.fillStyle = '#fff'; g.fillRect(x + i * c, y + j * c, 7 * c, 7 * c); g.fillStyle = '#111'; g.fillRect(x + i * c, y + j * c, 7 * c, 7 * c); g.fillStyle = '#fff'; g.fillRect(x + (i + 1) * c, y + (j + 1) * c, 5 * c, 5 * c); g.fillStyle = '#111'; g.fillRect(x + (i + 2) * c, y + (j + 2) * c, 3 * c, 3 * c); });
}
function barcode(g, x, y, w, h, seed) { const r = rng(seed); g.fillStyle = '#111'; let cx = x; while (cx < x + w) { const bw = 1 + Math.floor(r() * 4); g.fillRect(cx, y, bw, h); cx += bw + 1 + Math.floor(r() * 3); } }
function labelTex() {
  return _t.lab || (_t.lab = canvasTex(700, 1270, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.save(); g.beginPath(); g.roundRect(0, 0, w, h, 46); g.clip();
    g.fillStyle = '#f4f5f4'; g.fillRect(0, 0, w, h);
    // banda verde con degradado
    const gr = g.createLinearGradient(0, 0, w, 300); gr.addColorStop(0, '#69c12e'); gr.addColorStop(1, '#3f9d22');
    g.fillStyle = gr; g.fillRect(0, 0, w, 320);
    // banda negra con borde superior curvo
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, 250); g.quadraticCurveTo(w / 2, 150, w, 250); g.lineTo(w, 330); g.lineTo(0, 330); g.fill();
    g.fillStyle = '#0c0d0e'; g.beginPath(); g.moveTo(0, 262); g.quadraticCurveTo(w / 2, 170, w, 262); g.lineTo(w, 470); g.lineTo(0, 470); g.fill();
    // logo (dibujo propio) + nombre
    g.strokeStyle = '#fff'; g.lineWidth = 10; g.beginPath(); g.arc(112, 96, 50, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(112, 96, 24, 0.3, Math.PI * 1.6); g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 66px Arial'; g.fillText('SEAGATE', 190, 120);
    // pez estilizado
    g.fillStyle = '#7fd13b'; g.beginPath(); g.moveTo(190, 345); g.quadraticCurveTo(300, 280, 430, 322); g.lineTo(520, 296); g.lineTo(484, 345); g.lineTo(530, 392); g.lineTo(430, 372); g.quadraticCurveTo(300, 400, 190, 345); g.fill();
    g.fillStyle = '#0c0d0e'; g.beginPath(); g.arc(250, 338, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 74px Arial'; g.textAlign = 'center'; g.fillText('BARRACUDA', w / 2, 438); g.textAlign = 'left';
    g.fillStyle = '#4fae28'; g.fillRect(250, 445, 200, 20);
    g.fillStyle = '#fff'; g.font = 'bold 15px Arial'; g.fillText('C O M P U T E', 270, 461);
    // datos
    g.fillStyle = '#111'; g.font = 'bold 82px Arial'; g.fillText('2TB', 54, 566);
    g.font = 'bold 34px Arial'; g.fillText('BarraCuda', 54, 610);
    g.font = '28px Arial'; g.fillText('ST2000DM008 (EJEMPLO)', 54, 648);
    barcode(g, 54, 660, 330, 44, 11);
    g.font = '24px Arial'; g.fillStyle = '#222'; g.fillText('S/N: EJ-0000-EJEMPLO', 54, 734);
    barcode(g, 54, 744, 300, 30, 23); g.fillText('P/N: 0000-000 (EJEMPLO)', 54, 806); g.fillText('F/W: 0001', 54, 838);
    barcode(g, 54, 848, 260, 26, 37); g.fillText('WWN: 5000C500EJEMPLO', 54, 904);
    g.font = '20px Arial'; g.fillText('PSID: APX4UZ5WXT571FJKNBAN08LR2T7QT8B8', 54, 940);
    qr(g, 440, 470, 120, 5); qr(g, 520, 590, 100, 9); qr(g, 560, 800, 84, 13);
    g.fillStyle = '#222'; g.font = '19px Arial'; g.fillText('verify.example.com', 440, 612);
    g.font = '22px Arial'; g.fillText('+5V  0.55 A', 470, 720); g.fillText('+12V 0.37 A', 470, 748);
    // iconos de certificacion
    g.strokeStyle = '#333'; g.lineWidth = 3; [0, 1, 2, 3, 4, 5].forEach(i => { g.beginPath(); g.arc(80 + i * 78, 1010, 26, 0, Math.PI * 2); g.stroke(); g.fillStyle = '#333'; g.font = 'bold 18px Arial'; g.fillText(['CE', 'UL', 'RoHS', 'C', 'FC', '20'][i], 80 + i * 78 - 12, 1016); });
    // letra pequena
    g.fillStyle = '#9a9d9a'; for (let i = 0; i < 7; i++) g.fillRect(54, 1060 + i * 18, 380 - (i % 3) * 60, 7);
    g.fillStyle = '#222'; g.font = 'bold 26px Arial'; g.fillText('SATA  6Gb/s', 470, 1190); g.font = '20px Arial'; g.fillText('Site: EJ · DOM: 00JAN0000', 54, 1232);
    g.restore();
  }));
}
function pcbTex() {
  return _t.pcb || (_t.pcb = canvasTex(1180, 920, (g, w, h) => {
    g.fillStyle = '#0d5a2c'; g.fillRect(0, 0, w, h);
    const r = rng(21);
    for (let i = 0; i < 420; i++) { const x = r() * w, y = r() * h, l = 40 + r() * 160; g.strokeStyle = r() > 0.5 ? '#16803f' : '#0a4724'; g.lineWidth = 2 + r() * 3; g.beginPath(); g.moveTo(x, y); if (r() > 0.5) g.lineTo(x + l, y); else g.lineTo(x, y + l); g.stroke(); }
    // pads dorados de prueba
    g.fillStyle = '#d3ae55'; for (let i = 0; i < 36; i++) { g.beginPath(); g.arc(60 + r() * (w - 120), 60 + r() * (h - 120), 5 + r() * 3, 0, Math.PI * 2); g.fill(); }
    // serigrafia
    g.fillStyle = '#f2f2e6'; g.font = 'bold 22px Arial'; g.fillText('REV A', 70, 880); g.fillText('100XXXXXX · EJEMPLO', 190, 880);
    g.strokeStyle = '#f2f2e6'; g.lineWidth = 2; for (let i = 0; i < 8; i++) g.strokeRect(70 + i * 120, 40, 90, 40);
  }));
}
function pinStripTex(n) {
  return canvasTex(256, 32, (g, w, h) => { g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, w, h); const pw = w / n; g.fillStyle = '#c9a24a';
    for (let i = 0; i < n; i++) g.fillRect(i * pw + pw * 0.25, h * 0.3, pw * 0.5, h * 0.4); });
}
function planeMesh(tex, w, h, m = {}) { return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: m.rough ?? 0.7, metalness: m.metal ?? 0.05, transparent: !!m.transparent })); }

export function buildHDD35() {
  const root = new THREE.Group(); root.name = 'hdd_35';
  const cast = mat(0x9aa0a8, { roughness: 0.55, metalness: 0.45 });
  const castDark = mat(0x70757c, { roughness: 0.7, metalness: 0.4 });
  const steel = mat(0xb4b8be, { roughness: 0.45, metalness: 0.5 });
  const blk = mat(0x0b0b0d, { roughness: 0.75 });
  const rubber = mat(0x141517, { roughness: 0.95, metalness: 0 });
  const gold = mat(0xd0a840, { roughness: 0.35, metalness: 0.8 });
  const bot = -H / 2, pcbTop = bot + 0.17, coverT = 0.12, top = H / 2;

  // ---- base fundida (entre la PCB y la tapa) ----
  const baseH = top - coverT - pcbTop;
  box(root, L, baseH, W, cast, 0, pcbTop + baseH / 2, 0, 'hdd_base_casting');
  // costillas / marcas de molde en las caras laterales
  [-1, 1].forEach(s => {
    box(root, L - 0.6, 0.05, 0.03, castDark, 0, 0.22, s * (W / 2 + 0.015), 'hdd_side_groove');
    box(root, L - 0.6, 0.05, 0.03, castDark, 0, 0.55, s * (W / 2 + 0.015), 'hdd_side_groove');
    box(root, 1.6, 0.5, 0.04, castDark, 5.2, 0.75, s * (W / 2 + 0.02), 'hdd_side_recess');
  });
  // junta negra entre base y tapa
  box(root, L + 0.02, 0.1, W + 0.02, blk, 0, top - coverT - 0.05, 0, 'hdd_gasket');
  // extremos: placa estampada en +X, refuerzo en -X
  box(root, 0.04, baseH - 0.3, W - 1.0, castDark, L / 2 + 0.02, pcbTop + baseH / 2, 0, 'hdd_end_plate');
  // ---- tapa de acero (extrusion con chaflanes) y textura con relieve ----
  const cs = chamfRect(W, L, 0.75);
  const cg = new THREE.ExtrudeGeometry(cs, { depth: coverT, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  cg.rotateZ(-Math.PI / 2); cg.rotateX(-Math.PI / 2); cg.translate(0, top - coverT - 0.02, 0);
  const cover = new THREE.Mesh(cg, steel); cover.name = 'hdd_cover'; root.add(cover);
  const sg = remapUV(new THREE.ShapeGeometry(cs), W, L); sg.rotateZ(-Math.PI / 2); sg.rotateX(-Math.PI / 2); sg.translate(0, top + 0.004, 0);
  const skin = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: coverColorTex(), bumpMap: coverBumpTex(), bumpScale: 2.2, roughness: 0.5, metalness: 0.35 }));
  skin.name = 'hdd_cover_skin'; root.add(skin);
  // etiqueta
  const lab = planeMesh(labelTex(), 6.0, 10.9, { transparent: true, rough: 0.5 }); lab.name = 'hdd_label';
  lab.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); lab.position.set(-0.59, top + 0.014, -0.46); root.add(lab);
  // tornillos Torx (6) sobre la tapa
  const scr = mat(0x5b5f66, { roughness: 0.4, metalness: 0.7 }), rec = mat(0x15161a, { roughness: 0.9 });
  [[6.55, -3.45], [6.7, 3.4], [0.2, -4.5], [0.3, 4.55], [-6.5, -3.9], [-6.45, 3.85]].forEach(([x, z]) => {
    cyl(root, 0.26, 0.05, scr, x, top + 0.025, z, 'hdd_cover_screw', 18);
    cyl(root, 0.15, 0.06, rec, x, top + 0.03, z, '', 6);
    box(root, 0.3, 0.02, 0.07, scr, x, top + 0.06, z); box(root, 0.07, 0.02, 0.3, scr, x, top + 0.06, z);
  });
  // amortiguadores negros en las 4 esquinas (como en la foto)
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => {
    cyl(root, 0.3, 0.55, rubber, a * (L / 2 - 0.2), top - coverT - 0.18, b * (W / 2 - 0.2), 'hdd_corner_damper', 14);
    cyl(root, 0.2, 0.06, mat(0x2a2b2f, { roughness: 0.9 }), a * (L / 2 - 0.2), top - coverT + 0.1, b * (W / 2 - 0.2), '', 12);
  });

  // ---- agujeros de montaje laterales (3 por lado) y de fondo (4) ----
  const hole = mat(0x050506, { roughness: 1 });
  const sideX = [-4.5, 0.26, 5.05], sideY = bot + 0.635;
  const sideHoles = [];
  [-1, 1].forEach(s => sideX.forEach(x => {
    const ring = cyl(root, 0.34, 0.04, cast.clone(), x, sideY, s * (W / 2 + 0.02), 'hdd_side_boss', 18); ring.rotation.x = Math.PI / 2; ring.material.color.set(0x858b93);
    const h2 = cyl(root, 0.19, 0.05, hole, x, sideY, s * (W / 2 + 0.03), 'hdd_side_hole', 14); h2.rotation.x = Math.PI / 2;
    sideHoles.push([x, sideY, s * (W / 2)]);
  }));

  // ---- PCB inferior con 4 orificios de montaje ----
  const px0 = -7.2, px1 = 4.7, pz = 4.6, pcx = (px0 + px1) / 2, pw = px1 - px0;
  const pshape = new THREE.Shape(); const c = 0.35;
  pshape.moveTo(-pw / 2 + c, -pz); pshape.lineTo(pw / 2 - c, -pz); pshape.lineTo(pw / 2, -pz + c); pshape.lineTo(pw / 2, pz - c); pshape.lineTo(pw / 2 - c, pz);
  pshape.lineTo(-pw / 2 + c, pz); pshape.lineTo(-pw / 2, pz - c); pshape.lineTo(-pw / 2, -pz + c); pshape.closePath();
  const holeXY = [[-3.22, -3.81], [-3.22, 3.81], [2.81, -3.81], [2.81, 3.81]]; // coords mundiales (x,z)
  holeXY.forEach(([x, z]) => { const p = new THREE.Path(); p.absarc(x - pcx, z, 0.5, 0, Math.PI * 2, true); pshape.holes.push(p); });
  const pg = new THREE.ExtrudeGeometry(pshape, { depth: 0.17, bevelEnabled: false }); pg.rotateX(Math.PI / 2); pg.translate(pcx, pcbTop, 0);
  const pcbBody = new THREE.Mesh(pg, mat(0x0a4a24, { roughness: 0.7, metalness: 0.1 })); pcbBody.name = 'hdd_pcb'; root.add(pcbBody);
  const pg2 = new THREE.ShapeGeometry(pshape); const pp = pg2.attributes.position, pu = pg2.attributes.uv;
  for (let i = 0; i < pp.count; i++) pu.setXY(i, pp.getX(i) / pw + 0.5, pp.getY(i) / (2 * pz) + 0.5);
  pg2.rotateX(Math.PI / 2); pg2.translate(pcx, bot - 0.002, 0);
  const pskin = new THREE.Mesh(pg2, new THREE.MeshStandardMaterial({ map: pcbTex(), roughness: 0.55, metalness: 0.15 })); pskin.name = 'hdd_pcb_skin'; root.add(pskin);
  holeXY.forEach(([x, z]) => {
    cyl(root, 0.42, 0.14, castDark, x, bot + 0.12, z, 'hdd_bottom_boss', 18);
    cyl(root, 0.2, 0.15, hole, x, bot + 0.12, z, 'hdd_bottom_hole', 14);
  });
  // chips y componentes (en la cara visible de la PCB)
  const chipM = mat(0x111214, { roughness: 0.4, metalness: 0.2 }), chipMark = mat(0x3b3d42, { roughness: 0.6 });
  const yb = h => bot - h / 2 - 0.002;
  const chip = (x, z, w, d, h, n) => { box(root, w, h, d, chipM, x, yb(h), z, n); cyl(root, 0.07, 0.01, chipMark, x - w / 2 + 0.18, bot - h - 0.006, z - d / 2 + 0.18, '', 8); };
  chip(-1.4, 0.7, 1.7, 1.7, 0.2, 'hdd_soc_controller');
  chip(-4.2, -1.3, 1.05, 1.5, 0.17, 'hdd_dram');
  chip(1.3, -2.0, 1.2, 1.2, 0.16, 'hdd_motor_driver');
  chip(-1.0, 2.9, 0.7, 0.95, 0.12, 'hdd_flash');
  chip(2.7, 1.8, 0.6, 0.6, 0.12, 'hdd_vcm_driver');
  // contactos dorados: motor y preamplificador
  for (let i = 0; i < 5; i++) { box(root, 0.35, 0.2, 0.18, gold, 4.35, bot - 0.1, -1.1 + i * 0.55, 'hdd_motor_contact'); }
  box(root, 0.9, 0.12, 1.5, gold, 3.3, bot - 0.06, -3.3, 'hdd_preamp_contacts');
  // SMD pequenos (resistencias, condensadores, inductores)
  const r = rng(99), smd = [mat(0x2b2b2e), mat(0xb8903d, { metalness: 0.5 }), mat(0x6b6f76, { metalness: 0.6 })];
  for (let i = 0; i < 70; i++) {
    const x = px0 + 0.6 + r() * (pw - 1.2), z = -pz + 0.5 + r() * (2 * pz - 1.0);
    if (holeXY.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < 0.8)) continue;
    const w = 0.18 + r() * 0.12, d = 0.1 + r() * 0.1, hh = 0.07 + r() * 0.06, mm = smd[Math.floor(r() * 3)];
    const m = box(root, w, hh, d, mm, x, yb(hh), z, 'hdd_smd'); if (r() > 0.5) m.rotation.y = Math.PI / 2;
  }

  // ---- conectores SATA (datos 7 pines + energia 15 pines), en el extremo -X ----
  const conn = new THREE.Group(); conn.name = 'hdd_connectors'; conn.position.set(-L / 2 - 0.04, bot + 0.28, 0); root.add(conn);
  box(conn, 0.2, 0.62, W - 3.8, mat(0x1a1b1f, { roughness: 0.8 }), 0.12, 0, -0.5, 'hdd_conn_base');
  const dataZ = 1.85, pwrZ = -0.95;
  const housing = mat(0x16171a, { roughness: 0.75 });
  box(conn, 0.32, 0.5, 1.3, housing, -0.06, 0, dataZ, 'hdd_data_port'); box(conn, 0.34, 0.5, 2.3, housing, -0.06, 0, pwrZ, 'hdd_power_port');
  // ranura interior mas oscura + llave en L
  box(conn, 0.34, 0.2, 1.0, blk, -0.07, -0.02, dataZ, ''); box(conn, 0.34, 0.2, 2.0, blk, -0.07, -0.02, pwrZ, '');
  box(conn, 0.34, 0.2, 0.22, housing, -0.07, 0.0, dataZ + 0.5, 'hdd_data_key'); box(conn, 0.34, 0.2, 0.22, housing, -0.07, 0.0, pwrZ + 0.95, 'hdd_power_key');
  const sd = planeMesh(pinStripTex(7), 1.0, 0.16, { metal: 0.6 }); sd.rotation.y = -Math.PI / 2; sd.position.set(-0.232, -0.1, dataZ); conn.add(sd);
  const sp = planeMesh(pinStripTex(15), 2.0, 0.16, { metal: 0.6 }); sp.rotation.y = -Math.PI / 2; sp.position.set(-0.232, -0.1, pwrZ); conn.add(sp);

  // ---- soporte propio: 2 rieles en L con tornillos en los agujeros laterales ----
  const bracket = new THREE.Group(); bracket.name = 'hdd_bracket'; root.add(bracket);
  const rail = mat(0x2e3138, { roughness: 0.5, metalness: 0.7 });
  const flangeY = bot - 0.34;
  [-1, 1].forEach(s => {
    const wallZ = s * (W / 2 + 0.07);
    box(bracket, L - 1.0, 1.35, 0.1, rail, 0, flangeY + 0.67, wallZ, 'hdd_rail_wall');
    box(bracket, L - 1.0, 0.08, 1.25, rail, 0, flangeY + 0.04, s * (W / 2 + 0.6), 'hdd_rail_flange');
    [-5.4, 5.4].forEach(x => box(bracket, 0.5, 0.09, 0.5, mat(0x050506), x, flangeY + 0.045, s * (W / 2 + 0.62), '')); // ranuras de fijacion
    [-5.4, 5.4].forEach(x => cyl(bracket, 0.17, 0.1, hole, x, flangeY + 0.05, s * (W / 2 + 0.62), 'hdd_rail_slot', 12));
    [-L / 2 + 0.7, L / 2 - 0.7].forEach(x => box(bracket, 0.12, 1.0, 1.25, rail, x, flangeY + 0.55, s * (W / 2 + 0.6), 'hdd_rail_gusset'));
    sideX.forEach(x => { // tornillos de cabeza plana en los agujeros laterales
      const sc = cyl(bracket, 0.2, 0.05, scr, x, sideY, s * (W / 2 + 0.14), 'hdd_rail_screw', 16); sc.rotation.x = Math.PI / 2;
      const sl = box(bracket, 0.28, 0.07, 0.02, rec, x, sideY, s * (W / 2 + 0.17)); void sl;
    });
  });
  // refuerzo de la base
  box(bracket, 0.12, 0.06, W + 1.0, rail, -L / 2 + 1.4, flangeY + 0.03, 0, 'hdd_rail_cross');
  box(bracket, 0.12, 0.06, W + 1.0, rail, L / 2 - 1.4, flangeY + 0.03, 0, 'hdd_rail_cross');
  // patas de goma bajo las aletas
  [-1, 1].forEach(s => [-5.4, 5.4].forEach(x => cyl(bracket, 0.28, 0.05, rubber, x, flangeY - 0.02, s * (W / 2 + 0.62), 'hdd_rail_foot', 16)));

  const mountLiftY = -(flangeY - 0.045);
  root.userData = {
    model_key: 'hdd_35', type: 'HDD 3.5" SATA', label: 'HDD 3.5″', form_factor: '3.5"', interface: 'SATA III (según catálogo)', capacity: 'según catálogo',
    rpm: 'según catálogo', length_mm: 147, width_mm: 101.6, thickness_mm: 26.1, mount_lift_y: mountLiftY, mount_x: 23.9,
    inspired_by: 'Seagate BarraCuda 3.5" (logos y textos dibujados, no oficiales)', fallback: false,
    ports: { data: [-L / 2 - 0.14, bot + 0.28, dataZ], power: [-L / 2 - 0.14, bot + 0.28, pwrZ] }
  };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
