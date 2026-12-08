import * as THREE from 'three';
import { canvasTex } from './gpu.js?v=4';

// ===================== ALMACENAMIENTO: SSD M.2 NVMe 2280 + SSD SATA 2.5" =====================
// Unidades: centimetros. Logos y textos son dibujos propios (sin marcas reales).
// M.2: inspirado en un NVMe Gen4 de una cara con etiqueta negra (estilo Samsung 990 PRO).
// SATA: inspirado en un SSD de 2.5" con carcasa de aluminio (estilo Samsung 870 EVO).

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cyl(p, r, h, m, x, y, z, n = '', seg = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function plane(p, tex, w, h, x, y, z, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: !!o.alpha, roughness: o.rough ?? 0.55, metalness: o.metal ?? 0.2 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.rx) mesh.rotation.x = o.rx; if (o.ry) mesh.rotation.y = o.ry; if (o.rz) mesh.rotation.z = o.rz; if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}
function barcode(g, x, y, w, h, seed) {
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = '#000';
  for (let k = x + 6; k < x + w - 6;) { const bw = 1 + Math.floor(r() * 4); if (r() > 0.4) g.fillRect(k, y + 4, bw, h - 8); k += bw + 1 + Math.floor(r() * 2); }
}
function dm(g, x, y, s, seed) {
  let a = seed; const r = () => ((a = (a * 48271) % 2147483647) / 2147483647); const n = 14, c = s / n;
  g.fillStyle = '#fff'; g.fillRect(x, y, s, s); g.fillStyle = '#000';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i === 0 || j === n - 1 || (i === n - 1 && j % 2) || (j === 0 && i % 2) || r() > 0.55) g.fillRect(x + i * c, y + j * c, c, c);
}

// ---------- texturas M.2 ----------
const _t = {};
function m2LabelTex() { // etiqueta frontal negra (cubre controlador, DRAM y NAND)
  return _t.m2 || (_t.m2 = canvasTex(1600, 440, (g, w, h) => {
    g.fillStyle = '#0d0e10'; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#1b1d22'); gr.addColorStop(0.5, '#0d0e10'); gr.addColorStop(1, '#1b1d22');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c56a2a'; g.fillRect(60, 70, 8, 300);                      // franja cobre (capa de disipacion)
    g.fillStyle = '#f2f3f5'; g.font = 'bold 92px Arial'; g.textBaseline = 'alphabetic'; g.fillText('NVMe', 100, 165);
    g.fillStyle = '#c56a2a'; g.font = 'bold 92px Arial'; g.fillText('SSD', 380, 165);
    g.fillStyle = '#a7abb3'; g.font = '40px Arial'; g.fillText('PCIe 4.0 x4  \u00b7  M.2 2280', 102, 235);
    g.fillStyle = '#f2f3f5'; g.font = 'bold 110px Arial'; g.fillText('1TB', 102, 370);
    g.strokeStyle = '#3a3d45'; g.lineWidth = 3; g.strokeRect(1060, 60, 480, 320);
    g.fillStyle = '#8d929b'; g.font = '30px Arial'; g.fillText('SPEED UP TO', 1090, 120); g.fillStyle = '#f2f3f5'; g.font = 'bold 54px Arial'; g.fillText('7000 MB/s', 1090, 185);
    g.fillStyle = '#8d929b'; g.font = '26px Arial'; g.fillText('READ (EJEMPLO)', 1090, 225);
    g.fillStyle = '#c56a2a'; g.fillRect(1090, 260, 420, 4);
    g.fillStyle = '#8d929b'; g.font = '26px Arial'; g.fillText('S/N: EJ-0000-1TB', 1090, 320); g.fillText('P/N: M2-GEN4-1T0', 1090, 360);
  }));
}
function m2BackTex() { // reverso: etiqueta blanca de datos
  return _t.m2b || (_t.m2b = canvasTex(1600, 440, (g, w, h) => {
    g.fillStyle = '#16181c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#eceef0'; g.fillRect(260, 40, 1100, 360);
    g.fillStyle = '#111'; g.font = 'bold 44px Arial'; g.fillText('NVMe SSD  1TB', 290, 105);
    g.font = '28px Arial'; g.fillText('MODEL: M2-GEN4-1T0 (EJEMPLO)', 290, 150); g.fillText('3.3V \u2393 2.5A', 290, 190); g.fillText('MADE IN: EJEMPLO', 290, 230);
    barcode(g, 290, 260, 600, 90, 33); dm(g, 1180, 70, 150, 77);
    g.font = '22px Arial'; g.fillText('CE  FC  \u267B  UKCA', 960, 380);
  }));
}
function goldFingerTex(n) { // contactos dorados con huecos
  return canvasTex(256, 64, (g, w, h) => { g.fillStyle = '#16301f'; g.fillRect(0, 0, w, h);
    const pw = w / n; g.fillStyle = '#d4a944'; for (let i = 0; i < n; i++) g.fillRect(i * pw + pw * 0.18, 6, pw * 0.64, h - 6); });
}
function pcbTex() {
  return _t.pcb || (_t.pcb = canvasTex(512, 160, (g, w, h) => { g.fillStyle = '#121418'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#1f242b'; g.lineWidth = 2; for (let i = 0; i < 40; i++) { const y = 10 + Math.random() * (h - 20), x = Math.random() * w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 40 + Math.random() * 80, y); g.lineTo(x + 60 + Math.random() * 90, y + (Math.random() - 0.5) * 30); g.stroke(); }
    g.fillStyle = '#c8ccd4'; g.font = '11px Arial'; g.fillText('M.2 2280-D2-M  REV 1.0', 300, h - 10); }));
}

// ---------- SSD M.2 2280 (80 x 22 x 2.4 mm) ----------
// Marco local: X = largo (conector en -X), Y = ancho, Z = grosor (etiqueta en +Z).
export function buildM2() {
  const root = new THREE.Group(); root.name = 'ssd_m2_nvme';
  const L = 8.0, W = 2.2, T = 0.08;
  const pcb = mat(0x121418, { roughness: 0.7, metalness: 0.1 });
  box(root, L, W, T, pcb, 0, 0, 0, 'm2_pcb');
  plane(root, pcbTex(), L, W, 0, 0, T / 2 + 0.002, { name: 'm2_pcb_top' });
  plane(root, pcbTex(), L, W, 0, 0, -T / 2 - 0.002, { ry: Math.PI, name: 'm2_pcb_bottom' });
  // chips bajo la etiqueta: controlador, DRAM y 2 NAND (relieve visible en la etiqueta)
  const chip = mat(0x1a1b1f, { roughness: 0.45 });
  box(root, 1.5, 1.5, 0.12, chip, -2.2, 0, T / 2 + 0.06, 'm2_controller');
  box(root, 0.9, 1.1, 0.1, chip, -0.9, 0, T / 2 + 0.05, 'm2_dram');
  box(root, 1.6, 1.4, 0.13, chip, 0.8, 0, T / 2 + 0.065, 'm2_nand_1');
  box(root, 1.6, 1.4, 0.13, chip, 2.6, 0, T / 2 + 0.065, 'm2_nand_2');
  // etiqueta negra encima (ligeramente elevada para "abrazar" los chips)
  plane(root, m2LabelTex(), 6.9, 2.1, 0.35, 0, T / 2 + 0.135, { name: 'm2_label', rough: 0.45, metal: 0.35 });
  plane(root, m2BackTex(), 6.9, 2.1, 0.35, 0, -T / 2 - 0.004, { ry: Math.PI, name: 'm2_back_label', rough: 0.8, metal: 0 });
  // componentes pequenos sin cubrir (PMIC y condensadores cerca del conector)
  const cap = mat(0x6d5a3c, { roughness: 0.5 }), tiny = mat(0x2a2c31);
  for (let i = 0; i < 8; i++) box(root, 0.08, 0.04, 0.04, i % 2 ? cap : tiny, -3.45 + (i % 4) * 0.12, -0.75 + Math.floor(i / 4) * 0.25, T / 2 + 0.02);
  box(root, 0.3, 0.3, 0.06, chip, -3.35, 0.55, T / 2 + 0.03, 'm2_pmic');
  // conector M-key: contactos dorados en ambas caras + muesca
  const fl = 0.38;
  plane(root, goldFingerTex(29), 1.45, fl, -L / 2 + fl / 2, -0.35, T / 2 + 0.003, { rz: Math.PI / 2, metal: 0.9, rough: 0.25, name: 'm2_fingers_a' });
  plane(root, goldFingerTex(6), 0.36, fl, -L / 2 + fl / 2, 0.86, T / 2 + 0.003, { rz: Math.PI / 2, metal: 0.9, rough: 0.25 });
  box(root, 0.39, 0.12, T + 0.01, mat(0x0e1117, { roughness: 1 }), -L / 2 + 0.19, 0.6, 0, 'm2_mkey_notch');
  // semicirculo para el tornillo en el extremo
  box(root, 0.16, 0.34, T + 0.005, mat(0xd4a944, { metalness: 0.9, roughness: 0.3 }), L / 2 - 0.08, 0, 0, 'm2_screw_pad');
  root.userData = { model_key: 'ssd_m2_nvme', type: 'SSD M.2 NVMe', form_factor: 'M.2 2280 (M-key)', interface: 'PCIe 4.0 x4 \u00b7 NVMe',
    capacity: '1 TB', length_mm: 80, width_mm: 22, thickness_mm: 2.4, inspired_by: 'SSD NVMe Gen4 de una cara (estilo Samsung 990 PRO)' };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}

// ---------- texturas SATA ----------
function sataTopTex() {
  return _t.st || (_t.st = canvasTex(1400, 980, (g, w, h) => {
    g.fillStyle = '#26282d'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${(Math.random() * 0.03).toFixed(3)})`; g.fillRect(0, Math.random() * h, w, 1 + Math.random() * 2); }
    g.fillStyle = '#131418'; g.fillRect(70, 70, w - 140, h - 140);                    // marco oscuro
    g.fillStyle = '#1c1e23'; g.fillRect(90, 90, w - 180, h - 180);
    g.fillStyle = '#4fa3ff'; g.fillRect(90, 90, 14, h - 180);                         // franja de acento
    g.fillStyle = '#f2f3f5'; g.font = 'bold 170px Arial'; g.fillText('SSD', 170, 300);
    g.fillStyle = '#4fa3ff'; g.font = 'bold 66px Arial'; g.fillText('SATA III', 170, 400);
    g.fillStyle = '#a3a8b1'; g.font = '46px Arial'; g.fillText('6 Gb/s  \u00b7  2.5"  \u00b7  7 mm', 170, 480);
    g.fillStyle = '#f2f3f5'; g.font = 'bold 200px Arial'; g.fillText('1TB', 170, 760);
    g.strokeStyle = '#3a3d45'; g.lineWidth = 4; g.strokeRect(860, 560, 420, 280);
    g.fillStyle = '#8d929b'; g.font = '34px Arial'; g.fillText('UP TO', 890, 625); g.fillStyle = '#f2f3f5'; g.font = 'bold 64px Arial'; g.fillText('560 MB/s', 890, 705);
    g.fillStyle = '#8d929b'; g.font = '30px Arial'; g.fillText('READ (EJEMPLO)', 890, 760);
  }));
}
function sataBottomTex() {
  return _t.sb || (_t.sb = canvasTex(1400, 980, (g, w, h) => {
    g.fillStyle = '#2b2d32'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#eceef0'; g.fillRect(120, 120, w - 240, h - 240);
    g.fillStyle = '#111'; g.font = 'bold 64px Arial'; g.fillText('SATA SSD 1TB', 170, 220);
    g.font = '38px Arial'; ['MODEL: S25-SATA-1T0 (EJEMPLO)', 'S/N: EJ-2026-000001', 'RATED: 5V \u2393 1.0A', 'MADE IN: EJEMPLO'].forEach((s, i) => g.fillText(s, 170, 300 + i * 60));
    barcode(g, 170, 560, 760, 120, 91); dm(g, 1000, 520, 200, 19);
    g.font = '30px Arial'; g.fillText('CE  FC  \u267B  UKCA   WARRANTY VOID IF REMOVED', 170, 780);
  }));
}
function pinStripTex(n) {
  return canvasTex(256, 32, (g, w, h) => { g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, w, h); const pw = w / n; g.fillStyle = '#c9a24a';
    for (let i = 0; i < n; i++) g.fillRect(i * pw + pw * 0.25, h * 0.35, pw * 0.5, h * 0.3); });
}

// ---------- SSD SATA 2.5" (100 x 69.85 x 7 mm) ----------
// Marco local: X = largo (conectores en -X), Y = grosor (cara superior en +Y), Z = ancho.
export function buildSATA() {
  const root = new THREE.Group(); root.name = 'ssd_sata_25';
  const L = 10.0, H = 0.7, W = 6.985;
  const alu = mat(0x2b2d32, { metalness: 0.7, roughness: 0.38 });
  const blk = mat(0x0b0b0d, { roughness: 0.75 });
  // carcasa: cuerpo + borde biselado en la tapa
  box(root, L, H - 0.1, W, alu, 0, -0.05, 0, 'sata_shell');
  box(root, L - 0.12, 0.1, W - 0.12, alu, 0, H / 2 - 0.05, 0, 'sata_lid');
  [[1, 0], [-1, 0]].forEach(([s]) => { const e = box(root, L, 0.08, 0.08, mat(0x3d4047, { metalness: 0.8, roughness: 0.3 }), 0, H / 2 - 0.08, s * (W / 2 - 0.04)); e.rotation.x = Math.PI / 4; });
  plane(root, sataTopTex(), L - 0.3, W - 0.3, 0, H / 2 + 0.002, 0, { rx: -Math.PI / 2, rz: 0, name: 'sata_top_label', rough: 0.45, metal: 0.45 });
  plane(root, sataBottomTex(), L - 0.4, W - 0.4, 0, -H / 2 - 0.002, 0, { rx: Math.PI / 2, name: 'sata_bottom_label', metal: 0 });
  // agujeros de montaje: 2 por lateral + 4 abajo
  const hole = mat(0x050506, { roughness: 1 });
  [-1, 1].forEach(s => [-3.5, 3.1].forEach(x => { const c = cyl(root, 0.15, 0.04, hole, x, -0.1, s * (W / 2 + 0.001), '', 16); c.rotation.x = Math.PI / 2; }));
  [[-3.5, -2.5], [-3.5, 2.5], [3.1, -2.5], [3.1, 2.5]].forEach(([x, z]) => cyl(root, 0.15, 0.03, hole, x, -H / 2 - 0.003, z, '', 16));
  // conectores en el extremo (-X): datos 7 pines + alimentacion 15 pines, con su "L"
  const conn = new THREE.Group(); conn.name = 'sata_connectors'; conn.position.set(-L / 2 - 0.02, -0.02, 0); root.add(conn);
  box(conn, 0.06, 0.5, W - 0.4, mat(0x1a1b1f, { roughness: 0.8 }), 0, 0, 0);
  const dataZ = 1.85, pwrZ = -0.95;
  box(conn, 0.1, 0.24, 1.2, blk, -0.06, 0, dataZ, 'sata_data_port');
  box(conn, 0.1, 0.24, 2.2, blk, -0.06, 0, pwrZ, 'sata_power_port');
  box(conn, 0.1, 0.12, 0.1, blk, -0.06, 0.1, dataZ + 0.55); box(conn, 0.1, 0.12, 0.1, blk, -0.06, 0.1, pwrZ + 1.05);
  plane(conn, pinStripTex(7), 1.0, 0.18, -0.115, 0, dataZ, { ry: -Math.PI / 2, metal: 0.6 });
  plane(conn, pinStripTex(15), 2.0, 0.18, -0.115, 0, pwrZ, { ry: -Math.PI / 2, metal: 0.6 });
  root.userData = { model_key: 'ssd_sata_25', type: 'SSD SATA 2.5"', form_factor: '2.5" \u00b7 7 mm', interface: 'SATA III 6 Gb/s',
    capacity: '1 TB', length_mm: 100, width_mm: 70, thickness_mm: 7, inspired_by: 'SSD 2.5" con carcasa de aluminio (estilo Samsung 870 EVO)',
    ports: { data: [-L / 2 - 0.12, -0.02, dataZ], power: [-L / 2 - 0.12, -0.02, pwrZ] } };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
