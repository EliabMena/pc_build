import * as THREE from 'three';
import { canvasTex, bladeGeometry } from './gpu.js?v=4';
import { fan120 } from './cooler.js?v=2';

// ===================== GABINETE + FUENTE DE PODER =====================
// Unidades: centimetros. Marco = el de la placa madre (origen en el centro de la placa):
//   X = profundidad (panel trasero en -X, frente en +X), Y = alto, Z = ancho (vidrio en +Z, bandeja en -Z).
// Gabinete: media torre ATX inspirada en Corsair 4000D Airflow (frente de malla triangular, vidrio templado,
//   cubierta de fuente, 3 x 120 frente + 1 x 120 trasero). Fuente: ATX modular generica de 750 W
//   (etiqueta inspirada en la de be quiet! Straight Power 12). Logos y textos son dibujos propios.

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
const boxMM = (p, x0, x1, y0, y1, z0, z1, m, n = '') => box(p, x1 - x0, y1 - y0, z1 - z0, m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, n);
function cyl(p, r, h, m, x, y, z, axis = 'y', n = '', seg = 32) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  if (axis === 'z') mesh.rotation.x = Math.PI / 2; else if (axis === 'x') mesh.rotation.z = Math.PI / 2;
  mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function plane(p, tex, w, h, x, y, z, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: !!o.alpha, alphaTest: o.alpha ? 0.4 : 0, roughness: o.rough ?? 0.6,
    metalness: o.metal ?? 0.35, side: o.double ? THREE.DoubleSide : THREE.FrontSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.ry) mesh.rotation.y = o.ry; if (o.rx) mesh.rotation.x = o.rx; if (o.rz) mesh.rotation.z = o.rz;
  if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}
const noise = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * a})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); } };

// ---------- texturas ----------
const _t = {};
function triMeshTex() { // frente 4000D Airflow: malla de triangulos con borde liso; huecos transparentes
  return _t.tri || (_t.tri = canvasTex(1024, 2048, (g, w, h) => {
    g.fillStyle = '#17181c'; g.fillRect(0, 0, w, h); noise(g, w, h, 9000, 0.08);
    g.globalCompositeOperation = 'destination-out';
    const s = 22, hh = s * 0.87, m = 46;
    for (let r = 0, y = m; y < h - m - hh; r++, y += hh + 4) for (let c = 0, x = m + (r % 2) * (s / 2 + 2); x < w - m - s; c++, x += s / 2 + 2) {
      g.beginPath(); if (c % 2) { g.moveTo(x, y); g.lineTo(x + s, y); g.lineTo(x + s / 2, y + hh); } else { g.moveTo(x, y + hh); g.lineTo(x + s, y + hh); g.lineTo(x + s / 2, y); }
      g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }));
}
function hexTex(key, w0, h0, r = 9, solid = false) { // malla hexagonal (filtro superior / inferior, rejilla de la fuente)
  return _t[key] || (_t[key] = canvasTex(w0, h0, (g, w, h) => {
    g.fillStyle = solid ? '#121315' : '#1a1b1f'; g.fillRect(0, 0, w, h); noise(g, w, h, 3000, 0.06);
    if (!solid) g.globalCompositeOperation = 'destination-out'; else g.fillStyle = '#030304';
    const dx = r * 1.9, dy = r * 1.65;
    for (let j = 0, y = r + 4; y < h - r; j++, y += dy) for (let x = r + 4 + (j % 2) * dx / 2; x < w - r; x += dx) {
      g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; g.lineTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82); } g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }));
}
function glassTex() { // vidrio templado: borde serigrafiado negro + tinte y reflejo
  return _t.glass || (_t.glass = canvasTex(1024, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(150,170,195,0.16)'); gr.addColorStop(0.45, 'rgba(120,135,160,0.07)');
    gr.addColorStop(0.5, 'rgba(220,230,245,0.20)'); gr.addColorStop(0.56, 'rgba(120,135,160,0.07)'); gr.addColorStop(1, 'rgba(90,100,120,0.12)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(8,8,10,0.97)'; const b = 34; g.fillRect(0, 0, w, b); g.fillRect(0, h - b, w, b); g.fillRect(0, 0, b, h); g.fillRect(w - b, 0, b, h);
  }));
}
function shroudTex() { // lateral de la cubierta de fuente: ranuras + rotulo estampado
  return _t.shroud || (_t.shroud = canvasTex(2048, 512, (g, w, h) => {
    g.fillStyle = '#18191d'; g.fillRect(0, 0, w, h); noise(g, w, h, 6000, 0.06);
    g.fillStyle = '#0a0a0c'; for (let i = 0; i < 9; i++) g.fillRect(140 + i * 42, 150, 22, 210);
    g.fillStyle = '#2b2d33'; g.font = 'bold 120px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MID TOWER', w * 0.62, h * 0.52);
    g.strokeStyle = '#26282e'; g.lineWidth = 6; g.strokeRect(40, 40, w - 80, h - 80);
  }));
}
function slotTex() { // tapa de ranura PCIe con perforaciones
  return _t.slot || (_t.slot = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#1c1d22'; g.fillRect(0, 0, w, h); g.fillStyle = '#050506';
    for (let x = 60; x < w - 60; x += 26) g.fillRect(x, 20, 14, 24);
  }));
}
function capTex(txt) {
  return _t['cap' + txt] || (_t['cap' + txt] = canvasTex(256, 256, (g, w) => {
    g.fillStyle = '#121316'; g.fillRect(0, 0, w, w); g.strokeStyle = '#3a3d45'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, w / 2, w * 0.44, 0, 7); g.stroke();
    g.fillStyle = '#cfd2d8'; g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, w / 2, w / 2 + 3);
  }));
}
function grommetTex() { // pasacables de goma con ranura
  return _t.grom || (_t.grom = canvasTex(128, 512, (g, w, h) => {
    g.fillStyle = '#0c0c0e'; g.fillRect(0, 0, w, h); g.fillStyle = '#020203'; g.fillRect(w / 2 - 3, 20, 6, h - 40);
    g.strokeStyle = '#1d1e22'; g.lineWidth = 3; for (let y = 40; y < h - 30; y += 34) { g.beginPath(); g.moveTo(w / 2, y); g.lineTo(12, y + 12); g.moveTo(w / 2, y); g.lineTo(w - 12, y + 12); g.stroke(); }
  }));
}

// ---------- texturas de la fuente ----------
function psuLabelTex() { // etiqueta tecnica (inspirada en la de be quiet! Straight Power 12; datos de un modelo generico)
  return _t.psuLab || (_t.psuLab = canvasTex(1600, 900, (g, w, h) => {
    g.fillStyle = '#16171a'; g.fillRect(0, 0, w, h); noise(g, w, h, 4000, 0.05);
    const T = (s, x, y, f = 30, c = '#e9eaee', a = 'left', b = '') => { g.fillStyle = c; g.font = `${b} ${f}px Arial`; g.textAlign = a; g.textBaseline = 'middle'; g.fillText(s, x, y); };
    T('VOLTRA', 60, 70, 54, '#ffffff', 'left', 'bold'); T('POWER 750', 360, 70, 54, '#ffffff', 'left', 'bold');
    T('Model : VP-750M', 1200, 58, 34); T('ATX 3.0 · Switching Power Supply', 1200, 98, 22, '#b9bbc2');
    // tabla de salidas
    const x0 = 60, y0 = 140, cw = [260, 120, 120, 560, 120, 120], rh = 64;
    const rows = [['AC Input', '100-240Vac   50-60Hz   10-5A', '', '', '', ''], ['DC Output', '3.3V', '5V', '12V', '-12V', '5VSB'],
      ['Max. Current', '20A', '20A', '62.5A', '0.3A', '2.5A'], ['Max. Combined', '120W', '', '750W', '3.6W', '12.5W'], ['', '750W', '', '', '', '']];
    g.strokeStyle = '#d9dbe0'; g.lineWidth = 2;
    rows.forEach((r, i) => { let x = x0; r.forEach((c, j) => { const wdt = (i === 0 && j === 1) ? cw.slice(1).reduce((a, b) => a + b) : (i === 4 && j === 1 ? cw.slice(1).reduce((a, b) => a + b) : cw[j]);
      if ((i === 0 || i === 4) && j > 1) return; g.strokeRect(x, y0 + i * rh, wdt, rh); T(c, x + wdt / 2, y0 + i * rh + rh / 2, 26, '#e9eaee', 'center'); x += wdt; }); });
    // iconos de certificacion
    const ic = (x, y, s) => { g.strokeStyle = '#e9eaee'; g.lineWidth = 3; g.strokeRect(x, y, 86, 86); T(s, x + 43, y + 44, 26, '#e9eaee', 'center', 'bold'); };
    ic(1400, 150, '80+'); ic(1400, 250, 'CE'); ic(1400, 350, 'FC'); ic(1400, 450, 'UL');
    g.fillStyle = '#c9a54a'; g.fillRect(1290, 150, 90, 86); T('GOLD', 1335, 193, 22, '#16171a', 'center', 'bold');
    T('Caution! Do not remove the cover. No user serviceable parts inside.', 60, 500, 26, '#c9cbd2');
    T('Attention! Ne pas ouvrir le bloc. Aucune pièce réparable à l\'intérieur.', 60, 540, 26, '#c9cbd2');
    // codigo de barras + serie (ejemplo)
    g.fillStyle = '#f2f2f2'; g.fillRect(60, 620, 760, 200); g.fillStyle = '#000';
    for (let x = 90; x < 790; x += 3 + Math.floor(Math.random() * 6)) g.fillRect(x, 640, 1 + Math.floor(Math.random() * 4), 120);
    T('S/N: VP750M0000123456 (ejemplo)', 440, 795, 26, '#000', 'center');
    T('Made in China', 1480, 800, 26, '#c9cbd2', 'right');
  }));
}
function psuBrandTex() { // costado: logotipo grande
  return _t.psuBr || (_t.psuBr = canvasTex(1600, 900, (g, w, h) => {
    g.fillStyle = '#121316'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 0.05);
    g.fillStyle = '#e6e7eb'; g.font = 'bold 190px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('VOLTRA', w / 2, h * 0.42);
    g.fillStyle = '#8c8f97'; g.font = '70px Arial'; g.fillText('750W · 80 PLUS GOLD · FULL MODULAR', w / 2, h * 0.66);
    g.fillStyle = '#c9a54a'; g.fillRect(w * 0.2, h * 0.78, w * 0.6, 8);
  }));
}
function modularTex() { // panel modular: conectores serigrafiados
  return _t.mod || (_t.mod = canvasTex(1024, 600, (g, w, h) => {
    g.fillStyle = '#0f1012'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d9dbe0'; g.font = 'bold 26px Arial'; g.textAlign = 'center';
    [['MB 24P', 120, 120], ['CPU 8P', 330, 70], ['CPU 8P', 330, 250], ['PCIe 16P', 560, 70], ['PCIe 8P', 560, 250], ['PCIe 8P', 760, 70], ['SATA/PERIF', 760, 250], ['SATA/PERIF', 920, 250]]
      .forEach(([s, x, y]) => g.fillText(s, x, y + 160));
    g.fillStyle = '#c9a54a'; g.fillRect(40, 540, 944, 6);
    g.fillStyle = '#8c8f97'; g.font = '24px Arial'; g.fillText('USE ONLY ORIGINAL MODULAR CABLES', w / 2, 580);
  }));
}
function sleeveTex() { // cable mallado
  if (_t.sleeve) return _t.sleeve;
  const t = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#111215'; g.fillRect(0, 0, w, h); g.strokeStyle = '#2a2c33'; g.lineWidth = 3;
    for (let k = -h; k < w + h; k += 8) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke(); } });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(20, 1); return (_t.sleeve = t);
}

// ---------- ventilador de fuente 135 mm con rejilla de alambre ----------
function psuFan(p, x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.x = Math.PI / 2; p.add(g); // mira hacia -Y
  const holeM = mat(0x070708, { roughness: 0.9 });
  const disk = new THREE.Mesh(new THREE.CircleGeometry(6.6, 64), holeM); disk.position.z = -0.02; g.add(disk);
  const rotor = new THREE.Group(); rotor.name = 'fan_rotor'; rotor.userData.speed = 4; rotor.position.z = 0.15; g.add(rotor);
  const bgeo = bladeGeometry(1.8, 6.3, 7, { sweep: 0.9, pitch: 0.9, wRoot: 0.7, wTip: 1.0, thick: 0.06 });
  const bm = new THREE.MeshStandardMaterial({ color: 0x1a1b1f, roughness: 0.5, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(bgeo, bm); b.rotation.z = i * 2 * Math.PI / 7; rotor.add(b); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.5, 48), mat(0x141518)); hub.rotation.x = Math.PI / 2; rotor.add(hub);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(1.75, 48), new THREE.MeshStandardMaterial({ map: capTex('V'), roughness: 0.4 })); cap.position.z = 0.26; rotor.add(cap);
  // rejilla: anillos concentricos + 4 radios
  const wire = mat(0x2a2b30, { metalness: 0.7, roughness: 0.35 });
  [2.2, 3.4, 4.6, 5.8, 6.6].forEach(r => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.06, 6, 96), wire); t.position.z = 0.5; g.add(t); });
  for (let i = 0; i < 4; i++) { const s = box(g, 13.2, 0.12, 0.1, wire, 0, 0, 0.5); s.rotation.z = i * Math.PI / 4 + Math.PI / 8; }
  cyl(g, 1.0, 0.1, wire, 0, 0, 0.52, 'z');
  const rim = new THREE.Mesh(new THREE.TorusGeometry(6.75, 0.18, 8, 96), mat(0x0c0c0e)); rim.position.z = 0.25; g.add(rim);
  return g;
}

// ---------- FUENTE DE PODER ATX (150 x 86 x 160 mm), modular ----------
// Marco local: X = profundidad (cara trasera con el enchufe en -X), Y = alto, Z = ancho. Ventilador abajo (-Y).
export function buildPSU() {
  const root = new THREE.Group(); root.name = 'psu_generic';
  const L = 16, H = 8.6, W = 15;
  const shell = mat(0x141518, { roughness: 0.5, metalness: 0.45 });
  const blk = mat(0x08080a, { roughness: 0.8 });
  const steel = mat(0x9da2aa, { metalness: 0.8, roughness: 0.3 });
  // carcasa con aristas biseladas
  box(root, L, H, W, shell, 0, 0, 0, 'psu_shell');
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => { const e = box(root, L, 0.18, 0.18, mat(0x26282d, { metalness: 0.6, roughness: 0.3 }), 0, a * H / 2, b * W / 2); e.rotation.x = Math.PI / 4; });
  // costados: etiqueta tecnica (+Z) y logotipo (-Z)
  plane(root, psuLabelTex(), L - 1.2, H - 1.2, 0, 0, W / 2 + 0.01, { name: 'psu_label', metal: 0.2 });
  plane(root, psuBrandTex(), L - 1.2, H - 1.2, 0, 0, -W / 2 - 0.01, { ry: Math.PI, name: 'psu_brand', metal: 0.2 });
  // arriba: placa lisa con franja dorada; abajo: ventilador 135 mm
  box(root, L - 2, 0.05, 0.3, mat(0xc9a54a, { metalness: 0.8, roughness: 0.3 }), 0, H / 2 + 0.03, -W / 2 + 1.2, 'psu_gold_stripe');
  plane(root, psuBrandTex(), 9, 5, 0.5, H / 2 + 0.01, 1.5, { rx: -Math.PI / 2, metal: 0.2 });
  psuFan(root, 0.5, -H / 2 - 0.01, 0);
  // cara trasera (-X): rejilla hexagonal + enchufe C14 + interruptor
  plane(root, hexTex('psuHex', 1024, 600, 10, true), W - 1.2, H - 1.4, -L / 2 - 0.01, 0.2, 0, { ry: -Math.PI / 2, name: 'psu_rear_grill' });
  const sock = new THREE.Group(); sock.position.set(-L / 2 - 0.15, -1.6, -3.6); root.add(sock);
  box(sock, 0.3, 2.4, 3.0, blk); box(sock, 0.32, 1.6, 2.2, mat(0x020203)); // C14
  [-0.6, 0, 0.6].forEach((z, i) => box(sock, 0.34, i === 1 ? 0.5 : 0.4, 0.18, steel, 0, i === 1 ? 0.35 : -0.25, z));
  box(root, 0.3, 1.6, 1.0, blk, -L / 2 - 0.15, -1.6, -0.8, 'psu_switch'); box(root, 0.34, 0.7, 0.8, mat(0x26272c), -L / 2 - 0.2, -1.3, -0.8);
  // cara delantera (+X): panel modular con conectores reales (24P, 2 x CPU 8P, 12VHPWR, 2 x PCIe 8P, 2 x SATA)
  plane(root, modularTex(), W - 1.0, H - 1.0, L / 2 + 0.01, 0, 0, { ry: Math.PI / 2, name: 'psu_modular_panel' });
  const port = (y, z, w, h, n) => { const g = new THREE.Group(); g.position.set(L / 2 + 0.2, y, z); root.add(g);
    box(g, 0.4, h, w, blk, 0, 0, 0, n); for (let i = 0; i < Math.round(w / 0.42); i++) for (let j = 0; j < Math.round(h / 0.42); j++)
      box(g, 0.42, 0.24, 0.24, mat(0x1c1d21), 0.02, -h / 2 + 0.21 + j * 0.42, -w / 2 + 0.21 + i * 0.42); };
  port(1.6, 5.2, 2.6, 1.5, 'psu_port_24p');
  port(2.4, 2.6, 1.7, 0.85, 'psu_port_cpu1'); port(-0.6, 2.6, 1.7, 0.85, 'psu_port_cpu2');
  port(2.4, 0.1, 1.9, 0.6, 'psu_port_12vhpwr'); port(-0.6, 0.1, 1.7, 0.85, 'psu_port_pcie1');
  port(2.4, -2.6, 1.7, 0.85, 'psu_port_pcie2'); port(-0.6, -2.6, 1.7, 0.6, 'psu_port_sata1'); port(-0.6, -4.8, 1.7, 0.6, 'psu_port_sata2');
  // tornillos de la carcasa trasera
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => cyl(root, 0.22, 0.12, steel, -L / 2 - 0.08, a * (H / 2 - 0.8), b * (W / 2 - 0.8), 'x'));
  root.userData = { model_key: 'psu_generic', type: 'ATX modular', inspired_by: 'Fuente ATX 3.0 generica (etiqueta estilo be quiet! Straight Power 12)',
    wattage: 750, efficiency: '80 PLUS Gold', dims: '150 × 86 × 160 mm', length_mm: 160, fan: '135 mm',
    connectors: '24P, 2 × CPU 8P, 12VHPWR, 2 × PCIe 8P, 2 × SATA' };
  return root;
}

// ---------- GABINETE media torre (inspirado en Corsair 4000D Airflow; alto ampliado para el AIO en el techo) ----------
// Interior: placa ATX en z = 0 (bandeja detras, en -Z), panel trasero en x = -12.8, frente en +X.
export const CASE_DIMS = { X0: -13.4, X1: 33.2, Y0: -26.2, Y1: 22.8, Z0: -3.6, Z1: 19.4 };
function panelShape(w0, w1, h0, h1, holes = []) { // forma rectangular en (u = Z, v = Y) con huecos
  const s = new THREE.Shape(); s.moveTo(w0, h0); s.lineTo(w1, h0); s.lineTo(w1, h1); s.lineTo(w0, h1); s.closePath();
  holes.forEach(h => { const p = new THREE.Path();
    if (h.r) p.absarc(h.u, h.v, h.r, 0, Math.PI * 2, true); else { p.moveTo(h.u0, h.v0); p.lineTo(h.u0, h.v1); p.lineTo(h.u1, h.v1); p.lineTo(h.u1, h.v0); p.closePath(); }
    s.holes.push(p); });
  return s;
}
function tube(p, pts, r, m, n = '') {
  const c = new THREE.CatmullRomCurve3(pts.map(a => new THREE.Vector3(...a)));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(c, 48, r, 12, false), m); if (n) mesh.name = n; p.add(mesh); return mesh;
}

export function buildCase() {
  const { X0, X1, Y0, Y1, Z0, Z1 } = CASE_DIMS, t = 0.1;
  const root = new THREE.Group(); root.name = 'case_midtower';
  const steel = mat(0x16171b, { roughness: 0.55, metalness: 0.5 });
  const steelIn = mat(0x111215, { roughness: 0.7, metalness: 0.35 });
  const blk = mat(0x07070a, { roughness: 0.85 });
  const zinc = mat(0xb8bcc4, { metalness: 0.85, roughness: 0.3 });
  const ZC = (Z0 + Z1) / 2;

  // --- chasis: techo, piso, lateral trasero (detras de la bandeja), marcos ---
  const top = new THREE.Group(); top.name = 'case_top'; root.add(top);
  boxMM(top, X0, X1, Y1 - 0.6, Y1, Z0, Z1, steel, 'top_panel_frame');
  plane(top, hexTex('topHex', 1024, 512, 9), X1 - X0 - 9, Z1 - Z0 - 4, (X0 + X1) / 2 - 3, Y1 + 0.01, ZC, { rx: -Math.PI / 2, alpha: false, name: 'top_dust_filter' });
  // E/S frontal en el techo (boton, LED, 2 x USB-A, USB-C, audio)
  const fio = new THREE.Group(); fio.position.set(X1 - 2.2, Y1 + 0.02, 0); top.add(fio);
  cyl(fio, 0.75, 0.25, zinc, 0, 0.1, ZC + 6.5, 'y', 'power_button', 48);
  const ring = cyl(fio, 0.8, 0.05, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 0, 0.06, ZC + 6.5, 'y', 'power_led', 48);
  cyl(fio, 0.35, 0.22, mat(0x2a2b30), 0, 0.08, ZC + 4.6, 'y', 'reset_button');
  [[ZC + 2.2, 'usb_a1'], [ZC + 0.4, 'usb_a2']].forEach(([z, n]) => { box(fio, 0.6, 0.06, 1.35, blk, 0, 0.03, z, n); box(fio, 0.3, 0.07, 1.0, mat(0x1d5bd6), 0.06, 0.04, z); });
  box(fio, 0.4, 0.06, 0.95, blk, 0, 0.03, ZC - 1.2, 'usb_c'); cyl(fio, 0.22, 0.07, blk, 0, 0.03, ZC - 2.6, 'y', 'audio_jack');
  const floor = boxMM(root, X0, X1, Y0 + 1.2, Y0 + 1.2 + t * 4, Z0, Z1, steelIn, 'case_floor');
  plane(root, hexTex('botHex', 1024, 512, 8), 16, Z1 - Z0 - 4, -5, Y0 + 1.15, ZC, { rx: Math.PI / 2, name: 'bottom_psu_filter' });
  [[X0 + 4, Z0 + 2.5], [X0 + 4, Z1 - 2.5], [X1 - 4, Z0 + 2.5], [X1 - 4, Z1 - 2.5]].forEach(([x, z], i) => {
    box(root, 6, 1.2, 2.6, blk, x, Y0 + 0.6, z, 'foot_' + i); box(root, 5.4, 0.15, 2.2, mat(0x2a2b2f, { roughness: 1 }), x, Y0 + 0.07, z); });
  boxMM(root, X0, X1, Y0 + 1.2, Y1, Z0, Z0 + 0.6, steel, 'side_panel_back'); // lateral solido (lado de cables)
  plane(root, canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#16171b'; g.fillRect(0, 0, w, h); noise(g, w, h, 4000, 0.06); }), X1 - X0, Y1 - Y0 - 1.2, (X0 + X1) / 2, (Y0 + 1.2 + Y1) / 2, Z0 - 0.01, { ry: Math.PI });

  // --- bandeja de la placa con recortes, pasacables y standoffs ---
  const tray = new THREE.Group(); tray.name = 'motherboard_tray'; root.add(tray);
  const trayS = panelShape(-12.8, 28, Y0 + 1.6, Y1 - 0.6, [{ u0: -6.5, u1: 3.5, v0: 1.5, v1: 13.5 }]); // u = X, v = Y aqui; hueco detras del CPU
  const trayM = new THREE.Mesh(new THREE.ExtrudeGeometry(trayS, { depth: t, bevelEnabled: false }), steelIn); trayM.position.z = -1.0; tray.add(trayM);
  [[14.6, 6.5, 3.2], [14.6, -5.5, 3.2], [-3.8, 18.4, 0], [4.5, -17.4, 0]].forEach(([x, y, len], i) => { // pasacables de goma
    const vert = len > 0; plane(tray, grommetTex(), vert ? 1.6 : 6.5, vert ? 8 : 1.6, x, y, -0.88, { rz: vert ? 0 : Math.PI / 2, name: 'grommet_' + i, metal: 0 }); });
  [[-11.3, 14], [11.3, 14], [-11.3, -14], [11.3, -14], [-11.3, -2], [11.3, -2], [0, 1.5]].forEach(([x, y], i) =>
    cyl(tray, 0.3, 0.9, mat(0xc7a24a, { metalness: 0.9, roughness: 0.3 }), x, y, -0.5, 'z', 'standoff_' + i, 6));

  // --- panel trasero con huecos: E/S de la placa, ventilador 120, 7 ranuras, fuente ---
  const rear = new THREE.Group(); rear.name = 'case_rear'; root.add(rear);
  const rs = panelShape(Z0, Z1, Y0 + 1.2, Y1 - 0.6, [
    { u0: 0.4, u1: 3.1, v0: 6.0, v1: 15.6 },            // escudo de E/S
    { u: 9.4, v: 9.5, r: 5.6 },                        // ventilador trasero
    { u0: 0.8, u1: 12.2, v0: -15.6, v1: 0.4 },          // ranuras de expansion
    { u0: 0.4, u1: 15.4, v0: Y0 + 1.9, v1: Y0 + 10.8 }, // fuente
  ]);
  const rm = new THREE.Mesh(new THREE.ExtrudeGeometry(rs, { depth: 0.6, bevelEnabled: false }), steel);
  rm.rotation.y = -Math.PI / 2; rm.position.x = -12.8; rear.add(rm);
  plane(rear, hexTex('rearHex', 512, 512, 8), 11.4, 11.4, -13.42, 9.5, 9.4, { ry: -Math.PI / 2, alpha: true, double: true, name: 'rear_fan_grill' });
  for (let i = 0; i < 7; i++) { const y = -1.0 - i * 2.03; // tapas de ranura (se ocultan donde va la GPU)
    const c = new THREE.Group(); c.name = 'slot_cover_' + i; c.position.set(-13.0, y, 6.5); rear.add(c);
    box(c, 0.08, 1.8, 11.2, steel); plane(c, slotTex(), 10, 1.2, -0.05, 0, 0, { ry: -Math.PI / 2 });
    box(c, 0.8, 0.1, 1.0, steel, 0.4, 0.9, 6.2); cyl(c, 0.26, 0.3, zinc, -0.25, 0.95, 6.3, 'x', '', 6); }
  // escudo de E/S (I/O shield) negro alrededor de los puertos
  boxMM(rear, -13.1, -12.85, 6.0, 15.6, 0.4, 0.55, blk); boxMM(rear, -13.1, -12.85, 6.0, 15.6, 2.95, 3.1, blk);

  // --- ventilador trasero 120 mm (expulsa hacia -X) ---
  const rf = fan120(root, { blades: 7, sweep: 0.8, capTex: capTex('AF'), speed: 5 }, 'case_fan_rear');
  rf.rotation.y = -Math.PI / 2; rf.position.set(-12.75, 9.5, 9.4);

  // --- frente: malla triangular + 3 ventiladores 120 mm de admision ---
  const front = new THREE.Group(); front.name = 'case_front'; root.add(front);
  boxMM(front, X1 - 0.5, X1, Y0 + 1.2, Y1, Z0, Z0 + 0.9, steel); boxMM(front, X1 - 0.5, X1, Y0 + 1.2, Y1, Z1 - 0.9, Z1, steel);
  boxMM(front, X1 - 0.5, X1, Y1 - 1.2, Y1, Z0, Z1, steel); boxMM(front, X1 - 0.5, X1, Y0 + 1.2, Y0 + 2.2, Z0, Z1, steel);
  plane(front, triMeshTex(), Z1 - Z0 - 1.8, Y1 - Y0 - 3.4, X1 + 0.01, (Y0 + 2.2 + Y1 - 1.2) / 2, ZC, { ry: Math.PI / 2, alpha: true, double: true, name: 'front_tri_mesh', metal: 0.5 });
  boxMM(front, X1 - 0.4, X1 - 0.3, Y0 + 2.2, Y1 - 1.2, Z0 + 0.9, Z1 - 0.9, mat(0x000000, { transparent: true, opacity: 0.35 }), 'front_filter');
  [14.5, 2.0, -10.5].forEach((y, i) => { const f = fan120(root, { blades: 7, sweep: 0.8, capTex: capTex('AF'), speed: 5 }, 'case_fan_front_' + i);
    f.rotation.y = Math.PI / 2; f.position.set(X1 - 1.2, y, ZC); });
  box(front, 0.3, Y1 - Y0 - 3, 1.0, steelIn, X1 - 3.9, (Y0 + Y1) / 2, Z0 + 1.2, 'fan_rail_back'); box(front, 0.3, Y1 - Y0 - 3, 1.0, steelIn, X1 - 3.9, (Y0 + Y1) / 2, Z1 - 1.0, 'fan_rail_glass');

  // --- cubierta de la fuente (shroud) ---
  const shroud = new THREE.Group(); shroud.name = 'psu_shroud'; root.add(shroud);
  const SY1 = -15.4, SY0 = Y0 + 1.6;
  boxMM(shroud, -12.8, 26.5, SY1 - 0.15, SY1, Z0 + 0.6, Z1 - 0.3, steelIn, 'shroud_top');
  boxMM(shroud, -12.8, 26.5, SY0, SY1, Z1 - 0.45, Z1 - 0.3, steelIn, 'shroud_side');
  plane(shroud, shroudTex(), 37, 8, 7.0, (SY0 + SY1) / 2, Z1 - 0.29, { name: 'shroud_side_print', metal: 0.3 });
  boxMM(shroud, 26.35, 26.5, SY0, SY1, Z0 + 0.6, Z1 - 0.3, steelIn, 'shroud_front');
  for (let i = 0; i < 6; i++) box(shroud, 1.2, 0.17, 0.12, blk, 6 + i * 1.8, SY1 + 0.01, Z1 - 4, 'shroud_vent_' + i).rotation.y = 0; // ranuras sobre el piso
  box(shroud, 3.4, 0.17, 1.6, blk, 12.0, SY1 + 0.01, 1.6, 'shroud_cable_cutout');

  // --- vidrio templado (lateral +Z) con marco y tornillos ---
  const glass = new THREE.Group(); glass.name = 'glass_panel'; root.add(glass);
  const gm = new THREE.MeshPhysicalMaterial({ color: 0x9fb0c6, metalness: 0, roughness: 0.04, transmission: 0, transparent: true, opacity: 0.16, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  box(glass, X1 - X0 - 0.4, Y1 - Y0 - 1.6, 0.4, gm, (X0 + X1) / 2, (Y0 + 1.2 + Y1) / 2 - 0.2, Z1 - 0.2, 'tempered_glass');
  plane(glass, glassTex(), X1 - X0 - 0.4, Y1 - Y0 - 1.6, (X0 + X1) / 2, (Y0 + 1.2 + Y1) / 2 - 0.2, Z1 + 0.01, { alpha: true, name: 'glass_tint', metal: 0.1, rough: 0.1 });
  [[X0 + 1.2, Y1 - 1.4], [X1 - 1.2, Y1 - 1.4], [X0 + 1.2, Y0 + 2.4], [X1 - 1.2, Y0 + 2.4]].forEach(([x, y], i) =>
    cyl(glass, 0.55, 0.4, zinc, x, y, Z1 + 0.15, 'z', 'thumbscrew_' + i, 24));
  boxMM(root, X0, X1, Y0 + 1.2, Y1, Z1 - 0.6, Z1 - 0.4, steel, 'glass_frame_back').visible = false;

  // --- cables mallados: 24 pines y CPU 8 pines (salen de los pasacables) ---
  const sleeve = new THREE.MeshStandardMaterial({ map: sleeveTex(), roughness: 0.7, metalness: 0.1 });
  const cables = new THREE.Group(); cables.name = 'cables'; root.add(cables);
  [-1.8, -0.9, 0, 0.9, 1.8].forEach((dy, i) => tube(cables, [[14.6, 3.0 + dy * 0.5, -1.3], [14.9, 3.0 + dy * 0.5, 0.2], [13.6, 3.0 + dy, 1.0], [12.0, 3.0 + dy, 0.8]], 0.32, sleeve, 'cable_24p_' + i));
  [-0.45, 0.45].forEach((dx, i) => tube(cables, [[-3.8 + dx, 18.6, -1.3], [-3.8 + dx, 18.6, 0.6], [-3.8 + dx, 16.6, 1.6], [-3.8 + dx, 15.3, 1.1]], 0.3, sleeve, 'cable_cpu8p_' + i));
  box(cables, 4.4, 1.3, 1.1, mat(0x0b0b0d), -3.8, 14.95, 1.4, 'cable_cpu8p_plug');

  root.userData = {
    model_key: 'case_midtower', type: 'Media torre ATX', inspired_by: 'Corsair 4000D Airflow (alto ampliado)',
    dims: `${Math.round((X1 - X0) * 10)} × ${Math.round((Z1 - Z0) * 10)} × ${Math.round((Y1 - Y0) * 10)} mm (prof × ancho × alto)`,
    max_gpu_mm: Math.round((X1 - 4.0 - (-12.8)) * 10), max_cooler_mm: Math.round((Z1 - 0.6 - 0.8) * 10), radiators: 'techo 240/280 · frente 360',
    fans: '3 × 120 frente + 1 × 120 trasero', anchors: { psu: [-4.75, -19.8, ZC] },
    setGlass: v => { glass.visible = v; }, setShroud: v => { shroud.visible = v; }, setPanels: v => { top.visible = v; front.visible = v; },
    led: ring,
  };
  const rotors = []; root.traverse(o => { if (o.name === 'fan_rotor') rotors.push(o); }); root.userData.rotors = rotors;
  return root;
}
