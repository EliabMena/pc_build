import * as THREE from 'three';
import { buildMotherboardGeneric } from '../M1_mobo_generic/mobo_generic.js';

// M.10 · Placa madre EVGA (model_key: mobo_evga)
// Estilo de las EVGA Classified / FTW: PCB negro, disipadores de aluminio cepillado plateado,
// cubierta del panel trasero negra con cortes angulares y acento rojo, bloque del chipset con el logo.
// Reutiliza la geometría y los anclajes de la placa genérica (M.1); solo cambia lo de marca.
// Logos y textos dibujados en código: aproximados, no los oficiales.

const C = { silver: 0xaeb3bb, silverDark: 0x7d828a, red: 0xd1262b, black: 0x101114, io: 0x15161a };

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Aluminio cepillado: líneas finas horizontales
function brushed(g, w, h, base, seed = 5) {
  let a = seed; const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < h; i += 2) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)'; g.fillRect(0, i, w, 1 + (r() > 0.7 ? 1 : 0)); }
}
function evgaLogo(g, cx, cy, size, color) {
  g.fillStyle = color; g.font = `italic bold ${size}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('EVGA', cx, cy);
  g.strokeStyle = color; g.lineWidth = Math.max(3, size * 0.07);
  g.beginPath(); g.moveTo(cx - size * 1.45, cy + size * 0.62); g.lineTo(cx + size * 1.45, cy + size * 0.62); g.stroke();
}
function chipsetTex() {
  return canvasTex(512, 512, (g, w, h) => {
    brushed(g, w, h, '#9ea3ab', 11);
    g.fillStyle = '#15161a'; g.beginPath(); g.moveTo(40, 40); g.lineTo(w - 120, 40); g.lineTo(w - 40, 120); g.lineTo(w - 40, h - 40); g.lineTo(40, h - 40); g.closePath(); g.fill();
    g.fillStyle = '#d1262b'; g.beginPath(); g.moveTo(40, h - 110); g.lineTo(w - 40, h - 190); g.lineTo(w - 40, h - 150); g.lineTo(40, h - 70); g.closePath(); g.fill();
    evgaLogo(g, w / 2, 190, 92, '#e8e9ec');
    g.fillStyle = '#9a9ea6'; g.font = 'bold 30px Arial'; g.textAlign = 'center'; g.fillText('CLASSIFIED', w / 2, 330);
  });
}
function ioTex() {
  return canvasTex(256, 560, (g, w, h) => {
    g.fillStyle = '#15161a'; g.fillRect(0, 0, w, h);
    // cortes angulares
    g.fillStyle = '#1f2126';
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, 30 + i * 90); g.lineTo(w, 0 + i * 90); g.lineTo(w, 22 + i * 90); g.lineTo(0, 52 + i * 90); g.closePath(); g.fill(); }
    g.fillStyle = '#d1262b'; g.beginPath(); g.moveTo(0, h - 130); g.lineTo(w, h - 200); g.lineTo(w, h - 170); g.lineTo(0, h - 100); g.closePath(); g.fill();
    g.save(); g.translate(w / 2, h * 0.38); g.rotate(-Math.PI / 2);
    g.fillStyle = '#d9dbe0'; g.font = 'italic bold 78px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EVGA', 0, 0); g.restore();
  });
}
function vrmTex(w, h, rows, red) {
  return canvasTex(w, h, (g) => {
    brushed(g, w, h, '#a4a9b1', 3);
    const rh = h / rows;
    for (let r = 0; r < rows; r++) { g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, r * rh + rh * 0.62, w, rh * 0.38); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, r * rh, w, rh * 0.18); }
    if (red) { g.fillStyle = '#d1262b'; g.beginPath(); g.moveTo(0, h * 0.42); g.lineTo(w, h * 0.30); g.lineTo(w, h * 0.38); g.lineTo(0, h * 0.50); g.closePath(); g.fill(); }
  });
}
function m2Tex() {
  return canvasTex(512, 140, (g, w, h) => {
    brushed(g, w, h, '#a4a9b1', 7);
    g.fillStyle = '#d1262b'; g.fillRect(0, 0, w, 12);
    g.fillStyle = '#1a1b1f'; g.font = 'italic bold 40px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EVGA  M.2', w / 2, h * 0.6);
  });
}
function silkTex(text, w, h, size, color = '#f1f1ec') {
  return canvasTex(w, h, (g) => { g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, 8, h / 2); });
}

export function buildMotherboardEVGA(socket = 'AM5', form_factor = 'ATX') {
  const root = buildMotherboardGeneric(socket, form_factor);
  root.name = 'motherboard_evga';

  const drop = [];
  root.traverse(o => { if (['chipset_plate_generic', 'io_cover_vents', 'silk_form_factor'].includes(o.name) || o.name === 'label_M.2') drop.push(o); });
  drop.forEach(o => o.parent.remove(o));

  const recolor = (o, hex, extra = {}) => { o.material = o.material.clone(); o.material.color.setHex(hex); Object.assign(o.material, extra); };
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.name === 'pcb') recolor(o, 0x0d0e11, { roughness: 0.6 });
    else if (o.name === 'io_cover') recolor(o, C.io, { metalness: 0.4, roughness: 0.5 });
    else if (['io_accent', 'm2_accent', 'chipset_accent'].includes(o.name)) recolor(o, C.red, { metalness: 0.3, roughness: 0.45 });
    else if (o.name === 'chipset_heatsink') recolor(o, C.silver, { metalness: 0.75, roughness: 0.32 });
    else if (o.name === 'm2_heatsink' || o.name === 'm2_2_heatsink') recolor(o, C.silver, { metalness: 0.75, roughness: 0.32 });
    else if (o.name === 'pcie_steel_armor') recolor(o, C.silverDark, { metalness: 0.8, roughness: 0.3 });
    else if (o.material?.color && o.material.color.getHex() === 0x6b7078) recolor(o, C.silver, { metalness: 0.75, roughness: 0.32 }); // aletas VRM
  });

  const top = 0.17 / 2, SX = -1.5, SY = 8.5;
  const plane = (tex, w, h, x, y, z, name, opts = {}) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), opts.basic
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.5 }));
    p.position.set(x, y, z); p.name = name; root.add(p); return p;
  };
  plane(chipsetTex(), 4.2, 4.2, 6.0, -7.0, top + 1.02, 'chipset_block_evga');
  plane(ioTex(), 4.4, 9.5, -9.9, 10.8, top + 2.92, 'io_cover_evga');
  plane(vrmTex(160, 560, 24, true), 2.2, 7.7, -6.6, SY - 0.9, top + 2.42, 'vrm_side_plate');
  plane(vrmTex(560, 120, 4, true), 9.0, 1.8, SX, 13.4, top + 2.42, 'vrm_top_plate');
  plane(m2Tex(), 7.4, 2.0, SX - 0.2, 2.9, top + 0.47, 'm2_heatspreader_text');
  plane(silkTex('EVGA  CLASSIFIED', 640, 96, 54), 6.4, 0.96, 3.2, -11.4, top + 0.013, 'silk_evga', { basic: true });
  plane(silkTex('DESIGNED FOR OVERCLOCKING', 640, 64, 36, '#cfd3cc'), 5.2, 0.5, 3.0, -12.4, top + 0.013, 'silk_evga_tag', { basic: true });
  plane(silkTex('CLR_CMOS', 384, 64, 40, '#cfd3cc'), 2.4, 0.4, 8.8, -12.9, top + 0.013, 'silk_clr_cmos', { basic: true });
  plane(silkTex('F_PANEL', 384, 64, 40, '#cfd3cc'), 2.4, 0.4, -9.9, 4.0, top + 0.013, 'silk_fpanel', { basic: true });
  // Botón de encendido rojo, rasgo de las EVGA de gama alta
  const mk = (geo, hex, x, y, z, name, extra = {}) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.5, ...extra })); m.position.set(x, y, z); m.name = name; root.add(m); return m; };
  const pb = mk(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 20), C.red, 10.6, -9.6, top + 0.2, 'power_button_evga', { emissive: 0x330404 }); pb.rotation.x = Math.PI / 2;
  mk(new THREE.BoxGeometry(1.6, 1.3, 0.22), C.black, 8.2, -12.1, top + 0.11, 'bios_chip_evga');

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'mobo_evga',
    brand: 'EVGA',
    generic: false,
    form_factor,
    socket,
    inspired_by: 'EVGA Classified / FTW (estilo aproximado, sin foto de referencia)',
    note: 'Rasgos de marca aproximados; logos y textos dibujados en código, no son los oficiales.',
  };
  return root;
}
