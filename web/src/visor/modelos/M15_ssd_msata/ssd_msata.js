import * as THREE from 'three';
import { canvasTex } from '../M3_gpu_generic/gpu_shared_helpers.js';

// M.15 · SSD mSATA (model_key: ssd_msata)
// Modulo mSATA (mini-PCIe, 50.8 x 29.85 mm) inspirado en un Intel 525 mSATA (PCB verde, etiqueta blanca sobre la NAND,
// controlador y componentes cerca de los contactos) y en un Samsung PM851. Fotos libres de Wikimedia Commons.
// Las placas del catalogo no tienen ranura mSATA, asi que el modelo trae SU PROPIO SOPORTE: un adaptador mSATA -> SATA de 2.5"
// (inspirado en un adaptador dual M.2/mSATA, PCB negro con serigrafia blanca). El adaptador reutiliza los puertos de
// datos (7 pines) y alimentacion (15 pines) del SSD SATA, asi que los cables existentes funcionan igual.
// Textos y logos son dibujos propios; capacidad, serie y numeros de parte son de ejemplo.
// Unidades: centimetros. Marco local: X = largo (conectores SATA en -X), Y = alto, Z = ancho.

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cyl(p, r, h, m, x, y, z, n = '', seg = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function plane(p, tex, w, h, x, y, z, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: !!o.alpha, roughness: o.rough ?? 0.55, metalness: o.metal ?? 0.2 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.rx) mesh.rotation.x = o.rx; if (o.ry) mesh.rotation.y = o.ry; if (o.rz) mesh.rotation.z = o.rz; if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}
function rrect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
function barcode(g, x, y, w, h, seed) {
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = '#000';
  for (let k = x + 6; k < x + w - 6;) { const bw = 2 + Math.floor(r() * 5); if (r() > 0.4) g.fillRect(k, y + 4, bw, h - 8); k += bw + 2 + Math.floor(r() * 3); }
}
function dm(g, x, y, s, seed) {
  let a = seed; const r = () => ((a = (a * 48271) % 2147483647) / 2147483647); const n = 16, c = s / n;
  g.fillStyle = '#fff'; g.fillRect(x, y, s, s); g.fillStyle = '#000';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i === 0 || j === n - 1 || (i === n - 1 && j % 2) || (j === 0 && i % 2) || r() > 0.55) g.fillRect(x + i * c, y + j * c, c, c);
}

// ---------- texturas ----------
const _t = {};
function modTopTex() { // PCB verde del modulo: pistas, vias, serigrafia (2 = tira de contactos se pinta aparte)
  return _t.mt || (_t.mt = canvasTex(1016, 597, (g, w, h) => {
    g.fillStyle = '#1d6a3c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2a8450'; g.lineWidth = 2;
    let s = 91; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) { const y = 20 + r() * (h - 40), x = r() * w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 40 + r() * 120, y); g.lineTo(x + 70 + r() * 120, y + (r() - 0.5) * 60); g.stroke(); }
    g.fillStyle = '#b5d6bf'; for (let i = 0; i < 60; i++) { g.beginPath(); g.arc(30 + r() * (w - 60), 20 + r() * (h - 40), 3, 0, 7); g.fill(); }
    g.fillStyle = '#e9efe9'; g.font = 'bold 22px Arial'; g.fillText('mSATA  REV A', 330, 570); g.font = '18px Arial';
    g.fillText('CN1', 80, 40); g.fillText('U1', 190, 120); g.fillText('U2', 330, 120);
    // aros de cobre de los agujeros de montaje (esquinas lejanas)
    g.fillStyle = '#c9803a'; [[w - 78, 100], [w - 78, h - 100]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 50, 0, 7); g.fill(); });
    g.fillStyle = '#071008'; [[w - 78, 100], [w - 78, h - 100]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 26, 0, 7); g.fill(); });
    // marca de pin 1
    g.fillStyle = '#e9efe9'; g.beginPath(); g.moveTo(12, 24); g.lineTo(34, 24); g.lineTo(12, 46); g.closePath(); g.fill();
  }));
}
function modBackTex() {
  return _t.mb || (_t.mb = canvasTex(1016, 597, (g, w, h) => {
    g.fillStyle = '#1d6a3c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2a8450'; g.lineWidth = 2;
    let s = 17; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) { const y = 20 + r() * (h - 40), x = r() * w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 50 + r() * 120, y); g.stroke(); }
    // huella BGA sin poblar (puntos plateados sobre rectangulo claro), como en la foto
    g.fillStyle = '#cdd3cf'; g.fillRect(430, 330, 380, 220);
    g.fillStyle = '#7d858a'; for (let i = 0; i < 22; i++) for (let j = 0; j < 12; j++) { g.beginPath(); g.arc(450 + i * 17, 345 + j * 17, 5, 0, 7); g.fill(); }
    g.fillStyle = '#e9efe9'; g.font = '20px Arial'; g.fillText('PCB 50.8 x 29.85  mSATA', 340, 40); g.fillText('U5', 470, 315);
    g.fillStyle = '#c9803a'; [[w - 78, 100], [w - 78, h - 100]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 50, 0, 7); g.fill(); });
    g.fillStyle = '#071008'; [[w - 78, 100], [w - 78, h - 100]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 26, 0, 7); g.fill(); });
  }));
}
function fingersTex() { // 2 grupos de contactos dorados (hueco central = muesca de llave)
  return _t.f || (_t.f = canvasTex(110, 540, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const g1 = (i) => g.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i < 33; i++) {
      if (i >= 14 && i <= 17) continue;
      const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#f0d27a'); gr.addColorStop(1, '#b98d2b');
      g.fillStyle = gr; g.fillRect(2, 4 + i * 16, w - 4, 10);
    }
  }));
}
function labelTex() { // etiqueta blanca sobre la NAND (estilo Intel: datos + codigos)
  return _t.l || (_t.l = canvasTex(1100, 850, (g, w, h) => {
    g.fillStyle = '#f3f4f5'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e4e6e8'; g.fillRect(0, 0, w, 14);
    barcode(g, 40, 50, 760, 100, 21);
    g.fillStyle = '#111'; g.font = 'bold 62px Arial'; g.fillText('mSATA SSD', 40, 245);
    g.font = '40px Arial'; g.fillText('SATA III 6Gb/s  \u00b7  mini-PCIe', 40, 305);
    g.font = 'bold 76px Arial'; g.fillText('128GB', 40, 405);
    g.font = '34px Arial';
    g.fillText('MODEL: MSATA-128-EJ (EJEMPLO)', 40, 480); g.fillText('S/N: EJ-000000-MSA', 40, 530); g.fillText('RATED DC 3.3V  1A', 40, 580);
    g.fillText('MADE IN: EJEMPLO', 40, 630);
    barcode(g, 40, 665, 520, 80, 55);
    dm(g, 800, 620, 230, 99); dm(g, 840, 190, 190, 12);
    g.font = '30px Arial'; g.fillText('CE  RoHS  \u267B', 600, 790);
    g.strokeStyle = '#bbb'; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
  }));
}
function nandTex() { // marcado laser de un chip (visible solo en el modelo 3D grande)
  return _t.n || (_t.n = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#0c0c0e'; g.fillRect(0, 0, w, h); g.fillStyle = '#7a7d84'; g.font = '22px Arial';
    g.fillText('NAND', 20, 60); g.fillText('EJ-FLASH', 20, 95); g.beginPath(); g.arc(30, 210, 8, 0, 7); g.fill();
  }));
}
function adapterTex() { // serigrafia blanca del adaptador (fondo transparente)
  return _t.a || (_t.a = canvasTex(2000, 1397, (g, w, h) => {
    g.clearRect(0, 0, w, h);
        g.strokeStyle = '#e8e8e8'; g.lineWidth = 5; g.fillStyle = '#e8e8e8';
    // recuadro de ubicacion del mSATA (marcado con medidas)
    g.strokeRect(560, 560, 1080, 700);
    g.font = 'bold 60px Arial'; g.fillText('mSATA SSD', 1000, 820);
    g.font = '44px Arial'; g.fillText('mSATA', 700, 1330);
    g.font = '40px Arial'; g.fillText('SATAIII TO mSATA ADAPTER', 1080, 120);
    g.font = '34px Arial'; g.fillText('CB-D11', 90, 1230); g.fillText('CN2', 160, 460); g.fillText('J1', 300, 560);
    g.fillText('POWER LED', 110, 190); g.fillText('C7', 470, 590); g.fillText('L1', 650, 210);
    // flecha y marca de pin 1
    g.beginPath(); g.moveTo(520, 1060); g.lineTo(520, 1130); g.lineTo(560, 1095); g.closePath(); g.fill();
    // zona de 4 puntos de montaje
    [[560, 1080], [560, 1240]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 14, 0, 7); g.stroke(); });
  }));
}

// ---------- modulo mSATA 50.8 x 29.85 x 3.8 mm (marco: contactos en -X, cara de chips en +Y) ----------
function buildModule() {
  const m = new THREE.Group(); m.name = 'msata_module';
  const L = 5.08, W = 2.985, T = 0.08;
  const pcb = mat(0x1d6a3c, { roughness: 0.55, metalness: 0.05 });
  const black = mat(0x0c0c0e, { roughness: 0.4, metalness: 0.2 });
  const silver = mat(0xc4c8cc, { roughness: 0.3, metalness: 0.9 });
  box(m, L, T, W, pcb, 0, 0, 0, 'msata_pcb');
  plane(m, modTopTex(), L - 0.01, W - 0.01, 0, T / 2 + 0.002, 0, { rx: -Math.PI / 2, name: 'msata_pcb_top' });
  plane(m, modBackTex(), L - 0.01, W - 0.01, 0, -T / 2 - 0.002, 0, { rx: Math.PI / 2, name: 'msata_pcb_back' });
  // contactos dorados en ambas caras (extremo -X)
  plane(m, fingersTex(), 0.55, 2.7, -L / 2 + 0.28, T / 2 + 0.004, 0, { rx: -Math.PI / 2, alpha: true, metal: 0.9, rough: 0.25, name: 'msata_fingers_top' });
  plane(m, fingersTex(), 0.55, 2.7, -L / 2 + 0.28, -T / 2 - 0.004, 0, { rx: Math.PI / 2, alpha: true, metal: 0.9, rough: 0.25, name: 'msata_fingers_bottom' });
  // agujeros de montaje de las esquinas lejanas (aros de cobre vienen de la textura)
  // --- cara superior ---
  const top = T / 2;
  // 2 paquetes NAND bajo la etiqueta
  const nm = new THREE.MeshStandardMaterial({ map: nandTex(), roughness: 0.4, metalness: 0.2 });
  [0.0, 1.2].forEach((x, i) => { const n = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 1.6), nm); n.position.set(x, top + 0.05, 0); n.name = 'msata_nand_' + (i + 1); m.add(n); });
  plane(m, labelTex(), 2.3, 1.72, 0.6, top + 0.103, 0, { rx: -Math.PI / 2, rough: 0.6, metal: 0.05, name: 'msata_label' });
  // controlador, DRAM-less, cerca de los contactos
  box(m, 0.85, 0.09, 0.85, black, -1.45, top + 0.045, 0.62, 'msata_controller');
  // 3 chips pequenos (PMIC / reguladores)
  [[-1.62, -0.35], [-1.62, -0.75], [-1.05, -0.55]].forEach(([x, z], i) => box(m, 0.34, 0.07, 0.24, black, x, top + 0.035, z, 'msata_ic_' + i));
  // oscilador (cristal) plateado
  box(m, 0.3, 0.07, 0.22, silver, -0.95, top + 0.035, -1.15, 'msata_crystal');
  // condensadores 0402 / 0603
  const cap = mat(0xb08a52, { roughness: 0.5 });
  [[-0.9, 0.2], [-0.9, 0.5], [-0.9, 0.8], [-1.95, 1.2], [-2.05, 0.3], [-0.45, 1.25], [-0.45, -1.2], [-1.3, -1.25]].forEach(([x, z], i) => box(m, 0.1, 0.05, 0.06, cap, x, top + 0.025, z, 'msata_cap_' + i));
  // --- cara inferior ---
  const bot = -T / 2;
  box(m, 0.9, 0.08, 0.9, black, -1.4, bot - 0.04, -0.55, 'msata_back_chip');
  [[-0.5, 0.0], [-0.5, 0.4], [-1.8, 0.7], [-0.4, -0.9]].forEach(([x, z], i) => box(m, 0.1, 0.05, 0.06, cap, x, bot - 0.025, z, 'msata_back_cap_' + i));
  m.userData.top = top;
  return m;
}

export function buildMSATA() {
  const root = new THREE.Group(); root.name = 'ssd_msata';
  const L = 10.0, W = 6.985, T = 0.16;
  const blackPCB = mat(0x0f1114, { roughness: 0.5, metalness: 0.1 });
  const plastic = mat(0x4a4f56, { roughness: 0.7, metalness: 0.05 });
  const blk = mat(0x0b0b0d, { roughness: 0.75 });
  const brass = mat(0xc0903a, { roughness: 0.35, metalness: 0.85 });
  const steel = mat(0xb7bcc2, { roughness: 0.3, metalness: 0.9 });
  // ---- adaptador 2.5" : PCB negro con 4 agujeros y esquinas redondeadas ----
  const shape = rrect(L, W, 0.35);
  [[-4.5, -3.0], [-4.5, 3.0], [4.5, -3.0], [4.5, 3.0]].forEach(([x, y]) => { const h = new THREE.Path(); h.absarc(x, y, 0.2, 0, Math.PI * 2, true); shape.holes.push(h); });
  const g = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); g.computeBoundingBox(); g.translate(0, -(g.boundingBox.min.y + g.boundingBox.max.y) / 2, 0);
  const pcb = new THREE.Mesh(g, blackPCB); pcb.name = 'msata_adapter_pcb'; root.add(pcb);
  // serigrafia
  plane(root, adapterTex(), L - 0.1, W - 0.1, 0, T / 2 + 0.003, 0, { rx: -Math.PI / 2, alpha: true, rough: 0.5, metal: 0.1, name: 'msata_adapter_silk' });
  // patas de goma bajo el adaptador y separadores de latón en las esquinas
  [[-4.5, -3.0], [-4.5, 3.0], [4.5, -3.0], [4.5, 3.0]].forEach(([x, z]) => cyl(root, 0.3, 0.22, mat(0x16171a, { roughness: 0.95 }), x, -T / 2 - 0.11, z, 'msata_foot', 20));
  // ---- conectores SATA en -X (mismas posiciones que el SSD SATA y el generico) ----
  const dataZ = 1.85, pwrZ = -0.95;
  const sh = new THREE.Group(); sh.name = 'msata_sata_connectors'; root.add(sh);
  const body = (w, z, name) => {
    box(sh, 0.8, 0.5, w, plastic, -L / 2 + 0.45, T / 2 + 0.25, z, name);
    box(sh, 0.12, 0.3, w - 0.3, blk, -L / 2 + 0.07, T / 2 + 0.26, z, name + '_mouth');
  };
  body(1.4, dataZ, 'msata_data_port'); body(2.4, pwrZ, 'msata_power_port');
  // pines metalicos visibles en la boca del conector
  const pinsTex = (n) => canvasTex(256, 32, (c, w, h) => { c.fillStyle = '#0b0b0d'; c.fillRect(0, 0, w, h); const pw = w / n; c.fillStyle = '#d6b457'; for (let i = 0; i < n; i++) c.fillRect(i * pw + pw * 0.2, 4, pw * 0.6, h - 8); });
  plane(sh, pinsTex(7), 1.1, 0.2, -L / 2 + 0.005, T / 2 + 0.26, dataZ, { ry: -Math.PI / 2, metal: 0.6 });
  plane(sh, pinsTex(15), 2.1, 0.2, -L / 2 + 0.005, T / 2 + 0.26, pwrZ, { ry: -Math.PI / 2, metal: 0.6 });
  // ---- componentes del adaptador (inductor, LED, CI, condensadores), como en la foto ----
  box(root, 0.55, 0.28, 0.55, blk, -2.9, T / 2 + 0.14, -2.9, 'msata_inductor');
  box(root, 0.28, 0.1, 0.18, steel, -3.6, T / 2 + 0.05, -2.9, 'msata_cap_a');
  box(root, 0.28, 0.1, 0.18, steel, -2.0, T / 2 + 0.05, -2.9, 'msata_cap_b');
  box(root, 0.4, 0.1, 0.22, blk, -1.4, T / 2 + 0.05, -2.9, 'msata_adapter_ic');
  box(root, 0.18, 0.1, 0.1, mat(0xff4b3a, { emissive: 0x551100, emissiveIntensity: 0.5 }), -4.0, T / 2 + 0.05, -2.4, 'msata_adapter_led');
  // interruptor/jumper de 2x5 pines con tapa dorada (J1 de la foto)
  box(root, 0.9, 0.18, 0.5, mat(0x3a2e1c, { roughness: 0.6 }), -3.3, T / 2 + 0.09, 0.9, 'msata_jumper_block');
  box(root, 0.6, 0.04, 0.12, mat(0xe2b83a, { roughness: 0.3, metalness: 0.8 }), -3.3, T / 2 + 0.2, 0.9, 'msata_jumper_gold');
  // ---- zocalo mSATA (mini-PCIe) a la izquierda del recuadro ----
  const sockX = -1.53;           // borde de contactos del modulo
  const sockZ = 1.5;
  box(root, 0.55, 0.3, 3.1, mat(0x2b2e33, { roughness: 0.6 }), sockX + 0.05, T / 2 + 0.15, sockZ, 'msata_socket');
  box(root, 0.5, 0.05, 2.9, steel, sockX + 0.12, T / 2 + 0.32, sockZ, 'msata_socket_shield');
  // pines del zocalo asomando por el frente (lado +X)
  for (let i = 0; i < 14; i++) box(root, 0.08, 0.03, 0.04, steel, sockX + 0.4, T / 2 + 0.2, sockZ - 1.25 + i * 0.19, 'msata_socket_pin');
  // ---- modulo encajado: contactos dentro del zocalo, extremo lejano apoyado en 2 separadores ----
  const mod = buildModule();
  const modY = T / 2 + 0.22, modX = sockX + 2.54, modZ = sockZ;
  mod.position.set(modX, modY, modZ); mod.rotation.z = 0; root.add(mod);
  // separadores de latón y tornillos en las esquinas lejanas del modulo
  const hx = modX + 2.54 - 0.385, hz = [modZ - 1.0, modZ + 1.0];
  hz.forEach((z, i) => {
    cyl(root, 0.2, modY - 0.04 - T / 2, brass, hx, T / 2 + (modY - 0.04 - T / 2) / 2, z, 'msata_standoff_' + i, 20);
  });
  const screwZ = hz[0];
  cyl(root, 0.16, 0.04, steel, hx, modY + 0.06, screwZ, 'msata_screw_head', 20);
  const slot = box(root, 0.22, 0.02, 0.04, mat(0x222, { roughness: 0.8 }), hx, modY + 0.085, screwZ, 'msata_screw_slot'); slot.rotation.y = 0.5;
  // ---- userData para el validador ----
  const portY = T / 2 + 0.26;
  root.userData = {
    model_key: 'ssd_msata', type: 'SSD mSATA con adaptador de 2.5"', label: 'SSD mSATA (con adaptador)',
    form_factor: 'mSATA (mini-PCIe) 50.8 \u00d7 29.85 mm', interface: 'SATA III 6Gb/s', capacity: 'seg\u00fan cat\u00e1logo',
    length_mm: 50.8, width_mm: 29.85, thickness_mm: 3.8,
    module: { length_mm: 50.8, width_mm: 29.85, thickness_mm: 3.8 },
    adapter: { form_factor: '2.5" SATA', length_mm: 100, width_mm: 69.85, thickness_mm: 5.5, note: 'soporte propio del modelo: ninguna placa del visor tiene ranura mSATA' },
    mount: 'adaptador sobre la cubierta de la fuente, igual que el SSD SATA 2.5"',
    note: 'Una placa sin ranura mSATA no lo acepta directo; el validador debe exigir ranura mSATA o este adaptador.',
    inspired_by: 'Intel 525 mSATA y Samsung PM851 (Wikimedia Commons) sobre un adaptador mSATA a SATA de 2.5"',
    fallback: false,
    ports: { data: [-L / 2 - 0.14, portY, dataZ], power: [-L / 2 - 0.14, portY, pwrZ] }
  };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
