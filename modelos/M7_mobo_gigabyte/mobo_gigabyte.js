import * as THREE from 'three';
import { buildMotherboardGeneric } from '../M1_mobo_generic/mobo_generic.js';

// M.7 · Placa madre Gigabyte (model_key: mobo_gigabyte)
// Inspirada en la línea AORUS Elite (PCB negro, disipadores gris grafito, acentos naranja).
// Reutiliza la geometría y los anclajes de la placa genérica (M.1) y solo cambia los rasgos de marca.
// Logos y textos dibujados en código: son aproximados, no los oficiales.

const C = {
  pcb: 0x0f1012,
  heat: 0x33363d,      // gris grafito
  heatHi: 0x4a4e57,
  accent: 0xe8742a,    // naranja
  silver: 0xa9adb5,
  io: 0x1d1f24,
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Águila estilizada (aproximación propia, no el logo oficial)
function eagle(g, cx, cy, s, color) {
  g.save(); g.translate(cx, cy); g.scale(s, s); g.fillStyle = color;
  const wing = (m) => {
    g.save(); g.scale(m, 1); g.beginPath();
    g.moveTo(4, 6); g.lineTo(18, -26); g.lineTo(52, -34); g.lineTo(40, -18);
    g.lineTo(60, -16); g.lineTo(42, -4); g.lineTo(58, 2); g.lineTo(36, 8);
    g.lineTo(46, 22); g.lineTo(20, 14); g.lineTo(6, 30); g.closePath(); g.fill(); g.restore();
  };
  wing(1); wing(-1);
  g.beginPath(); g.moveTo(-4, -22); g.lineTo(4, -22); g.lineTo(7, 4); g.lineTo(0, 36); g.lineTo(-7, 4); g.closePath(); g.fill();
  g.restore();
}
function brushed(g, w, h, base, seed = 3, a = 0.05) {
  const r = rng(seed); g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(255,255,255,${0.02 + r() * a})`; g.fillRect(0, y, w, 1); }
}
function diagStripes(g, x, y, w, h, color, gap = 26, lw = 8) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.strokeStyle = color; g.lineWidth = lw;
  for (let i = -h; i < w + h; i += gap) { g.beginPath(); g.moveTo(x + i, y + h); g.lineTo(x + i + h, y); g.stroke(); }
  g.restore();
}

// Placa del chipset: grafito cepillado, corte diagonal naranja, águila y "AORUS"
function chipsetTex() {
  return canvasTex(512, 320, (g, w, h) => {
    brushed(g, w, h, '#2f3238', 11);
    g.fillStyle = '#1f2125'; g.beginPath(); g.moveTo(0, h); g.lineTo(w * 0.55, h); g.lineTo(w, h * 0.35); g.lineTo(w, h); g.closePath(); g.fill();
    g.fillStyle = '#e8742a'; g.beginPath(); g.moveTo(w * 0.52, h); g.lineTo(w * 0.57, h); g.lineTo(w, h * 0.3); g.lineTo(w, h * 0.38); g.closePath(); g.fill();
    eagle(g, 150, 150, 1.5, '#d7dae0');
    g.fillStyle = '#d7dae0'; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AORUS', 150, 270);
  });
}
// Armadura del panel de E/S: gris oscuro, rayas diagonales naranja y "AORUS" vertical
function ioTex() {
  return canvasTex(256, 560, (g, w, h) => {
    brushed(g, w, h, '#1d1f24', 5, 0.04);
    g.fillStyle = '#2a2d33'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w, h * 0.22); g.lineTo(0, h * 0.34); g.closePath(); g.fill();
    diagStripes(g, 0, h * 0.62, w, h * 0.38, '#e8742a', 30, 7);
    g.fillStyle = '#3a3d44'; for (let i = 0; i < 6; i++) g.fillRect(40, 120 + i * 18, w - 80, 6);
    g.save(); g.translate(w / 2, h * 0.47); g.rotate(-Math.PI / 2);
    g.fillStyle = '#d7dae0'; g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AORUS', 0, 0); g.restore();
    g.fillStyle = '#e8742a'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
  });
}
// Disipador vertical del VRM (izquierda del socket)
function vrmSideTex() {
  return canvasTex(160, 560, (g, w, h) => {
    brushed(g, w, h, '#33363d', 8);
    g.fillStyle = '#25272c'; for (let i = 0; i < 10; i++) g.fillRect(0, 30 + i * 52, w, 14);
    g.fillStyle = '#e8742a'; g.fillRect(w - 16, 0, 6, h);
    g.save(); g.translate(w * 0.45, h * 0.5); g.rotate(-Math.PI / 2);
    g.fillStyle = '#d7dae0'; g.font = 'bold 52px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AORUS', 0, 0); g.restore();
  });
}
// Disipador horizontal del VRM (encima del socket)
function vrmTopTex() {
  return canvasTex(560, 120, (g, w, h) => {
    brushed(g, w, h, '#33363d', 9);
    g.fillStyle = '#25272c'; for (let i = 0; i < 10; i++) g.fillRect(30 + i * 52, 0, 14, h);
    diagStripes(g, 380, 0, 180, h, '#e8742a', 22, 6);
    g.fillStyle = '#d7dae0'; g.font = 'bold 40px Arial'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('GIGABYTE', 24, h / 2);
  });
}
// Thermal Guard del M.2
function m2Tex() {
  return canvasTex(512, 140, (g, w, h) => {
    brushed(g, w, h, '#a9adb5', 4, 0.08);
    g.fillStyle = '#e8742a'; g.fillRect(0, 0, w, 10);
    g.fillStyle = '#2a2c31'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('M.2 THERMAL GUARD', w / 2, h * 0.58);
  });
}
function silkTex(text, w, h, size, color = '#d3d6dc', align = 'left') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = align; g.textBaseline = 'middle';
    g.fillText(text, align === 'left' ? 8 : w / 2, h / 2);
  });
}
function tracesDark(o) { o.material = o.material.clone(); o.material.color.setHex(0x666b72); o.material.needsUpdate = true; }

export function buildMotherboardGigabyte(socket = 'AM5', form_factor = 'ATX') {
  const root = buildMotherboardGeneric(socket, form_factor);
  root.name = 'motherboard_gigabyte';

  // 1) quitar los rótulos neutros del genérico
  const drop = [];
  root.traverse(o => { if (['chipset_plate_generic', 'io_cover_vents', 'silk_form_factor'].includes(o.name) || o.name === 'label_M.2') drop.push(o); });
  drop.forEach(o => o.parent.remove(o));

  // 2) recolorear con materiales propios
  const recolor = (o, hex, extra = {}) => { o.material = o.material.clone(); o.material.color.setHex(hex); Object.assign(o.material, extra); };
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.name === 'pcb') recolor(o, C.pcb);
    else if (o.name === 'pcb_pattern') tracesDark(o);
    else if (o.name === 'io_cover') recolor(o, C.io, { metalness: 0.45, roughness: 0.45 });
    else if (['io_accent', 'm2_accent', 'chipset_accent'].includes(o.name)) recolor(o, C.accent, { metalness: 0.5, roughness: 0.4 });
    else if (o.name === 'chipset_heatsink') recolor(o, C.heat, { metalness: 0.6, roughness: 0.4 });
    else if (o.name === 'm2_heatsink' || o.name === 'm2_2_heatsink') recolor(o, C.silver, { metalness: 0.7, roughness: 0.3 });
    else if (o.name === 'pcie_steel_armor') recolor(o, 0x7c818a, { metalness: 0.8, roughness: 0.3 });
    else if (o.name === 'front_panel_header') recolor(o, 0x25272c);
    else if (o.material?.color && o.material.color.getHex() === 0x6b7078) recolor(o, C.heat, { metalness: 0.6, roughness: 0.4 }); // aletas del VRM
  });

  // 3) rasgos propios
  const top = 0.17 / 2, SX = -1.5, SY = 8.5;
  const plane = (tex, w, h, x, y, z, name, opts = {}) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), opts.basic
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.4 }));
    p.position.set(x, y, z); p.name = name; root.add(p); return p;
  };
  plane(chipsetTex(), 4.6, 2.9, 6.0, -7.0, top + 1.02, 'chipset_logo_gigabyte');
  plane(ioTex(), 4.4, 9.5, -9.9, 10.8, top + 2.92, 'io_armor_aorus');
  plane(vrmSideTex(), 2.2, 7.7, -6.6, SY - 0.9, top + 2.42, 'vrm_side_text');
  plane(vrmTopTex(), 9.0, 1.8, SX, 13.4, top + 2.42, 'vrm_top_text');
  plane(m2Tex(), 7.4, 2.0, SX - 0.2, 2.9, top + 0.47, 'm2_thermal_guard_text');
  // Serigrafía
  plane(silkTex('GIGABYTE', 512, 96, 64), 5.2, 0.98, 3.4, -11.4, top + 0.013, 'silk_gigabyte', { basic: true });
  plane(silkTex('ULTRA DURABLE', 512, 64, 40, '#9ba0a8'), 4.2, 0.52, 3.0, -12.4, top + 0.013, 'silk_ultra_durable', { basic: true });
  plane(silkTex('Q-FLASH PLUS', 384, 64, 40, '#9ba0a8'), 2.8, 0.47, -9.9, 4.0, top + 0.013, 'silk_qflash', { basic: true });
  plane(silkTex('DUAL BIOS', 384, 64, 40, '#9ba0a8'), 2.4, 0.4, 8.8, -12.9, top + 0.013, 'silk_dual_bios', { basic: true });
  // Botón Q-Flash Plus (blanco) y dos chips BIOS
  const mk = (w, h, d, hex, x, y, z, name, extra = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6, ...extra })); m.position.set(x, y, z); m.name = name; root.add(m); return m; };
  mk(0.8, 0.6, 0.3, 0xe6e3da, -9.9, 4.6, top + 0.15, 'qflash_button');
  mk(1.3, 1.1, 0.22, 0x101114, 8.2, -12.1, top + 0.11, 'bios_chip_main');
  mk(1.3, 1.1, 0.22, 0x101114, 9.8, -12.1, top + 0.11, 'bios_chip_backup');
  // Línea naranja bajo el VRM superior
  mk(9.0, 0.12, 0.1, C.accent, SX, 12.35, top + 2.2, 'vrm_top_accent', { metalness: 0.5 });

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'mobo_gigabyte',
    brand: 'Gigabyte',
    generic: false,
    form_factor,
    socket,
    inspired_by: 'Gigabyte AORUS Elite (aproximado)',
    note: 'Rasgos de marca aproximados; logos y textos dibujados en código, no son los oficiales.',
  };
  return root;
}
