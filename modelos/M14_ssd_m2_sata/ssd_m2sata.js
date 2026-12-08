import * as THREE from 'three';
import { canvasTex } from '../M3_gpu_generic/gpu_shared_helpers.js';

// M.14 · SSD M.2 SATA 2280 (model_key: ssd_m2_sata)
// Inspirado en fotos libres de un Samsung PM871a y un Toshiba M.2 2280 (Wikimedia Commons, CC BY-SA 4.0).
// Diferencias con el NVMe (ssd_m2_nvme): PCB AZUL de una sola cara, DOS muescas (llave B+M),
// DRAM visible al lado del conector, etiqueta blanca sobre la NAND y reverso casi liso.
// Textos y logos son dibujos propios; capacidad, serie y numero de parte son de ejemplo.
// Unidades: centimetros. Marco local: X = largo (conector en -X), Y = ancho, Z = grosor (cara con chips en +Z).

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cylZ(p, r, h, m, x, y, z, n = '', seg = 24) { // cilindro con eje Z
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); mesh.rotation.x = Math.PI / 2; mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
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
  let a = seed; const r = () => ((a = (a * 48271) % 2147483647) / 2147483647); const n = 16, c = s / n;
  g.fillStyle = '#fff'; g.fillRect(x, y, s, s); g.fillStyle = '#000';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i === 0 || j === n - 1 || (i === n - 1 && j % 2) || (j === 0 && i % 2) || r() > 0.52) g.fillRect(x + i * c, y + j * c, c, c);
}

const _t = {};
function pcbFrontTex() { // PCB azul con pistas, vias y serigrafia blanca fina
  return _t.pf || (_t.pf = canvasTex(1600, 440, (g, w, h) => {
    g.fillStyle = '#1d3b92'; g.fillRect(0, 0, w, h);
    let s = 91; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    g.strokeStyle = '#2c52b8'; g.lineWidth = 3;
    for (let i = 0; i < 110; i++) { const y = 20 + r() * (h - 40), x = r() * w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 40 + r() * 140, y); g.lineTo(x + 70 + r() * 150, y + (r() - 0.5) * 60); g.stroke(); }
    g.fillStyle = '#15296a'; for (let i = 0; i < 260; i++) { g.beginPath(); g.arc(r() * w, r() * h, 3, 0, 7); g.fill(); }
    g.fillStyle = '#d9deee'; g.font = '16px Arial'; g.fillText('M.2 2280-S3-B-M   REV A0', 1120, 420); g.fillText('94V-0', 1500, 30);
    g.font = '13px Arial'; g.fillText('1', 90, 40); g.fillText('75', 90, 420);
  }));
}
function pcbBackTex() { // reverso: azul casi liso con zonas de cobre (contorno), pad blanco, logo y textos
  return _t.pb || (_t.pb = canvasTex(1600, 440, (g, w, h) => {
    g.fillStyle = '#1f3d94'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#13286b'; g.lineWidth = 4;
    g.strokeRect(70, 350, 1380, 70);                                   // franja larga de aislamiento
    g.beginPath(); g.moveTo(140, 190); g.lineTo(520, 190); g.lineTo(560, 130); g.lineTo(900, 130); g.lineTo(940, 190); g.lineTo(940, 300); g.lineTo(140, 300); g.closePath(); g.stroke();
    g.fillStyle = '#eef0f6'; g.fillRect(740, 250, 120, 120);            // pad blanco (termico)
    g.fillStyle = '#d9deee'; g.font = 'bold 20px Arial';
    g.fillText('G0011A  A0011A', 1020, 60); g.fillText('P-77   94V-0', 1020, 90); g.fillText('REV A0   EJEMPLO', 1020, 120);
    g.strokeStyle = '#e8ebf5'; g.lineWidth = 3; g.strokeRect(1030, 150, 70, 70);
    g.beginPath(); g.moveTo(1045, 205); g.quadraticCurveTo(1050, 165, 1090, 165); g.stroke();
    g.fillStyle = '#b8c0da'; g.font = '16px Arial'; g.fillText('X10608', 640, 215);
    g.fillStyle = '#c9a24a'; for (let i = 0; i < 4; i++) g.fillRect(560 + i * 18, 90, 10, 14);  // pads de prueba
  }));
}
function labelTex() { // etiqueta blanca sobre la NAND (estilo etiqueta de SSD, texto propio)
  return _t.lb || (_t.lb = canvasTex(1780, 660, (g, w, h) => {
    g.fillStyle = '#f2f3f5'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111'; g.font = 'bold 74px Arial'; g.fillText('SOLID STATE DRIVE', 70, 120);
    g.font = '40px Arial'; g.fillStyle = '#333'; g.fillText('SATA III 6Gb/s  \u00b7  M.2 2280  \u00b7  B+M key', 70, 182);
    g.fillStyle = '#111'; g.font = 'bold 130px Arial'; g.fillText('512GB', 70, 330);
    g.font = '30px Arial'; g.fillStyle = '#444'; g.fillText('P/N: M2S-2280-512 (EJEMPLO)', 70, 385); g.fillText('S/N: EJ-0000-512G', 70, 425); g.fillText('DC +3.3V  1.4A', 70, 465);
    dm(g, 1280, 60, 190, 41); dm(g, 1530, 60, 150, 7);
    barcode(g, 70, 500, 760, 110, 55); barcode(g, 900, 470, 380, 70, 13);
    // marcas de certificacion dibujadas (genericas)
    g.strokeStyle = '#111'; g.lineWidth = 6; g.fillStyle = '#111'; g.font = 'bold 56px Arial';
    g.fillText('CE', 1330, 360); g.beginPath(); g.arc(1560, 330, 52, 0, 7); g.stroke(); g.font = 'bold 40px Arial'; g.fillText('10', 1538, 344);
    g.font = '28px Arial'; g.fillText('RoHS   UKCA   \u267B', 1290, 440);
    g.fillStyle = '#e8d44d'; g.fillRect(1180, 520, 540, 100); g.fillStyle = '#111'; g.font = '28px Arial'; g.fillText('Warranty void if unsealed', 1200, 580);
  }));
}
function chipTex(txt) {
  return canvasTex(400, 520, (g, w, h) => {
    g.fillStyle = '#17181c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d7dae0'; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#d7dae0'; g.beginPath(); g.arc(50, 50, 12, 0, 7); g.fill();
    g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.fillText(txt, 0, -10);
    g.font = '30px Arial'; g.fillStyle = '#9ea3ae'; g.fillText('256M x16  EJ', 0, 60); g.restore();
  });
}
function fingersTex(n) { // contactos dorados sobre fondo transparente
  return canvasTex(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const pw = w / n; g.fillStyle = '#d6ab45'; for (let i = 0; i < n; i++) g.fillRect(i * pw + pw * 0.16, 0, pw * 0.68, h);
  });
}

export function buildM2Sata() {
  const root = new THREE.Group(); root.name = 'ssd_m2_sata';
  const L = 8.0, W = 2.2, T = 0.08;
  const blue = mat(0x1d3b92, { roughness: 0.55, metalness: 0.1 });
  box(root, L, W, T, blue, 0, 0, 0, 'm2s_pcb');
  plane(root, pcbFrontTex(), L, W, 0, 0, T / 2 + 0.002, { name: 'm2s_pcb_top' });
  plane(root, pcbBackTex(), L, W, 0, 0, -T / 2 - 0.002, { ry: Math.PI, name: 'm2s_pcb_bottom' });

  // ---- chips ----
  const chipM = mat(0x17181c, { roughness: 0.42, metalness: 0.2 });
  const dramMat = [chipM, chipM, chipM, chipM, new THREE.MeshStandardMaterial({ map: chipTex('DRAM 4Gb'), roughness: 0.4, metalness: 0.2 }), chipM];
  const dram = new THREE.Mesh(new THREE.BoxGeometry(1.06, 1.38, 0.1), dramMat); dram.position.set(-2.04, -0.27, T / 2 + 0.05); dram.name = 'm2s_dram'; root.add(dram);
  box(root, 0.42, 0.37, 0.06, chipM, -3.18, 0.67, T / 2 + 0.03, 'm2s_pmic');                    // PMIC
  box(root, 0.46, 0.3, 0.06, chipM, -3.2, -0.37, T / 2 + 0.03, 'm2s_pmic_2');
  box(root, 1.0, 1.0, 0.12, chipM, -0.65, 0, T / 2 + 0.06, 'm2s_controller');                  // bajo la etiqueta
  box(root, 1.5, 1.4, 0.12, chipM, 0.9, 0, T / 2 + 0.06, 'm2s_nand_1');
  box(root, 1.6, 1.5, 0.12, chipM, 2.9, 0, T / 2 + 0.06, 'm2s_nand_2');                         // asoma a la derecha de la etiqueta
  // etiqueta blanca (un poco elevada, abraza los chips)
  plane(root, labelTex(), 4.45, 1.65, 0.93, 0, T / 2 + 0.135, { name: 'm2s_label', rough: 0.5, metal: 0 });
  box(root, 4.45, 1.65, 0.01, mat(0xcfd2d8, { roughness: 0.6, metalness: 0 }), 0.93, 0, T / 2 + 0.128, 'm2s_label_edge');

  // ---- componentes pasivos junto al conector y la DRAM ----
  const tan = mat(0xb59a63, { roughness: 0.5 }), grey = mat(0x7d8088, { roughness: 0.5 }), dk = mat(0x24262b);
  const pts = [[-3.55, 0.95], [-3.4, 0.95], [-3.55, 0.35], [-3.35, 0.2], [-3.5, -0.15], [-3.45, -0.75], [-3.3, -0.85], [-3.0, -0.8], [-2.9, 0.95], [-2.75, 0.85], [-2.85, 0.2], [-2.7, -0.7], [-1.3, 0.85], [-1.3, -0.85], [-1.25, 0.2], [-2.95, 0.05]];
  pts.forEach((p, i) => box(root, 0.1, 0.06, 0.05, i % 3 === 0 ? grey : (i % 2 ? tan : dk), p[0], p[1], T / 2 + 0.025, 'm2s_smd'));
  [[-3.0, 0.45], [-2.95, -0.2], [-3.55, -0.5]].forEach(p => box(root, 0.2, 0.14, 0.09, dk, p[0], p[1], T / 2 + 0.045, 'm2s_inductor'));

  // ---- conector B+M: contactos en ambas caras, 3 grupos y 2 muescas ----
  const fl = 0.38, X0 = -L / 2 + fl / 2 + 0.01;
  [[0.83, 0.26, 3], [0.115, 0.85, 10], [-0.815, 0.37, 4]].forEach(([yc, len, n], i) => {
    plane(root, fingersTex(n), len, fl, X0, yc, T / 2 + 0.004, { rz: Math.PI / 2, alpha: true, metal: 0.9, rough: 0.25, name: 'm2s_fingers_top_' + i });
    plane(root, fingersTex(n), len, fl, X0, yc, -T / 2 - 0.004, { rz: Math.PI / 2, ry: Math.PI, alpha: true, metal: 0.9, rough: 0.25, name: 'm2s_fingers_bot_' + i });
  });
  const notchM = mat(0x0c0f16, { roughness: 1, metalness: 0 });
  box(root, 0.4, 0.16, T + 0.012, notchM, -L / 2 + 0.2, 0.62, 0, 'm2s_notch_B');
  box(root, 0.4, 0.32, T + 0.012, notchM, -L / 2 + 0.2, -0.47, 0, 'm2s_notch_M');

  // ---- extremo del tornillo: muesca semicircular con aro dorado y 2 orificios en las esquinas ----
  const gold = mat(0xd4a944, { metalness: 0.9, roughness: 0.3 });
  cylZ(root, 0.2, T + 0.006, gold, L / 2, 0, 0, 'm2s_screw_ring', 28);
  cylZ(root, 0.14, T + 0.012, notchM, L / 2, 0, 0, 'm2s_screw_notch', 28);
  [[1, 1], [1, -1]].forEach(([, sy]) => {
    cylZ(root, 0.09, T + 0.005, gold, L / 2 - 0.18, sy * 0.88, 0, 'm2s_hole_ring', 20);
    cylZ(root, 0.05, T + 0.012, notchM, L / 2 - 0.18, sy * 0.88, 0, 'm2s_hole', 20);
  });

  root.userData = { model_key: 'ssd_m2_sata', type: 'SSD M.2 SATA', form_factor: 'M.2 2280 (B+M key)', interface: 'SATA III 6 Gb/s',
    capacity: '512 GB', length_mm: 80, width_mm: 22, thickness_mm: 2.4, keys: 'B+M', sides: 1,
    note: 'Requiere ranura M.2 con soporte SATA; la ranura M.2 NVMe-only no lo reconoce.',
    inspired_by: 'SSD M.2 SATA 2280 (fotos Samsung PM871a y Toshiba, CC BY-SA 4.0)' };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
