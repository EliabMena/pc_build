import * as THREE from 'three';
import { buildMotherboardGeneric } from '../M1_mobo_generic/mobo_generic.js';

// M.12 · Placa madre NZXT (model_key: mobo_nzxt)
// Estilo de la línea N7: placa "de acero", PCB negro y cubiertas metálicas lisas que tapan VRM, panel trasero,
// M.2 y chipset; sin adornos, solo un logo grande y un detalle de luz blanca. Sin foto libre de referencia:
// el diseño sale de lo que recuerdo de la N7, aproximado. Logos y textos dibujados en código, no los oficiales.
// Reutiliza la geometría y los anclajes de la placa genérica (M.1); solo cambia lo de marca.

const C = { steel: 0x1d1f23, steelLight: 0x2b2e34, white: 0xf2f4f6, black: 0x0b0b0d };

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Acero negro mate con grano fino
function steelTex(w, h, seed = 9, base = '#1f2126') {
  let a = seed; const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const c = canvasTex(w, h, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w * h / 40; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)'; g.fillRect(r() * w, r() * h, 2, 1); }
  });
  return c;
}
// Logo NZXT aproximado: letras anchas y una raya fina de luz debajo
function logoTex(w, h, size, color = '#f2f4f6', bar = true, base = null) {
  return canvasTex(w, h, (g) => {
    if (base) { g.fillStyle = base; g.fillRect(0, 0, w, h); }
    g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('NZXT', w / 2, h / 2 - (bar ? size * 0.08 : 0));
    if (bar) { g.fillRect(w * 0.22, h / 2 + size * 0.45, w * 0.56, Math.max(3, size * 0.06)); }
  });
}
// Cubierta del chipset/M.2: acero con costura diagonal y logo
function coverTex() {
  return canvasTex(512, 512, (g, w, h) => {
    g.drawImage(steelTex(w, h, 3, '#23262b').image, 0, 0);
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 3; g.strokeRect(14, 14, w - 28, h - 28);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(14, h * 0.78); g.lineTo(w - 14, h * 0.62); g.stroke();
    g.fillStyle = '#f2f4f6'; g.font = 'bold 120px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('NZXT', w / 2, h * 0.38);
    g.fillRect(w * 0.2, h * 0.38 + 78, w * 0.6, 7);
    g.fillStyle = '#9aa0a8'; g.font = 'bold 34px Arial'; g.fillText('N7', w / 2, h * 0.9);
  });
}
function ioTex() {
  return canvasTex(256, 560, (g, w, h) => {
    g.drawImage(steelTex(w, h, 7, '#202328').image, 0, 0);
    g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 3; g.strokeRect(10, 10, w - 20, h - 20);
    g.save(); g.translate(w / 2, h * 0.5); g.rotate(-Math.PI / 2);
    g.fillStyle = '#f2f4f6'; g.font = 'bold 84px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('NZXT', 0, 0);
    g.fillRect(-120, 58, 240, 6); g.restore();
  });
}
function silkTex(text, w, h, size, color = '#d9dce0') {
  return canvasTex(w, h, (g) => { g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, 8, h / 2); });
}

export function buildMotherboardNZXT(socket = 'AM5', form_factor = 'ATX') {
  const root = buildMotherboardGeneric(socket, form_factor);
  root.name = 'motherboard_nzxt';

  const drop = [];
  root.traverse(o => { if (['chipset_plate_generic', 'io_cover_vents', 'silk_form_factor', 'chipset_heatsink', 'chipset_accent'].includes(o.name) || o.name === 'label_M.2') drop.push(o); });
  drop.forEach(o => o.parent.remove(o));

  const recolor = (o, hex, extra = {}) => { o.material = o.material.clone(); o.material.color.setHex(hex); Object.assign(o.material, extra); };
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.name === 'pcb') recolor(o, 0x0a0a0c, { roughness: 0.6 });
    else if (o.name === 'io_cover') recolor(o, C.steel, { metalness: 0.7, roughness: 0.5 });
    else if (['io_accent', 'm2_accent'].includes(o.name)) recolor(o, C.white, { metalness: 0.1, roughness: 0.5 });
    else if (o.name === 'm2_heatsink' || o.name === 'm2_2_heatsink') recolor(o, C.steelLight, { metalness: 0.7, roughness: 0.45 });
    else if (o.name === 'pcie_steel_armor') recolor(o, C.steel, { metalness: 0.8, roughness: 0.4 });
    else if (o.material?.color && o.material.color.getHex() === 0x6b7078) recolor(o, C.steelLight, { metalness: 0.75, roughness: 0.4 }); // aletas VRM
  });

  const top = 0.17 / 2, SX = -1.5, SY = 8.5;
  const mkMat = (hex, extra = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.5, ...extra });
  const mk = (geo, mat, x, y, z, name) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.name = name; root.add(m); return m; };
  const plane = (tex, w, h, x, y, z, name, opts = {}) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), opts.basic
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.45 }));
    p.position.set(x, y, z); p.name = name; root.add(p); return p;
  };
  const steelMat = (hex = C.steel) => mkMat(hex, { metalness: 0.7, roughness: 0.48 });

  // ── Cubierta grande del chipset / M.2 (rasgo principal): placa de acero con biseles y logo ──
  // Altura máxima top+0.95 para no chocar con la GPU (apoya en top+1.2).
  const CX = 6.0, CY = -7.2;
  mk(new THREE.BoxGeometry(6.6, 6.6, 0.55), steelMat(0x16181c), CX, CY, top + 0.275, 'nzxt_cover_base');
  mk(new THREE.BoxGeometry(6.2, 6.2, 0.18), steelMat(0x23262b), CX, CY, top + 0.64, 'nzxt_cover_mid');
  const cover = plane(coverTex(), 5.6, 5.6, CX, CY, top + 0.74, 'nzxt_cover_plate');
  // Borde de luz blanca fina en el costado de la cubierta
  mk(new THREE.BoxGeometry(6.2, 0.1, 0.1), mkMat(C.white, { emissive: C.white, emissiveIntensity: 0.6 }), CX, CY - 3.15, top + 0.62, 'nzxt_cover_light');

  // ── Cubiertas del VRM: dos placas lisas de acero con bisel, sin aletas ──
  mk(new THREE.BoxGeometry(2.2, 7.8, 0.16), steelMat(0x24272c), -6.6, SY - 0.9, top + 2.36, 'nzxt_vrm_side');
  mk(new THREE.BoxGeometry(9.0, 1.8, 0.16), steelMat(0x24272c), SX, 13.4, top + 2.36, 'nzxt_vrm_top');
  plane(logoTex(512, 128, 62, '#f2f4f6', false), 3.4, 0.85, SX + 0.6, 13.4, top + 2.46, 'nzxt_vrm_logo', { basic: true });
  mk(new THREE.BoxGeometry(2.0, 0.08, 0.1), mkMat(C.white, { emissive: C.white, emissiveIntensity: 0.5 }), -6.6, SY - 5.0, top + 2.46, 'nzxt_vrm_light');

  // ── Cubierta del panel trasero (acero liso con logo vertical) ──
  plane(ioTex(), 4.4, 9.5, -9.9, 10.8, top + 2.92, 'io_cover_nzxt');

  // ── Serigrafía mínima ──
  plane(silkTex('NZXT · N7', 384, 64, 40), 3.4, 0.55, -3.0, -11.4, top + 0.013, 'silk_nzxt', { basic: true });
  plane(silkTex('ATX · ' + socket, 384, 64, 34, '#aeb2b8'), 3.2, 0.5, -3.0, -12.2, top + 0.013, 'silk_nzxt_tag', { basic: true });
  // Botón/LED de diagnóstico blanco y chip de BIOS
  mk(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 16), mkMat(C.white, { emissive: C.white, emissiveIntensity: 0.35 }), 9.6, -12.4, top + 0.15, 'nzxt_led').rotation.x = Math.PI / 2;
  mk(new THREE.BoxGeometry(1.2, 1.2, 0.18), mkMat(0x15161a, { roughness: 0.6 }), 4.6, -12.5, top + 0.1, 'nzxt_bios');

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'mobo_nzxt',
    brand: 'NZXT',
    generic: false,
    form_factor,
    socket,
    inspired_by: 'NZXT N7 (de memoria; sin foto libre de referencia)',
    note: 'Geometría ATX de la placa genérica (los anclajes no cambian). Las NZXT del catálogo son pocas. Logos y textos dibujados en código, no los oficiales.',
  };
  return root;
}
