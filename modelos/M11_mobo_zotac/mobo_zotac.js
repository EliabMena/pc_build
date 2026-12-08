import * as THREE from 'three';
import { buildMotherboardGeneric } from '../M1_mobo_generic/mobo_generic.js';

// M.11 · Placa madre Zotac (model_key: mobo_zotac)
// Estilo de las Zotac de la foto de referencia (Mini-ITX): PCB negro, ranuras de RAM y puertos SATA rojos,
// gran disipador plateado de aletas con placa "ZOTAC" en diagonal, conectores blancos y panel trasero metálico.
// Reutiliza la geometría y los anclajes de la placa genérica (M.1); solo cambia lo de marca.
// Logos y textos dibujados en código: aproximados, no los oficiales.

const C = { silver: 0xb4b9c0, silverDark: 0x8a9098, red: 0xc8232b, black: 0x0e0e10, fin: 0xc3c7cd };

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function brushed(g, w, h, base, seed = 5) {
  let a = seed; const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < h; i += 2) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)'; g.fillRect(0, i, w, 1 + (r() > 0.7 ? 1 : 0)); }
}
// Placa metálica oscura con el nombre, que va en diagonal sobre el disipador
function plateTex() {
  return canvasTex(512, 256, (g, w, h) => {
    brushed(g, w, h, '#6d727a', 21);
    g.strokeStyle = '#2b2e33'; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#1b1d21'; g.font = 'bold 118px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ZOTAC', w / 2, h / 2 + 6);
  });
}
// Parte superior de las aletas: líneas paralelas finas (refuerza el relieve de las aletas reales)
function finTopTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8f949c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 16) { g.fillStyle = '#d4d7dc'; g.fillRect(i, 0, 9, h); g.fillStyle = '#595d64'; g.fillRect(i + 9, 0, 3, h); }
  });
}
function ioTex() {
  return canvasTex(256, 560, (g, w, h) => {
    brushed(g, w, h, '#9a9fa7', 31);
    g.fillStyle = '#4b4f56'; for (let i = 0; i < 8; i++) g.fillRect(40, 70 + i * 55, w - 80, 10);
    g.fillStyle = '#c8232b'; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14);
    g.save(); g.translate(w / 2, h * 0.5); g.rotate(-Math.PI / 2);
    g.fillStyle = '#25272b'; g.font = 'bold 74px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ZOTAC', 0, 0); g.restore();
  });
}
function vrmTex(w, h, rows) {
  return canvasTex(w, h, (g) => {
    brushed(g, w, h, '#a9aeb6', 3);
    const rh = h / rows;
    for (let r = 0; r < rows; r++) { g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, r * rh + rh * 0.62, w, rh * 0.38); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, r * rh, w, rh * 0.18); }
  });
}
function silkTex(text, w, h, size, color = '#f1f1ec') {
  return canvasTex(w, h, (g) => { g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, 8, h / 2); });
}
function wifiTex() {
  return canvasTex(256, 160, (g, w, h) => {
    g.fillStyle = '#1f6b3a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#9aa0a8'; g.fillRect(24, 28, 84, 84); g.fillStyle = '#2b2e33'; g.fillRect(34, 38, 64, 64);
    g.fillStyle = '#d8d8d2'; g.font = 'bold 20px Arial'; g.fillText('WLAN', 130, 56); g.fillText('MINI PCIe', 130, 86);
  });
}

export function buildMotherboardZotac(socket = 'AM5', form_factor = 'ATX') {
  const root = buildMotherboardGeneric(socket, form_factor);
  root.name = 'motherboard_zotac';

  // Quitar lo neutro del genérico que se reemplaza por rasgos de marca
  const drop = [];
  root.traverse(o => { if (['chipset_plate_generic', 'io_cover_vents', 'silk_form_factor', 'chipset_heatsink', 'chipset_accent'].includes(o.name) || o.name === 'label_M.2') drop.push(o); });
  drop.forEach(o => o.parent.remove(o));

  const recolor = (o, hex, extra = {}) => { o.material = o.material.clone(); o.material.color.setHex(hex); Object.assign(o.material, extra); };
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.name === 'pcb') recolor(o, 0x0c0c0e, { roughness: 0.6 });
    else if (o.name.startsWith('ram_slot_')) recolor(o, C.red, { metalness: 0.1, roughness: 0.55 });   // ranuras de RAM rojas
    else if (o.name.startsWith('sata_')) recolor(o, C.red, { metalness: 0.1, roughness: 0.55 });       // puertos SATA rojos
    else if (o.name === 'io_cover') recolor(o, 0x9a9fa7, { metalness: 0.85, roughness: 0.35 });
    else if (['io_accent', 'm2_accent'].includes(o.name)) recolor(o, C.red, { metalness: 0.3, roughness: 0.45 });
    else if (o.name === 'm2_heatsink' || o.name === 'm2_2_heatsink') recolor(o, C.silver, { metalness: 0.75, roughness: 0.32 });
    else if (o.name === 'pcie_steel_armor') recolor(o, C.silverDark, { metalness: 0.8, roughness: 0.3 });
    else if (o.material?.color && o.material.color.getHex() === 0x6b7078) recolor(o, C.silver, { metalness: 0.75, roughness: 0.32 }); // aletas VRM
  });

  const top = 0.17 / 2, SX = -1.5, SY = 8.5;
  const mkMat = (hex, extra = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.5, ...extra });
  const mk = (geo, mat, x, y, z, name) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.name = name; root.add(m); return m; };
  const plane = (tex, w, h, x, y, z, name, opts = {}) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), opts.basic
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.5 }));
    p.position.set(x, y, z); p.name = name; root.add(p); return p;
  };

  // ── Disipador grande de aletas (rasgo principal de la Zotac) ──
  // Base de aluminio + 13 aletas finas con perfil escalonado (más altas al centro y a un lado).
  // Altura máxima limitada a top+1.14 para no chocar con la GPU, que apoya en top+1.2.
  const CX = 6.0, CY = -6.8, SPAN = 4.9, N = 13, fw = 0.2, gap = (SPAN - N * fw) / (N - 1);
  const finMat = mkMat(C.fin, { metalness: 0.85, roughness: 0.3 });
  mk(new THREE.BoxGeometry(SPAN + 0.3, 5.1, 0.45), mkMat(0x9da2aa, { metalness: 0.85, roughness: 0.35 }), CX, CY, top + 0.225, 'zotac_heat_base');
  for (let i = 0; i < N; i++) {
    const x = CX - SPAN / 2 + fw / 2 + i * (fw + gap);
    const prof = 1 - Math.abs(i - (N - 1) * 0.4) / (N * 0.75);        // perfil escalonado
    const hgt = 0.35 + 0.56 * Math.max(0.35, prof);
    const len = 4.6 - Math.abs(i - (N - 1) * 0.4) * 0.12;
    mk(new THREE.BoxGeometry(fw, len, hgt), finMat, x, CY, top + 0.45 + hgt / 2, 'zotac_fin_' + i);
  }
  const plate = plane(plateTex(), 3.0, 1.5, CX, CY, top + 1.15, 'zotac_heat_plate');
  plate.rotation.z = Math.PI / 4;

  // Segundo bloque de aletas pequeño (puente sur), con la parte superior rayada
  plane(finTopTex(), 2.2, 2.0, 1.7, -11.6, top + 0.62, 'zotac_heat_small_top');
  mk(new THREE.BoxGeometry(2.3, 2.1, 0.6), mkMat(C.fin, { metalness: 0.85, roughness: 0.32 }), 1.7, -11.6, top + 0.3, 'zotac_heat_small');

  // ── Rasgos de marca restantes ──
  plane(ioTex(), 4.4, 9.5, -9.9, 10.8, top + 2.92, 'io_cover_zotac');
  plane(vrmTex(160, 560, 24), 2.2, 7.7, -6.6, SY - 0.9, top + 2.42, 'vrm_side_plate');
  plane(vrmTex(560, 120, 4), 9.0, 1.8, SX, 13.4, top + 2.42, 'vrm_top_plate');
  plane(silkTex('ZOTAC', 384, 96, 70), 3.6, 0.9, -3.0, -11.4, top + 0.013, 'silk_zotac', { basic: true });
  plane(silkTex('MINI-ITX FAMILY', 640, 64, 36, '#cfd3cc'), 5.2, 0.5, 4.8, -12.9, top + 0.013, 'silk_zotac_tag', { basic: true });
  plane(silkTex('SATA3', 256, 64, 40, '#cfd3cc'), 1.6, 0.4, 9.2, -6.2, top + 0.013, 'silk_sata', { basic: true });

  // Tarjeta WLAN mini-PCIe verde con conector dorado, como en la foto
  mk(new THREE.BoxGeometry(3.0, 1.9, 0.14), mkMat(0x1f6b3a, { roughness: 0.55 }), 9.4, 13.4, top + 0.45, 'zotac_wifi_card');
  plane(wifiTex(), 3.0, 1.9, 9.4, 13.4, top + 0.525, 'zotac_wifi_label');
  mk(new THREE.CylinderGeometry(0.16, 0.16, 0.4, 12), mkMat(0xd9b24a, { metalness: 0.9, roughness: 0.3 }), 10.9, 14.3, top + 0.5, 'zotac_wifi_sma');
  // Conector Molex blanco de 4 pines (rasgo de la foto) y cabezal de 2 filas
  mk(new THREE.BoxGeometry(1.6, 2.2, 1.0), mkMat(0xe4e4dc, { roughness: 0.6 }), -10.3, -7.8, top + 0.5, 'zotac_molex');
  mk(new THREE.BoxGeometry(3.4, 0.7, 0.6), mkMat(0x15161a, { roughness: 0.6 }), 5.6, -12.9, top + 0.3, 'zotac_header_2row');

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'mobo_zotac',
    brand: 'Zotac',
    generic: false,
    form_factor,
    socket,
    inspired_by: 'Zotac Mini-ITX (foto de referencia, Wikimedia Commons CC BY 2.0)',
    note: 'Geometría ATX de la placa genérica (los anclajes no cambian). Las Zotac del catálogo son sobre todo Mini-ITX. Logos y textos dibujados en código, no los oficiales.',
  };
  return root;
}
