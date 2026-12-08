import * as THREE from 'three';

// ===================== RAM DDR4 16 GB 3200 (sin RGB y con RGB) =====================
// Unidades: centimetros. Marco local del modulo:
//   X = largo (133.35 mm), Y = alto (contactos en y=0), Z = grosor (cara frontal +Z).
//   NORGB: inspirado en HyperX Fury DDR4 (34 mm, disipador negro con "dientes" y texto HyperX / FURY).
//   RGB:   inspirado en Corsair Vengeance RGB Pro DDR4 (51 mm, aletas horizontales y barra de luz de 10 zonas).
// Rasgos aproximados a partir de fotos; los logos son dibujos propios, no los oficiales.

export const L = 13.335, PCB_H = 3.125, PCB_T = 0.12, NOTCH_X = 0.42; // DDR4: muesca algo a la derecha del centro
export const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.25, ...o });
export function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function plane(p, tex, w, h, x, y, z, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: o.transparent ?? true, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0.2 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.ry) mesh.rotation.y = o.ry; if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}
export function extrudeXY(p, shape, depth, m, z, name, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10 });
  const mesh = new THREE.Mesh(g, m); mesh.position.z = z; if (name) mesh.name = name; p.add(mesh); return mesh;
}
export function polyShape(pts) { const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(([x, y]) => s.lineTo(x, y)); s.closePath(); return s; }

// ---------- texturas ----------
const _tex = {};
let _seed = 7; const rnd = () => ((_seed = (_seed * 16807) % 2147483647) / 2147483647);
export function brushed(base, streak, key, w = 1024, h = 256) {
  return _tex[key] || (_tex[key] = canvasTex(w, h, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) { g.globalAlpha = 0.04 + rnd() * 0.07; g.fillStyle = rnd() < 0.5 ? streak : '#000';
      g.fillRect(rnd() * w, rnd() * h, 40 + rnd() * 300, 1); }
    g.globalAlpha = 1;
  }));
}
function fingersTex() { // DDR4: 144 contactos por cara, hueco en la muesca
  return _tex.fing || (_tex.fing = canvasTex(2048, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h); const n = 144, notch = (NOTCH_X + (L - 0.4) / 2) / (L - 0.4);
    for (let i = 0; i < n; i++) {
      const x = 8 + i * ((w - 16) / n); if (Math.abs(x / w - notch) < 0.011) continue;
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#b88a2c'); gr.addColorStop(0.5, '#f3d27a'); gr.addColorStop(1, '#c79a3a');
      g.fillStyle = gr; g.fillRect(x, 6, (w - 16) / n * 0.62, h - 6);
    }
  }));
}
function chipTex() {
  return _tex.chip || (_tex.chip = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#141416'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#9a9aa0'; g.font = 'bold 34px Arial'; g.textAlign = 'center';
    g.fillText('DDR4', w / 2, 95); g.font = '26px Arial'; g.fillText('D9WFJ', w / 2, 140); g.fillText('1Gx8  3200', w / 2, 180);
    g.beginPath(); g.arc(30, 30, 9, 0, 7); g.fillStyle = '#2a2a2e'; g.fill();
  }));
}
function stickerTex(rgb) { // datos de ejemplo, no un numero de parte real
  const k = rgb ? 'stkC' : 'stkH';
  return _tex[k] || (_tex[k] = canvasTex(1024, 300, (g, w, h) => {
    g.fillStyle = rgb ? '#f1f1ee' : '#e9ebee'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111'; g.font = 'bold 54px Arial';
    g.fillText(rgb ? 'VENGEANCE RGB PRO' : 'HyperX FURY', 30, 68);
    g.font = '38px Arial'; g.fillText('16GB DDR4 3200MHz  CL16-18-18-36  1.35V', 30, 122);
    g.font = '30px Arial'; g.fillText(rgb ? 'P/N CMW-EJEMPLO-3200C16  ver 4.32' : 'P/N HX-EJEMPLO-3200C16  XMP', 30, 168);
    let x = 30; for (let i = 0; i < 88; i++) { const bw = 2 + (i * 7919 % 5); if (i % 3) g.fillRect(x, 195, bw, 75); x += bw + 2; }
    g.font = '28px Arial'; g.fillText('S/N 2321A0457', 560, 230); g.fillText('MADE IN TAIWAN', 560, 268);
    g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(880, 190, 110, 80); g.font = 'bold 24px Arial'; g.fillText('PASS', 905, 240);
  }));
}
// HyperX Fury: negro mate con facetas, dientes a la izquierda, "HyperX" a la izquierda, "FURY" a la derecha, DDR4 arriba a la derecha
function texHyperX(back) {
  const k = back ? 'hxB' : 'hxF';
  return _tex[k] || (_tex[k] = canvasTex(2048, 512, (g, w, h) => {
    g.drawImage(brushed('#121316', '#3a3d44', 'bhx', 2048, 512).image, 0, 0, w, h);
    // facetas diagonales en relieve (tono)
    g.fillStyle = 'rgba(255,255,255,0.035)'; g.beginPath(); g.moveTo(820, h); g.lineTo(1080, 120); g.lineTo(1500, 120); g.lineTo(1260, h); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(1260, h); g.lineTo(1500, 120); g.lineTo(1580, 120); g.lineTo(1340, h); g.fill();
    g.strokeStyle = 'rgba(150,155,165,0.35)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(1000, 300); g.lineTo(1120, 160); g.lineTo(1480, 160); g.stroke();
    g.beginPath(); g.moveTo(80, 470); g.lineTo(760, 470); g.lineTo(840, 380); g.stroke();
    // ranuras de los "dientes" (zona baja de la izquierda)
    for (let i = 0; i < 4; i++) { g.fillStyle = '#060607'; g.beginPath(); const x = 250 + i * 95;
      g.moveTo(x, 40); g.lineTo(x + 48, 40); g.lineTo(x + 18, 150); g.lineTo(x - 30, 150); g.fill();
      g.strokeStyle = 'rgba(170,175,185,0.5)'; g.lineWidth = 3; g.stroke(); }
    if (back) return;
    // logo "HyperX" estilizado (dibujo propio, contorno plateado)
    g.save(); g.translate(150, 360); g.transform(1, 0, -0.28, 1, 0, 0);
    g.font = 'bold 200px Arial'; g.lineWidth = 7; g.strokeStyle = '#d6d9df'; g.strokeText('HYPER', 0, 0);
    g.fillStyle = '#d6d9df'; g.beginPath(); // la "X" con trazo largo
    g.moveTo(700, -150); g.lineTo(760, -150); g.lineTo(980, 40); g.lineTo(920, 40); g.fill();
    g.beginPath(); g.moveTo(930, -150); g.lineTo(980, -150); g.lineTo(760, 40); g.lineTo(700, 40); g.fill();
    g.restore();
    g.fillStyle = '#eceef2'; g.font = 'italic bold 150px Arial'; g.textAlign = 'center'; g.fillText('FURY', 1650, 340);
    g.font = 'bold 82px Arial'; g.fillText('DDR4', 1800, 150);
    g.fillStyle = '#7d828c'; g.font = '40px Arial'; g.fillText('16GB  3200MHz', 1650, 410);
  }));
}
// Corsair Vengeance RGB Pro: negro anodizado, aletas horizontales arriba, velas a la izquierda, VENGEANCE abajo
function texCorsair(back) {
  const k = back ? 'crB' : 'crF';
  return _tex[k] || (_tex[k] = canvasTex(2048, 640, (g, w, h) => {
    g.drawImage(brushed('#17181b', '#4a4e57', 'bcr', 2048, 640).image, 0, 0, w, h);
    // banda inferior lisa con bisel angular
    g.fillStyle = '#0e0f11'; g.beginPath(); g.moveTo(0, 360); g.lineTo(560, 360); g.lineTo(640, 300); g.lineTo(w - 640, 300); g.lineTo(w - 560, 360); g.lineTo(w, 360); g.lineTo(w, h); g.lineTo(0, h); g.fill();
    g.strokeStyle = '#5c616b'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 360); g.lineTo(560, 360); g.lineTo(640, 300); g.lineTo(w - 640, 300); g.lineTo(w - 560, 360); g.lineTo(w, 360); g.stroke();
    if (back) return;
    // velas (dibujo propio: tres trazos curvos)
    g.save(); g.translate(170, 470); g.fillStyle = '#e8e9ec';
    for (let i = 0; i < 3; i++) { g.beginPath(); const o = i * 34;
      g.moveTo(o, 70); g.quadraticCurveTo(o + 40 + i * 6, 0, o + 18, -80 + i * 22); g.quadraticCurveTo(o + 70 + i * 10, 0, o + 26, 70); g.closePath(); g.fill(); }
    g.restore();
    g.fillStyle = '#eef0f3'; g.font = 'bold 120px Arial'; g.textAlign = 'center'; g.fillText('V E N G E A N C E', w / 2 + 60, 520);
    g.fillStyle = '#c9ccd3'; g.font = 'bold 54px Arial'; g.fillText('RGB PRO', w - 280, 600);
    g.fillStyle = '#8b9099'; g.font = '40px Arial'; g.fillText('DDR4 \u00b7 3200', 300, 610);
  }));
}
function ledZonesTex() { // 10 zonas que se desplazan en arcoiris
  const t = canvasTex(512, 8, (g, w, h) => { for (let x = 0; x < w; x++) { g.fillStyle = `hsl(${x / w * 360},100%,55%)`; g.fillRect(x, 0, 1, h); } });
  t.wrapS = THREE.RepeatWrapping; return t;
}

// ---------- PCB (negro, como en ambos modelos de referencia) ----------
function pcbShape() {
  const hx = L / 2, nw = 0.1, nd = 0.42;
  const s = new THREE.Shape();
  // DDR4: borde de contactos ligeramente curvo (extremos 0.5 mm mas altos)
  s.moveTo(-hx + 0.3, 0.05); s.lineTo(-hx + 2.5, 0); s.lineTo(NOTCH_X - nw, 0); s.lineTo(NOTCH_X - nw, nd); s.absarc(NOTCH_X, nd, nw, Math.PI, 0, true); s.lineTo(NOTCH_X + nw, 0);
  s.lineTo(hx - 2.5, 0); s.lineTo(hx - 0.3, 0.05); s.lineTo(hx, 0.3);
  s.lineTo(hx, 1.0); s.absarc(hx, 1.2, 0.2, -Math.PI / 2, Math.PI / 2, true);
  s.lineTo(hx, PCB_H); s.lineTo(-hx, PCB_H);
  s.lineTo(-hx, 1.4); s.absarc(-hx, 1.2, 0.2, Math.PI / 2, -Math.PI / 2, true);
  s.lineTo(-hx, 0.3); s.closePath(); return s;
}
export function buildPCB(root, rgb) {
  const g = new THREE.Group(); g.name = 'ram_pcb'; root.add(g);
  extrudeXY(g, pcbShape(), PCB_T, mat(0x111214, { roughness: 0.7 }), -PCB_T / 2, 'pcb');
  [1, -1].forEach(side => {
    const f = plane(g, fingersTex(), L - 0.4, 0.42, 0, 0.23, side * (PCB_T / 2 + 0.002), { metal: 0.9, rough: 0.25, name: 'gold_fingers' });
    if (side < 0) f.rotation.y = Math.PI;
    const sz = side * (PCB_T / 2 + 0.05);
    if (side > 0) { // 16 GB de un rango: 8 chips en la cara frontal
      for (let i = 0; i < 8; i++) {
        const x = (i < 4 ? -5.6 + i * 1.3 : 1.3 + (i - 4) * 1.3);
        box(g, 1.0, 1.1, 0.1, mat(0x151517, { roughness: 0.5 }), x, 1.95, sz, 'dram_chip');
        plane(g, chipTex(), 0.95, 1.05, x, 1.95, PCB_T / 2 + 0.102, { transparent: false, rough: 0.5 });
      }
      box(g, 0.32, 0.22, 0.06, mat(0x1d1d20), -0.05, 2.65, sz, 'spd_eeprom'); // DDR4 no lleva PMIC: solo el EEPROM SPD
    } else { // cara trasera: huellas vacias de chips (sin poblar)
      for (let i = 0; i < 8; i++) { const x = (i < 4 ? -5.6 + i * 1.3 : 1.3 + (i - 4) * 1.3);
        box(g, 0.98, 1.08, 0.01, mat(0x7c6a44, { metalness: 0.6, roughness: 0.4 }), x, 1.95, side * (PCB_T / 2 + 0.006), 'empty_footprint'); }
    }
    for (let i = 0; i < 44; i++) {
      const x = -6.3 + i * 0.29; if (Math.abs(x - NOTCH_X) < 0.3) continue;
      box(g, 0.09, 0.05, 0.04, mat(i % 3 ? 0x24262b : 0xb6a27a, { metalness: 0.3 }), x, 0.58 + (i % 2) * 0.09, side * (PCB_T / 2 + 0.02));
    }
  });
  if (rgb) for (let i = 0; i < 10; i++) box(g, 0.25, 0.08, 0.1, mat(0xf5f5f0, { emissive: 0xffffff, emissiveIntensity: 0.4 }), -5.4 + i * 1.2, PCB_H - 0.04, 0, 'led_smd');
  return g;
}

// ---------- disipadores ----------
function shapeHyperX(yb, yt) { // perfil superior: izquierda baja con dientes, centro alto, derecha media
  const hx = L / 2, lo = yt - 0.42, mid = yt - 0.16;
  return polyShape([[-hx, yb], [hx, yb], [hx, mid - 0.25], [hx - 0.25, mid], [2.1, mid], [1.85, yt], [-2.3, yt], [-2.75, lo + 0.05],
    [-3.0, lo + 0.05], [-3.15, lo], [-hx + 0.35, lo], [-hx, lo - 0.3]]);
}
function shapeCorsair(yb, yt) {
  const hx = L / 2;
  return polyShape([[-hx + 0.15, yb], [hx - 0.15, yb], [hx, yb + 0.3], [hx, yt - 0.15], [hx - 0.15, yt], [-hx + 0.15, yt], [-hx, yt - 0.15], [-hx, yb + 0.3]]);
}
export function uvNormalize(mesh, yb, yt) {
  const g = mesh.geometry, p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + L / 2) / L, (p.getY(i) - yb) / (yt - yb));
  uv.needsUpdate = true;
}
function buildSpreader(root, side, rgb, yb, yt) {
  const g = new THREE.Group(); g.name = side > 0 ? 'spreader_front' : 'spreader_back'; g.userData.side = side; root.add(g);
  const thick = rgb ? 0.18 : 0.15, z0 = PCB_T / 2 + 0.1 + 0.03;
  const shape = rgb ? shapeCorsair(yb, yt) : shapeHyperX(yb, yt);
  const tex = rgb ? texCorsair(side < 0) : texHyperX(side < 0);
  const faceM = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.55, roughness: rgb ? 0.38 : 0.5 });
  const edgeM = mat(0x1a1b1f, { metalness: 0.7, roughness: 0.35 });
  const m = extrudeXY(g, shape, thick, [faceM, edgeM], side > 0 ? z0 : -z0, 'heatspreader', 0.015);
  uvNormalize(m, yb, yt);
  if (side < 0) m.rotation.y = Math.PI;
  const zf = side * (z0 + thick + 0.016); // superficie exterior
  if (rgb) { // aletas horizontales en la mitad superior (rasgo Vengeance)
    const finM = mat(0x23252a, { metalness: 0.7, roughness: 0.3 });
    for (let i = 0; i < 6; i++) box(g, L - 1.6, 0.07, 0.07, finM, 0, yt - 0.25 - i * 0.2, zf + side * 0.03, 'fin');
  } else { // bisel en relieve a lo largo del borde inferior (rasgo Fury)
    box(g, 7.0, 0.05, 0.04, mat(0x2a2c31, { metalness: 0.7 }), -2.8, yb + 0.15, zf + side * 0.02, 'ridge');
  }
  if (side < 0) {
    const st = plane(g, stickerTex(rgb), 5.4, 1.6, 1.6, rgb ? yb + 1.25 : (yb + yt) / 2 - 0.05, zf - 0.004, { transparent: false, rough: 0.8, metal: 0, name: 'spec_sticker' });
    st.rotation.y = Math.PI;
  }
  box(g, L - 1.2, 1.3, 0.03, mat(0x7b8089, { roughness: 0.9, metalness: 0 }), 0, 1.95, side * (z0 - 0.015), 'thermal_pad');
  // clips de union entre mitades (extremos)
  [-1, 1].forEach(e => box(g, 0.18, 0.5, 0.05, mat(0x3a3c42, { metalness: 0.8, roughness: 0.3 }), e * (L / 2 - 0.25), yb + 0.6, zf + side * 0.02, 'clip'));
  return g;
}

export function buildRAM(kind = 'NORGB', seed = 0) {
  const rgb = kind === 'RGB';
  const root = new THREE.Group(); root.name = rgb ? 'ram_rgb' : 'ram_norgb';
  const height = rgb ? 5.1 : 3.41;
  root.userData = { model_key: rgb ? 'ram_rgb' : 'ram_norgb', type: 'DDR4', capacity: '16 GB', speed: 'DDR4-3200 CL16', voltage: '1.35 V',
    inspired_by: rgb ? 'Corsair Vengeance RGB Pro' : 'HyperX Fury', length_mm: 133.35, height_mm: height * 10, thickness_mm: rgb ? 7.4 : 6.6,
    rgb, spreaders: [], tick: () => {} };
  buildPCB(root, rgb);
  const yb = 0.78, yt = rgb ? 4.15 : height;
  root.userData.spreaders = [buildSpreader(root, 1, rgb, yb, yt), buildSpreader(root, -1, rgb, yb, yt)];
  if (!rgb) {
    box(root, 4.0, 0.06, 0.3, mat(0x0b0b0d, { roughness: 0.6 }), -0.2, yt - 0.03, 0, 'top_gap');
  } else {
    // barra de luz alta: carcasa negra + difusor lechoso con 10 zonas animadas + tapa superior
    const shell = mat(0x141518, { metalness: 0.6, roughness: 0.35 });
    box(root, L - 0.2, 0.12, 0.74, shell, 0, yt + 0.06, 0, 'lightbar_base');
    const rb = ledZonesTex(); rb.repeat.set(0.8, 1); rb.offset.x = seed * 0.17;
    const difM = new THREE.MeshBasicMaterial({ map: rb, toneMapped: false, transparent: true, opacity: 0.95 });
    const dif = box(root, L - 0.5, 0.62, 0.62, difM, 0, yt + 0.43, 0, 'light_diffuser');
    for (let i = 1; i < 10; i++) box(root, 0.04, 0.63, 0.63, mat(0x0c0c0e), -(L - 0.5) / 2 + i * (L - 0.5) / 10, yt + 0.43, 0, 'zone_divider');
    box(root, L - 0.2, 0.1, 0.74, shell, 0, yt + 0.79, 0, 'lightbar_top');
    box(root, 0.18, 0.8, 0.74, shell, -(L - 0.2) / 2 + 0.09, yt + 0.43, 0, 'lightbar_end_l');
    box(root, 0.18, 0.8, 0.74, shell, (L - 0.2) / 2 - 0.09, yt + 0.43, 0, 'lightbar_end_r');
    let on = true;
    root.userData.tick = (dt) => { if (on) rb.offset.x = (rb.offset.x + dt * 0.12) % 1; };
    root.userData.setLed = (v) => { on = v; difM.map = v ? rb : null; difM.color.set(v ? 0xffffff : 0x8d9098); difM.needsUpdate = true; };
    dif.castShadow = false;
  }
  root.traverse(o => { if (o.isMesh && o.name !== 'light_diffuser') { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
