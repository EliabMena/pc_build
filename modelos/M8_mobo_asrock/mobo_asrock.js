import * as THREE from 'three';
import { buildMotherboardGeneric } from '../M1_mobo_generic/mobo_generic.js';

// M.8 · Placa madre ASRock (model_key: mobo_asrock)
// Inspirada en la ASRock Z890 Steel Legend (foto de referencia, CC BY-SA 4.0): PCB BLANCO,
// coraza angular alta sobre el panel trasero con emblema hexagonal y aletas inclinadas,
// tres disipadores facetados en el VRM, escudo de chipset con esquina cortada y rejilla,
// disipadores M.2 blancos de formas angulares.
// Reutiliza la geometria y los anclajes de la placa generica (M.1); solo cambian los rasgos de marca.
// Logos y textos dibujados en codigo: son aproximados, no los oficiales.

const C = { pcb: 0xe6e8ea, white: 0xdfe2e6, whiteD: 0xc4c8ce, steel: 0xb9bdc4, dark: 0x1b1c20, slot: 0x25272c };

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function poly(g, pts, fill, stroke, lw = 3) {
  g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
}
function hex(g, cx, cy, r, fill, stroke, lw) { poly(g, [0, 1, 2, 3, 4, 5].map(i => [cx + r * Math.cos(Math.PI / 6 + i * Math.PI / 3), cy + r * Math.sin(Math.PI / 6 + i * Math.PI / 3)]), fill, stroke, lw); }
// Emblema aproximado: hexagono con una "S" angular (no es el oficial)
function emblem(g, cx, cy, r) {
  hex(g, cx, cy, r, '#eceef0', '#8d939b', 5);
  hex(g, cx, cy, r * 0.8, '#d5d8dc', '#a3a9b0', 3);
  const k = r / 100;
  poly(g, [[-40, -48], [40, -48], [56, -30], [-18, -30], [-18, -12], [40, -12], [56, 6], [56, 30], [40, 48], [-40, 48], [-56, 30], [18, 30], [18, 12], [-40, 12], [-56, -6], [-56, -30]].map(([x, y]) => [cx + x * k * 0.85, cy + y * k * 0.85]), '#7c828a');
}
function logo(g, cx, cy, size, color) {
  g.save(); g.translate(cx, cy); g.transform(1, 0, -0.22, 1, 0, 0);
  g.fillStyle = color; g.font = `bold italic ${size}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ASRock', 0, 0);
  g.restore();
}

// PCB blanco con pistas gris claro y triangulos muy tenues
function pcbWhiteTex() {
  return canvasTex(1024, 1250, (g, w, h) => {
    const r = rng(33);
    g.fillStyle = '#e6e8ea'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      const x = r() * w, y = r() * h, s = 70 + r() * 180;
      poly(g, [[x, y], [x + s, y + s * 0.2], [x + s * 0.3, y + s]], r() > 0.5 ? '#dde0e3' : '#eef0f1');
    }
    g.lineCap = 'round';
    for (let i = 0; i < 140; i++) {
      g.strokeStyle = r() > 0.8 ? 'rgba(150,156,164,0.6)' : 'rgba(190,195,201,0.7)'; g.lineWidth = 2;
      let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 3; k++) { const l = 30 + r() * 120; if (r() > 0.5) x += (r() > 0.5 ? 1 : -1) * l; else y += (r() > 0.5 ? 1 : -1) * l; g.lineTo(x, y); }
      g.stroke();
    }
  });
}
// Cara superior de la coraza del panel trasero (4.0 x 11.0)
function shroudTopTex() {
  return canvasTex(400, 1100, (g, w, h) => {
    g.fillStyle = '#e4e7ea'; g.fillRect(0, 0, w, h);
    poly(g, [[14, 90], [60, 14], [w - 14, 14], [w - 14, h - 150], [w - 60, h - 70], [60, h - 14], [14, h - 80]], '#eceef0', '#a9afb6', 5);
    poly(g, [[44, 150], [w - 44, 110], [w - 44, h - 230], [w - 80, h - 150], [44, h - 120]], '#dfe2e5', '#b3b9bf', 4);
    poly(g, [[70, 210], [w - 70, 180], [w - 70, h - 290], [70, h - 240]], null, '#9aa0a8', 3);
    for (let i = 0; i < 6; i++) { const y = 240 + i * 22; poly(g, [[70, y], [130 + i * 8, y], [70, y + 14]], '#c1c6cc'); }
    poly(g, [[w - 70, h - 300], [w - 150, h - 300], [w - 70, h - 380]], '#c1c6cc');
    emblem(g, w / 2, h * 0.47, 120);
    poly(g, [[w / 2 - 60, h - 200], [w / 2 + 60, h - 200], [w / 2, h - 110]], null, '#8d939b', 5);
    poly(g, [[w / 2 - 28, h - 188], [w / 2 + 28, h - 188], [w / 2, h - 142]], '#c1c6cc');
    g.save(); g.translate(w * 0.5, 80); logo(g, 0, 0, 38, '#6c727a'); g.restore();
  });
}
// Escudo del chipset (5.4 x 3.6): perforaciones arriba, rejilla tipo mapa y logo
function chipsetTex() {
  return canvasTex(540, 360, (g, w, h) => {
    g.fillStyle = '#e1e4e7'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#9aa0a8';
    for (let r = 0; r < 3; r++) for (let c = 0; c < 22; c++) { g.beginPath(); g.arc(150 + c * 17 + (r % 2) * 8, 30 + r * 18, 4, 0, 7); g.fill(); }
    poly(g, [[30, 100], [w - 30, 100], [w - 30, h - 80], [w - 100, h - 30], [30, h - 30]], '#d3d7db', '#a9afb6', 4);
    g.strokeStyle = '#a0a7af'; g.lineWidth = 2;
    for (let i = 1; i < 12; i++) { g.beginPath(); g.moveTo(30 + i * 40, 100); g.lineTo(30 + i * 40, h - 30); g.stroke(); }
    for (let j = 1; j < 6; j++) { g.beginPath(); g.moveTo(30, 100 + j * 38); g.lineTo(w - 30, 100 + j * 38); g.stroke(); }
    poly(g, [[110, 150], [270, 150], [270, 290], [110, 290]], '#c4c9ce', '#8d939b', 3);
    poly(g, [[110, 150], [200, 150], [110, 240]], '#9aa0a8');
    logo(g, w - 150, h - 70, 42, '#4d5259');
  });
}
function m2Tex(label, w = 640, h = 190) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = '#dcdfe3'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c3c8ce'; for (let i = 0; i < 14; i++) g.fillRect(0, 14 + i * 13, w, 5);
    poly(g, [[w * 0.45, 0], [w, 0], [w, h], [w * 0.62, h]], '#eceef0', '#a5abb2', 3);
    g.fillStyle = '#3b4046'; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, w * 0.62, h * 0.52);
    g.fillStyle = '#4d5259'; g.fillRect(w * 0.45, 8, 6, h - 16);
  });
}
function silkTex(text, w, h, size, color = '#8a9097') {
  return canvasTex(w, h, (g) => { g.fillStyle = color; g.font = `bold ${size}px Arial`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, 8, h / 2); });
}
// Prisma: perfil en (y,z) extruido a lo largo de X
function prism(profile, L, mat, x0, y, z, name) {
  const sh = new THREE.Shape(); profile.forEach(([u, v], i) => i ? sh.lineTo(u, v) : sh.moveTo(u, v)); sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false });
  geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
  const m = new THREE.Mesh(geo, mat); m.position.set(x0, y, z); m.name = name; m.castShadow = true; m.receiveShadow = true; return m;
}
function slab(pts, depth, mat, z, name) {
  const sh = new THREE.Shape(); pts.forEach(([x, y], i) => i ? sh.lineTo(x, y) : sh.moveTo(x, y)); sh.closePath();
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }), mat); m.position.z = z; m.name = name; m.castShadow = true; m.receiveShadow = true; return m;
}

export function buildMotherboardASRock(socket = 'AM5', form_factor = 'ATX') {
  const root = buildMotherboardGeneric(socket, form_factor);
  root.name = 'motherboard_asrock';
  const top = 0.17 / 2, SX = -1.5;
  const metal = (hex, extra = {}) => new THREE.MeshStandardMaterial({ color: hex, metalness: 0.45, roughness: 0.4, ...extra });

  // 1) quitar piezas del generico que se reemplazan
  const drop = [];
  root.children.forEach(o => {
    if (['chipset_plate_generic', 'io_cover_vents', 'silk_form_factor', 'label_M.2', 'io_cover', 'io_accent', 'm2_accent', 'chipset_accent', 'chipset_heatsink', 'm2_heatsink', 'm2_screw'].includes(o.name)) drop.push(o);
    // grupos de aletas del VRM del modelo base
    if (o.type === 'Group' && !o.name && ((Math.abs(o.position.x + 6.6) < 0.01 && Math.abs(o.position.y - 8.5) < 0.01) || (Math.abs(o.position.x - SX) < 0.01 && Math.abs(o.position.y - 13.4) < 0.01))) drop.push(o);
  });
  drop.forEach(o => o.parent.remove(o));

  // 2) recolor: PCB blanco y ranuras oscuras
  const recolor = (o, hx, extra = {}) => { o.material = o.material.clone(); o.material.color.setHex(hx); Object.assign(o.material, extra); };
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    if (o.name === 'pcb') recolor(o, C.pcb, { roughness: 0.6 });
    else if (o.name === 'pcb_pattern') { o.material = o.material.clone(); o.material.map = pcbWhiteTex(); o.material.color.setHex(0xffffff); o.material.needsUpdate = true; }
    else if (o.name === 'm2_2_heatsink') { o.material = o.material.clone(); o.material.color.setHex(0xffffff); o.material.map = m2Tex('M.2 ARMOR', 512, 128); o.material.metalness = 0.4; o.material.roughness = 0.4; o.material.needsUpdate = true; }
    else if (o.name === 'pcie_steel_armor') recolor(o, 0xd6d9de, { metalness: 0.8, roughness: 0.3 });
    else if (o.name.startsWith('ram_slot_')) recolor(o, o.name.endsWith('0') || o.name.endsWith('2') ? 0x1d1f23 : 0x33363c, { metalness: 0.3 });
    else if (o.name === 'front_panel_header') recolor(o, 0x2a2c31);
    else if (o.name.startsWith('audio_cap')) recolor(o, 0x8b9199);
  });
  root.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.material?.color && o.material.color.getHex() === 0x6f747c) recolor(o, 0x9aa0a8, { emissive: new THREE.Color(0) }); });

  // 3) coraza angular del panel trasero (rasgo principal de la Steel Legend)
  const whiteM = metal(C.white), darkM = metal(C.whiteD, { metalness: 0.5 });
  root.add(slab([[-12.2, 3.8], [-12.2, 15.7], [-8.6, 15.7], [-7.2, 14.3], [-7.2, 5.2], [-8.8, 1.8], [-11.2, 1.8]], 2.9, whiteM, top, 'io_shroud'));
  // aletas inclinadas a la derecha de la coraza (alturas decrecientes)
  for (let i = 0; i < 8; i++) {
    const h = 2.6 - i * 0.27, x = -7.05 + i * 0.2;
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, 9.2 - i * 0.35, h), darkM);
    f.position.set(x, 9.6 - i * 0.05, top + h / 2); f.name = 'shroud_fin_' + i; f.castShadow = true; root.add(f);
  }
  const sTop = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 11.0), new THREE.MeshStandardMaterial({ map: shroudTopTex(), roughness: 0.4, metalness: 0.35 }));
  sTop.position.set(-9.6, 8.9, top + 2.915); sTop.name = 'shroud_top_panel'; root.add(sTop);

  // 4) VRM: tres bloques facetados (perfil con cara inclinada = triangulos)
  const prof = [[-1.0, 0], [1.0, 0], [1.0, 1.5], [0.25, 2.1], [-1.0, 1.3]];
  for (let i = 0; i < 3; i++) {
    const x0 = -5.4 + i * 3.2;
    root.add(prism(prof, 3.05, metal(i === 1 ? 0xe8eaed : C.white), x0, 13.3, top, 'vrm_block_' + i));
    for (let k = 0; k < 4; k++) { const s = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.07, 0.04), metal(0x8d939b)); s.position.set(x0 + 1.52, 13.0 + k * 0.28 + 0.12, top + 1.55 + k * 0.1); s.name = 'vrm_groove'; root.add(s); }
    const t = slab([[0, 0], [0.9, 0], [0, 0.9]], 0.05, metal(0x9aa0a8), top, 'vrm_tri'); t.position.set(x0 + 0.1, 12.4, top + 1.3); t.rotation.x = 0; root.add(t);
  }
  // cuña en el lateral izquierdo del VRM
  root.add(prism([[-0.9, 0], [0.9, 0], [0.9, 1.4], [-0.9, 0.7]], 1.2, metal(C.whiteD), -6.7, 11.2, top, 'vrm_side_wedge'));

  // 5) disipador M.2 "BLAZING": bloque con esquina cortada y segmentos
  const m2pts = [[-5.6, 1.6], [2.2, 1.6], [2.2, 3.4], [1.0, 4.2], [-5.6, 4.2]];
  root.add(slab(m2pts, 0.45, metal(C.white), top, 'm2_heatsink'));
  const m2t = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 2.3), new THREE.MeshStandardMaterial({ map: m2Tex('BLAZING M.2'), roughness: 0.4, metalness: 0.4, transparent: true }));
  m2t.position.set(-1.7, 2.85, top + 0.462); m2t.name = 'm2_heatsink_text'; root.add(m2t);
  root.add(prism([[-0.6, 0], [0.6, 0], [0, 0.22]], 7.0, metal(0x9aa0a8), -5.3, 2.9, top + 0.46, 'm2_ridge'));

  // 6) escudo del chipset: esquina superior izquierda cortada, rejilla y logo
  const csPts = [[3.0, -9.3], [9.4, -9.3], [9.4, -4.3], [4.9, -4.3], [3.0, -6.2]];
  root.add(slab(csPts, 1.0, metal(C.white), top, 'chipset_heatsink'));
  const cs = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 3.6), new THREE.MeshStandardMaterial({ map: chipsetTex(), roughness: 0.45, metalness: 0.35 }));
  cs.position.set(6.45, -6.95, top + 1.015); cs.name = 'chipset_logo_asrock'; root.add(cs);
  root.add(prism([[-0.5, 0], [0.5, 0], [0.5, 0.15], [-0.5, 0.35]], 6.4, metal(C.whiteD), 3.0, -9.0, top + 1.0, 'chipset_lip'));

  // 7) serigrafia pequena
  const flat = (tex, w, h, x, y, name, rot = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true })); p.position.set(x, y, top + 0.013); p.rotation.z = rot; p.name = name; root.add(p); return p; };
  flat(silkTex('STEEL LEGEND', 512, 64, 40), 4.4, 0.55, -1.5, 5.4, 'silk_steel_legend');
  flat(silkTex('ASRock', 512, 96, 64, '#6c727a'), 3.6, 0.68, 3.4, -11.5, 'silk_asrock');
  flat(silkTex('CLR_CMOS', 384, 64, 40), 2.4, 0.4, 8.8, -12.9, 'silk_clrcmos');
  // logo vertical junto a las ranuras de RAM
  const lg = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.7), new THREE.MeshBasicMaterial({ map: canvasTex(512, 140, (g) => { logo(g, 256, 70, 90, '#6c727a'); }), transparent: true }));
  lg.position.set(2.7, 10.2, top + 0.013); lg.rotation.z = -Math.PI / 2; lg.name = 'logo_ram_side'; root.add(lg);
  const mk = (w, h, d, hx, x, y, z, name) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: hx, roughness: 0.6 })); m.position.set(x, y, z); m.name = name; root.add(m); return m; };
  mk(1.3, 1.1, 0.22, 0x101114, 8.2, -12.1, top + 0.11, 'bios_chip_main');
  mk(1.6, 1.6, 0.18, 0x15161a, -10.0, -3.4, top + 0.09, 'audio_chip');

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'mobo_asrock',
    brand: 'ASRock',
    generic: false,
    form_factor,
    socket,
    inspired_by: 'ASRock Z890 Steel Legend (foto de referencia, CC BY-SA 4.0)',
    note: 'Rasgos de marca aproximados; logos y textos dibujados en codigo, no son los oficiales.',
  };
  return root;
}
