import * as THREE from 'three';
import { buildMotherboardGeneric } from '../M1_mobo_generic/mobo_generic.js';

// M.9 · Placa madre Intel (model_key: mobo_intel)
// Estilo de las Intel Desktop Board: PCB verde, disipadores azules anodizados con aletas,
// bloque negro del chipset con "intel", panel trasero azul y serigrafía blanca.
// Reutiliza la geometría y los anclajes de la placa genérica (M.1); solo cambia lo de marca.
// Logos y textos dibujados en código: son aproximados, no los oficiales.

const C = {
  pcb: 0x1b6a3a,
  trace: 0x3f8a57,
  blue: 0x2c63d6,
  blueDark: 0x1f4aa8,
  chip: 0x15171b,
  silver: 0xb4b9c2,
  io: 0x2556b8,
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Aletas anodizadas azules: filas horizontales con ranuras verticales
function finsTex(w, h, rows, cols, base = '#2c63d6') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, r * rh, w, rh * 0.22);
      g.fillStyle = 'rgba(0,10,40,0.55)'; g.fillRect(0, r * rh + rh * 0.62, w, rh * 0.38);
    }
    const cw = w / cols;
    g.fillStyle = 'rgba(0,10,40,0.35)';
    for (let c = 1; c < cols; c++) g.fillRect(c * cw - 1.5, 0, 3, h);
  });
}
function intelLogo(g, cx, cy, size, color) {
  g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('intel', cx, cy);
  g.strokeStyle = color; g.lineWidth = Math.max(2, size * 0.08);
  g.beginPath(); g.arc(cx + size * 1.28, cy - size * 0.38, size * 0.34, 0, Math.PI * 2); g.stroke();
}
function chipsetTex() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#111317'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2a2d33'; g.lineWidth = 6; g.strokeRect(20, 20, w - 40, h - 40);
    g.fillStyle = '#1a1c21'; g.fillRect(40, 40, w - 80, h - 80);
    intelLogo(g, 230, 230, 110, '#8f949c');
    g.fillStyle = '#6a6f77'; g.font = 'bold 36px Arial'; g.textAlign = 'center'; g.fillText('DESKTOP', w / 2, 360);
    g.fillStyle = '#4b4f57'; g.font = '28px Arial'; g.fillText('CHIPSET · FCBGA', w / 2, 410);
  });
}
function ioTex() {
  return canvasTex(256, 560, (g, w, h) => {
    g.fillStyle = '#2556b8'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.14)'; for (let i = 0; i < 12; i++) g.fillRect(0, 20 + i * 44, w, 8);
    g.fillStyle = 'rgba(0,10,40,0.35)'; for (let i = 0; i < 12; i++) g.fillRect(0, 30 + i * 44, w, 6);
    g.save(); g.translate(w / 2, h * 0.5); g.rotate(-Math.PI / 2);
    g.fillStyle = '#e8eefc'; g.font = 'bold 74px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('intel', 0, 0); g.restore();
  });
}
function m2Tex() {
  return canvasTex(512, 140, (g, w, h) => {
    g.fillStyle = '#b4b9c2'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2c63d6'; g.fillRect(0, 0, w, 12);
    g.fillStyle = '#2a2c31'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('M.2 HEATSPREADER', w / 2, h * 0.6);
  });
}
function silkTex(text, w, h, size, color = '#f1f1ec', align = 'left') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = align; g.textBaseline = 'middle';
    g.fillText(text, align === 'left' ? 8 : w / 2, h / 2);
  });
}
function pcbGreenTex() {
  return canvasTex(1024, 1250, (g, w, h) => {
    let a = 11; const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    g.fillStyle = '#1b6a3a'; g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    for (let i = 0; i < 160; i++) {
      g.strokeStyle = r() > 0.8 ? '#4fa571' : '#2b8450'; g.lineWidth = 2 + (r() > 0.8 ? 2 : 0);
      let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 3; k++) {
        const len = 30 + r() * 160, dir = Math.floor(r() * 4);
        if (dir === 0) x += len; else if (dir === 1) y += len;
        else { x += len * 0.7; y += (r() > 0.5 ? 1 : -1) * len * 0.7; }
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 450; i++) { g.fillStyle = r() > 0.5 ? '#a9b8a0' : '#3d9a62'; g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 1.6, 0, Math.PI * 2); g.fill(); }
  });
}
function tracesLight(o) { o.material = o.material.clone(); o.material.map = pcbGreenTex(); o.material.color.setHex(0xffffff); o.material.needsUpdate = true; }

export function buildMotherboardIntel(socket = 'AM5', form_factor = 'ATX') {
  const root = buildMotherboardGeneric(socket, form_factor);
  root.name = 'motherboard_intel';

  // 1) quitar los rótulos neutros del genérico
  const drop = [];
  root.traverse(o => { if (['chipset_plate_generic', 'io_cover_vents', 'silk_form_factor'].includes(o.name) || o.name === 'label_M.2') drop.push(o); });
  drop.forEach(o => o.parent.remove(o));

  // 2) recolorear: PCB verde, disipadores azules anodizados
  const recolor = (o, hex, extra = {}) => { o.material = o.material.clone(); o.material.color.setHex(hex); Object.assign(o.material, extra); };
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.name === 'pcb') recolor(o, C.pcb, { roughness: 0.6 });
    else if (o.name === 'pcb_pattern') tracesLight(o);
    else if (o.name === 'io_cover') recolor(o, C.io, { metalness: 0.5, roughness: 0.4 });
    else if (['io_accent', 'm2_accent', 'chipset_accent'].includes(o.name)) recolor(o, C.blueDark, { metalness: 0.5, roughness: 0.4 });
    else if (o.name === 'chipset_heatsink') recolor(o, C.blue, { metalness: 0.55, roughness: 0.35 });
    else if (o.name === 'm2_heatsink' || o.name === 'm2_2_heatsink') recolor(o, C.silver, { metalness: 0.7, roughness: 0.3 });
    else if (o.name === 'pcie_steel_armor') recolor(o, 0x8d929b, { metalness: 0.8, roughness: 0.3 });
    else if (o.material?.color && o.material.color.getHex() === 0x6b7078) recolor(o, C.blue, { metalness: 0.55, roughness: 0.35 }); // aletas del VRM
  });

  // 3) rasgos propios
  const top = 0.17 / 2, SX = -1.5, SY = 8.5;
  const plane = (tex, w, h, x, y, z, name, opts = {}) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), opts.basic
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.45 }));
    p.position.set(x, y, z); p.name = name; root.add(p); return p;
  };
  plane(chipsetTex(), 4.2, 4.2, 6.0, -7.0, top + 1.02, 'chipset_block_intel');
  plane(ioTex(), 4.4, 9.5, -9.9, 10.8, top + 2.92, 'io_cover_intel');
  plane(finsTex(160, 560, 24, 4), 2.2, 7.7, -6.6, SY - 0.9, top + 2.42, 'vrm_side_fins');
  plane(finsTex(560, 120, 4, 14), 9.0, 1.8, SX, 13.4, top + 2.42, 'vrm_top_fins');
  plane(m2Tex(), 7.4, 2.0, SX - 0.2, 2.9, top + 0.47, 'm2_heatspreader_text');
  // Serigrafía blanca
  plane(silkTex('INTEL DESKTOP BOARD', 640, 96, 54), 6.4, 0.96, 3.2, -11.4, top + 0.013, 'silk_intel_board', { basic: true });
  plane(silkTex('MADE FOR PERFORMANCE', 512, 64, 38, '#cfd3cc'), 4.4, 0.55, 3.0, -12.4, top + 0.013, 'silk_intel_tag', { basic: true });
  plane(silkTex('CLR_CMOS', 384, 64, 40, '#cfd3cc'), 2.4, 0.4, 8.8, -12.9, top + 0.013, 'silk_clr_cmos', { basic: true });
  plane(silkTex('F_PANEL', 384, 64, 40, '#cfd3cc'), 2.4, 0.4, -9.9, 4.0, top + 0.013, 'silk_fpanel', { basic: true });
  // Chips: BIOS (negro) y Super I/O con aspecto de placa Intel
  const mk = (w, h, d, hex, x, y, z, name, extra = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6, ...extra })); m.position.set(x, y, z); m.name = name; root.add(m); return m; };
  mk(1.6, 1.3, 0.22, C.chip, 8.2, -12.1, top + 0.11, 'bios_chip_intel');
  mk(1.1, 1.1, 0.22, C.chip, 9.9, -12.1, top + 0.11, 'sio_chip_intel');
  // Puente de jumper azul
  mk(0.5, 0.9, 0.3, 0x2c63d6, 8.8, -11.2, top + 0.15, 'jumper_blue');

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'mobo_intel',
    brand: 'Intel',
    generic: false,
    form_factor,
    socket,
    inspired_by: 'Intel Desktop Board (estilo clásico, aproximado)',
    note: 'Rasgos de marca aproximados; logos y textos dibujados en código, no son los oficiales.',
  };
  return root;
}
