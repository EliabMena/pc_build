import * as THREE from 'three';
import { buildMotherboard } from '../models.js';

// M.1 · Placa madre genérica (model_key: mobo_generic)
// Representación visual neutra para cualquier marca sin modelo propio.
// No afirma marca, características ni compatibilidad.
// Reutiliza la geometría y los anclajes de la placa ATX existente (models.js, sin modificarlo)
// y le quita todos los rasgos de marca: logos, camuflaje, franjas de advertencia y acentos de color.

const BRAND_MESHES = [
  'io_hazard', 'io_top_stripe', 'io_red_bar_1', 'io_red_bar_2', 'io_panel_angled',
  'hazard_left', 'hazard_right', 'red_line_left', 'red_line_right', 'vrm_corner_accent',
];
const NEUTRAL = {
  pcb: 0x1b1e22,       // gris carbón mate
  heat: 0x6b7078,      // aluminio anodizado gris
  accent: 0x9aa0a8,    // gris claro, sin color de marca
  io: 0x2a2d33,
  audioCap: 0x3a3d44,  // condensadores de audio sin color de marca
  iso: 0x6f747c,       // línea de aislamiento de audio neutra
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// PCB neutro: pistas de cobre tenues en ángulos de 45°/90° y vías, sin motivo decorativo de marca
function tracesTex(seed = 5) {
  return canvasTex(1024, 1250, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = '#1b1e22'; g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    for (let i = 0; i < 140; i++) {
      g.strokeStyle = r() > 0.85 ? '#30353c' : '#24282e'; g.lineWidth = 2 + (r() > 0.8 ? 2 : 0);
      let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 3; k++) {
        const len = 30 + r() * 160, dir = Math.floor(r() * 4);
        if (dir === 0) x += len; else if (dir === 1) y += len;
        else { x += len * 0.7; y += (r() > 0.5 ? 1 : -1) * len * 0.7; }
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 500; i++) { g.fillStyle = r() > 0.5 ? '#3a3f47' : '#2b2f35'; g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 2, 0, Math.PI * 2); g.fill(); }
  });
}
// Placa del chipset: aluminio cepillado con ranuras grabadas y la leyenda neutra "CHIPSET"
function chipsetTex() {
  return canvasTex(512, 320, (g, w, h) => {
    const r = rng(9);
    g.fillStyle = '#6b7078'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.05})`; g.fillRect(0, y, w, 1); }
    g.fillStyle = '#4c5057'; for (let i = 0; i < 5; i++) g.fillRect(40, 60 + i * 30, w - 80, 8);
    g.fillStyle = '#3b3e44'; g.font = 'bold 40px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CHIPSET', w / 2, h - 50);
  });
}
// Tapa del panel de E/S: gris liso con rejilla de ventilación
function ioTex() {
  return canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#2a2d33'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1c1e22'; for (let i = 0; i < 9; i++) g.fillRect(48, 120 + i * 28, w - 96, 12);
    g.fillStyle = '#4b5058'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
  });
}

export function buildMotherboardGeneric(socket = 'AM5', form_factor = 'ATX') {
  const root = buildMotherboard('ASUS', socket); // base geométrica; se neutraliza a continuación
  root.name = 'motherboard_generic';

  // 1) Quitar mallas de rasgos de marca
  const drop = [];
  root.traverse(o => {
    if (BRAND_MESHES.includes(o.name) || o.name === 'label_ASUS' || o.name === 'label_MSI' || o.name === 'chipset_logo') drop.push(o);
  });
  drop.forEach(o => o.parent.remove(o));

  // 2) Recolorear con materiales PROPIOS (clonados) para no tocar la caché compartida de los otros modelos
  const recolor = (o, hex, extra = {}) => { o.material = o.material.clone(); o.material.color.setHex(hex); Object.assign(o.material, extra); };
  const accentNames = ['io_accent', 'm2_accent', 'chipset_accent', 'front_panel_header'];
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.name === 'pcb') recolor(o, NEUTRAL.pcb);
    else if (o.name === 'pcb_pattern') { o.material = o.material.clone(); o.material.map = tracesTex(); o.material.needsUpdate = true; }
    else if (o.name === 'io_cover') recolor(o, NEUTRAL.io, { metalness: 0.3, roughness: 0.55 });
    else if (accentNames.includes(o.name)) recolor(o, NEUTRAL.accent, { metalness: 0.5, roughness: 0.4 });
    else if (o.name === 'm2_heatsink' || o.name === 'm2_2_heatsink' || o.name === 'chipset_heatsink') recolor(o, NEUTRAL.heat, { metalness: 0.55, roughness: 0.4 });
    else if (o.name.startsWith('audio_cap')) recolor(o, NEUTRAL.audioCap);
  });
  // disipadores del VRM (grupos de aletas sin nombre propio) y línea de aislamiento de audio
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || !o.material?.color) return;
    const hex = o.material.color.getHex();
    if (hex === 0x23252b) recolor(o, NEUTRAL.heat, { metalness: 0.55, roughness: 0.4 }); // gris de disipador ASUS
    else if (hex === 0xf2b31d) recolor(o, NEUTRAL.iso, { emissive: new THREE.Color(0x000000) }); // amarillo restante
  });

  // 3) Rasgos neutros propios del genérico
  const top = 0.17 / 2;
  const plane = (tex, w, h, x, y, z, name) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.35 }));
    p.position.set(x, y, z); p.name = name; root.add(p); return p;
  };
  plane(chipsetTex(), 4.2, 2.6, 6.0, -7.0, top + 1.02, 'chipset_plate_generic');
  plane(ioTex(), 3.9, 8.6, -9.9, 10.8, top + 2.92, 'io_cover_vents');
  // Serigrafía neutra (no es marca): formato y socket
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d'); g.fillStyle = '#c9ccd2'; g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(`${form_factor} · ${socket}`, 256, 50);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
  const silk = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 0.75), new THREE.MeshBasicMaterial({ map: tx, transparent: true }));
  silk.position.set(4.6, -10.6, top + 0.013); silk.name = 'silk_form_factor'; root.add(silk);

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'mobo_generic',
    brand: null,
    generic: true,
    form_factor,
    socket,
    note: 'Representación visual genérica: no afirma marca, características ni compatibilidad.',
  };
  return root;
}
