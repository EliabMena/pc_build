import * as THREE from 'three';

// Unidades: centimetros. La pieza mira hacia +Z (cara frontal). Modelos genericos, hechos solo con formas basicas.
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.25, ...o });

function box(parent, w, h, d, m, x = 0, y = 0, z = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}
function cyl(parent, r, h, m, x, y, z, name = '') {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32), m);
  mesh.rotation.x = Math.PI / 2; // eje del cilindro hacia Z
  mesh.position.set(x, y, z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}
function label(parent, text, sub, w, h, x, y, z, fg = '#ffffff', bg = null, rot = 0) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  const big = sub ? c.height * 0.42 : c.height * 0.55;
  g.font = `bold ${big}px Arial`;
  g.fillText(text, c.width / 2, sub ? c.height * 0.36 : c.height / 2, c.width * 0.92);
  if (sub) { g.font = `bold ${c.height * 0.3}px Arial`; g.fillText(sub, c.width / 2, c.height * 0.74, c.width * 0.92); }
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: !bg }));
  p.position.set(x, y, z); p.rotation.z = rot; p.name = 'label_' + text;
  parent.add(p);
  return p;
}
function fins(parent, w, h, d, n, horizontal, m, x, y, z) {
  // bloque disipador con aletas: una base y n laminas
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  box(g, w, h, d * 0.35, m, 0, 0, -d * 0.325);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5;
    if (horizontal) box(g, w, h / n * 0.45, d * 0.65, m, 0, t * h, d * 0.175);
    else box(g, w / n * 0.45, h, d * 0.65, m, t * w, 0, d * 0.175);
  }
  return g;
}
function anchor(parent, name, x, y, z) {
  const a = new THREE.Object3D(); a.name = name; a.position.set(x, y, z); parent.add(a); return a;
}


// ---------- Texturas procedurales (inspiradas en fotos de referencia; no son copias) ----------
function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function planeTex(parent, tex, w, h, x, y, z, transparent = true, name = '', rough = 0.7) {
  const m = transparent
    ? new THREE.MeshBasicMaterial({ map: tex, transparent: true })
    : new THREE.MeshStandardMaterial({ map: tex, roughness: rough, metalness: 0.1 });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  p.position.set(x, y, z); p.name = name; parent.add(p); return p;
}
// PCB tipo camuflaje digital con rayas diagonales (rasgo de la serie TUF)
function camoTex(base, c1, c2, seed) {
  return canvasTex(1024, 1250, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.save(); g.rotate(-Math.PI / 4);
    for (let y = -w; y < h + w; y += 46) {
      let x = -w;
      while (x < w * 2) {
        const len = 60 + r() * 220;
        if (r() > 0.3) { g.fillStyle = r() > 0.5 ? c1 : c2; g.fillRect(x, y, len, 14 + (r() > 0.7 ? 14 : 0)); }
        x += len + 20 + r() * 80;
      }
    }
    g.restore();
    for (let i = 0; i < 260; i++) { g.fillStyle = r() > 0.5 ? c1 : c2; g.fillRect(r() * w, r() * h, 14 + r() * 26, 14 + r() * 26); }
  });
}
// PCB negro con trazos rojos angulares (aproximado para MSI; no hay foto de referencia)
function linesTex(base, c1, c2, seed) {
  return canvasTex(1024, 1250, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.lineWidth = 3;
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = r() > 0.7 ? c1 : c2;
      let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 3; k++) { x += (r() - 0.5) * 220; y += (r() > 0.5 ? 1 : -1) * (40 + r() * 140); g.lineTo(x, y); }
      g.stroke();
    }
  });
}
function hazardTex(text, fg) {
  return canvasTex(768, 128, (g, w, h) => {
    g.fillStyle = '#0d0d10'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2b31d';
    for (let x = -h; x < w; x += 44) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 22, h); g.lineTo(x + 22 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    if (text) { g.fillStyle = '#0d0d10'; g.fillRect(w * 0.18, 14, w * 0.64, h - 28); g.fillStyle = fg; g.font = 'bold 66px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 3); }
  });
}
// Logo de alas estilo TUF (aproximado) sobre disipador
function tufLogoTex() {
  return canvasTex(512, 320, (g, w, h) => {
    g.fillStyle = '#0c0c0f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2b31d';
    [[-1], [1]].forEach(([s]) => {
      g.beginPath(); g.moveTo(w / 2 + s * 20, 150);
      g.lineTo(w / 2 + s * 90, 70); g.lineTo(w / 2 + s * 230, 60); g.lineTo(w / 2 + s * 200, 105);
      g.lineTo(w / 2 + s * 215, 120); g.lineTo(w / 2 + s * 170, 150); g.lineTo(w / 2 + s * 180, 170);
      g.lineTo(w / 2 + s * 120, 190); g.lineTo(w / 2 + s * 110, 215); g.lineTo(w / 2 + s * 40, 230); g.closePath(); g.fill();
    });
    g.fillStyle = '#0c0c0f'; g.beginPath(); g.moveTo(w / 2, 90); g.lineTo(w / 2 + 38, 120); g.lineTo(w / 2 + 28, 220); g.lineTo(w / 2, 255); g.lineTo(w / 2 - 28, 220); g.lineTo(w / 2 - 38, 120); g.closePath(); g.fill();
    g.strokeStyle = '#f2b31d'; g.lineWidth = 6; g.stroke();
    g.fillStyle = '#f2b31d'; for (const [x, y, ww] of [[10, 10, 90], [w - 100, 10, 90], [10, h - 22, 90], [w - 100, h - 22, 90]]) g.fillRect(x, y, ww, 12);
  });
}
// Escudo con dragon estilizado (aproximado) para MSI
function msiLogoTex() {
  return canvasTex(512, 320, (g, w, h) => {
    g.fillStyle = '#17171b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e0262d';
    g.beginPath(); g.moveTo(w / 2, 24); g.lineTo(w / 2 + 120, 70); g.lineTo(w / 2 + 100, 190); g.lineTo(w / 2, 256); g.lineTo(w / 2 - 100, 190); g.lineTo(w / 2 - 120, 70); g.closePath(); g.fill();
    g.fillStyle = '#17171b'; g.beginPath(); g.moveTo(w / 2, 56); g.lineTo(w / 2 + 88, 88); g.lineTo(w / 2 + 74, 178); g.lineTo(w / 2, 226); g.lineTo(w / 2 - 74, 178); g.lineTo(w / 2 - 88, 88); g.closePath(); g.fill();
    g.fillStyle = '#e8e8ea'; g.font = 'italic bold 84px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MSI', w / 2, 142);
    g.fillStyle = '#e0262d'; g.fillRect(40, h - 30, w - 80, 8);
  });
}
function fillBase(g, w, h, c) { g.fillStyle = c; g.fillRect(0, 0, w, h); }
function dataMatrix(g, x, y, s, fg, seed) {
  const r = rng(seed), n = 14, c = s / n; g.fillStyle = fg;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (r() > 0.5 || i === 0 || j === n - 1) g.fillRect(x + i * c, y + j * c, c, c);
}
// Forma con muescas (tapa del Ryzen: 8 muescas donde asoman los condensadores)
function notchedShape(w, h, nw, nd, off, cr) {
  const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const pts = [];
  for (let e = 0; e < 4; e++) {
    const A = corners[e], B = corners[(e + 1) % 4];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const d = [(B[0] - A[0]) / len, (B[1] - A[1]) / len], n = [-d[1], d[0]];
    const P = (s, k) => [A[0] + d[0] * s + n[0] * k, A[1] + d[1] * s + n[1] * k];
    pts.push(P(cr, 0));
    for (const c of [-off, off]) { const s0 = len / 2 + c - nw / 2; pts.push(P(s0, 0), P(s0, nd), P(s0 + nw, nd), P(s0 + nw, 0)); }
    pts.push(P(len - cr, 0));
  }
  const sh = new THREE.Shape(); pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])); sh.closePath(); return sh;
}
function chamferShape(w, h, c) {
  const sh = new THREE.Shape(); const x = w / 2, y = h / 2;
  sh.moveTo(-x + c, -y); sh.lineTo(x - c, -y); sh.lineTo(x, -y + c); sh.lineTo(x, y - c); sh.lineTo(x - c, y); sh.lineTo(-x + c, y); sh.lineTo(-x, y - c); sh.lineTo(-x, -y + c); sh.closePath(); return sh;
}
function extrude(parent, shape, depth, m, x, y, z, name) {
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), m);
  mesh.position.set(x, y, z); mesh.name = name; mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
}

export const BOARD_SKINS = {
  ASUS: { pcb: 0x15161b, heat: 0x23252b, accent: 0xf2b31d, text: '#f2b31d', name: 'ASUS', model: 'TUF GAMING' },
  MSI:  { pcb: 0x121216, heat: 0x5c6068, accent: 0xe0262d, text: '#ff3b43', name: 'MSI',  model: 'MAG TOMAHAWK' },
};

// ---------------- PLACA MADRE (ATX) ----------------
export function buildMotherboard(brand = 'ASUS', socket = 'AM5') {
  const s = BOARD_SKINS[brand] || BOARD_SKINS.ASUS;
  const isAsus = brand !== 'MSI';
  const root = new THREE.Group(); root.name = `motherboard_${brand.toLowerCase()}`;
  root.userData = { model_key: `mobo_${brand.toLowerCase()}`, form_factor: 'ATX', socket, width_mm: 244, height_mm: 305 };
  const W = 24.4, H = 30.5, T = 0.17, top = T / 2;
  const pcbM = mat(s.pcb, { roughness: 0.7, metalness: 0.1 });
  const heatM = mat(s.heat, { metalness: isAsus ? 0.15 : 0.55, roughness: isAsus ? 0.6 : 0.4 });
  const accM = mat(s.accent, { metalness: 0.6, roughness: 0.35 });
  const blk = mat(0x0c0c0e, { roughness: 0.8 });
  const steel = mat(0x8e939c, { metalness: 0.35, roughness: 0.55 });
  const white = mat(0xe9e5d6, { roughness: 0.7 });

  box(root, W, H, T, pcbM, 0, 0, 0, 'pcb');
  // Patron de PCB: ASUS = camuflaje gris con diagonales; MSI = trazos rojos angulares
  planeTex(root, isAsus ? camoTex('#15161b', '#2c2f37', '#3b3f48', 7) : linesTex('#121216', '#8a1a20', '#26272e', 11), W, H, 0, 0, top + 0.004, false, 'pcb_pattern');
  [[-11.3, 14], [11.3, 14], [-11.3, -14], [11.3, -14], [-11.3, -2], [11.3, -2], [0, 1.5]].forEach(([x, y], i) => {
    cyl(root, 0.35, 0.05, mat(0xc7a24a, { metalness: 0.9, roughness: 0.3 }), x, y, top + 0.01, 'screw_' + i);
  });

  // Socket y anclaje del CPU
  const SX = -1.5, SY = 8.5;
  buildSocket(root, socket, SX, SY, top);
  anchor(root, 'anchor_cpu', SX, SY, top + 0.335);

  // VRM
  fins(root, 2.4, 9.5, 2.4, 14, true, heatM, -6.6, SY, top + 1.2);
  fins(root, 9.5, 2.0, 2.4, 14, false, heatM, SX, 13.4, top + 1.2);
  box(root, 2.2, 1.9, 0.15, accM, -6.6, 13.4, top + 2.5, 'vrm_corner_accent');
  box(root, 4.2, 1.1, 1.3, blk, -3.8, 14.7, top + 0.65, 'cpu_power_8pin');

  // Panel de E/S trasero
  box(root, 4.6, 9.8, 2.9, isAsus ? blk : mat(0x1d1e23, { metalness: 0.5, roughness: 0.4 }), -9.9, 10.8, top + 1.45, 'io_cover');
  if (isAsus) {
    box(root, 4.6, 0.3, 0.12, accM, -9.9, 15.55, top + 2.96, 'io_top_stripe');       // franja amarilla superior
    planeTex(root, hazardTex('TUF GAMING', '#f2b31d'), 3.9, 0.65, -9.9, 14.7, top + 2.93, false, 'io_hazard');
    label(root, s.name, null, 2.2, 0.9, -9.9, 10.8, top + 2.92, s.text);
  } else {
    box(root, 4.6, 0.18, 0.12, accM, -9.9, 9.6, top + 2.96, 'io_red_bar_1');          // barras rojas horizontales
    box(root, 4.6, 0.18, 0.12, accM, -9.9, 6.9, top + 2.96, 'io_red_bar_2');
    box(root, 2.0, 9.2, 0.1, mat(0x2b2c32, { metalness: 0.6, roughness: 0.35 }), -9.2, 10.8, top + 2.93, 'io_panel_angled');
    label(root, s.name, s.model, 3.9, 2.0, -9.9, 11.8, top + 3.02, s.text);
  }
  box(root, 0.2, 9.8, 2.9, accM, -7.5, 10.8, top + 1.45, 'io_accent');

  // Ranuras de RAM (4)
  for (let i = 0; i < 4; i++) {
    const x = 4.3 + i * 1.2;
    box(root, 0.75, 13.6, 0.9, i % 2 ? mat(0x2a2b30) : mat(0x6d7078, { metalness: 0.5 }), x, SY, top + 0.45, 'ram_slot_' + i);
    box(root, 0.75, 0.6, 1.1, white, x, SY + 7.1, top + 0.55, 'ram_latch_' + i);
    anchor(root, 'anchor_ram_' + i, x, SY, top + 0.9);
  }

  // M.2: ASUS = oscuro con franja amarilla; MSI = escudo plateado con franja roja
  box(root, 7.8, 2.6, 0.45, isAsus ? heatM : mat(0xa6aab2, { metalness: 0.7, roughness: 0.3 }), SX - 0.2, 2.9, top + 0.22, 'm2_heatsink');
  box(root, 7.8, 0.18, 0.5, accM, SX - 0.2, 4.1, top + 0.25, 'm2_accent');
  label(root, 'M.2', null, 1.6, 0.8, SX - 2.6, 2.9, top + 0.47, isAsus ? '#d0d3da' : '#1a1a1e');

  // PCIe (MSI: ranura blindada plateada; ASUS: acero estandar)
  [[-1.0, 8.9, true], [-5.4, 2.4, false], [-8.6, 8.9, true], [-12.6, 2.4, false]].forEach(([y, len, big], i) => {
    box(root, len, 0.9, 1.1, big ? mat(0x2a2b30) : blk, big ? -2.6 : -6.1, y, top + 0.55, 'pcie_slot_' + i);
    if (big && i === 0) box(root, len + 0.5, 1.5, 0.12, isAsus ? steel : mat(0xc7cbd3, { metalness: 0.8, roughness: 0.25 }), -2.6, y, top + 1.16, 'pcie_steel_armor');
    if (big && i === 0) anchor(root, 'anchor_gpu', -2.6, y, top + 1.2);
  });

  // Chipset: ASUS = placa con alas TUF y esquinas amarillas; MSI = escudo con logo
  box(root, 4.8, 4.8, 1.0, heatM, 6.0, -6.8, top + 0.5, 'chipset_heatsink');
  box(root, 4.8, 0.2, 1.05, accM, 6.0, -5.2, top + 0.5, 'chipset_accent');
  planeTex(root, isAsus ? tufLogoTex() : msiLogoTex(), 4.2, 2.6, 6.0, -7.0, top + 1.02, false, 'chipset_logo', 0.5);
  cyl(root, 1.0, 0.32, steel, 8.2, -1.8, top + 0.16, 'battery_cr2032');
  for (let i = 0; i < 4; i++) box(root, 1.5, 0.9, 0.9, blk, 10.8, -10.2 - i * 1.0 + 3.8, top + 0.45, 'sata_' + i);
  box(root, 1.0, 5.4, 1.5, white, 11.3, 3.0, top + 0.75, 'atx_24pin');
  box(root, 2.2, 1.6, 0.5, steel, -10.6, -13.4, top + 0.25, 'audio_shield');
  box(root, 3.0, 0.8, 0.6, accM, 3.0, -13.6, top + 0.3, 'front_panel_header');
  // Franjas amarillo/negro de advertencia en el borde inferior (rasgo TUF)
  if (isAsus) {
    planeTex(root, hazardTex('', '#f2b31d'), 6.0, 0.9, -4.5, -14.6, top + 0.02, false, 'hazard_left');
    planeTex(root, hazardTex('', '#f2b31d'), 5.0, 0.9, 8.6, -14.6, top + 0.02, false, 'hazard_right');
  } else {
    box(root, 6.0, 0.14, 0.05, accM, -4.5, -14.6, top + 0.03, 'red_line_left');
    box(root, 5.0, 0.14, 0.05, accM, 8.6, -14.6, top + 0.03, 'red_line_right');
  }
  addBoardDetails(root, { isAsus, accM, heatM, top, SX, SY });
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}

// ---------------- CPU ----------------
export const CPU_SKINS = {
  AMD:   { w: 4.0, h: 4.0, ny: 0.9, model_key: 'cpu_amd' },
  Intel: { w: 4.5, h: 3.75, ny: 0.75, model_key: 'cpu_intel' },
};
export function buildCPU(brand = 'AMD') {
  const s = CPU_SKINS[brand] || CPU_SKINS.AMD;
  const root = new THREE.Group(); root.name = `cpu_${brand.toLowerCase()}`;
  root.userData = { model_key: s.model_key, width_mm: s.w * 10, height_mm: s.h * 10 };
  const T = 0.12, IH = 0.28;
  const gold = mat(0xc9a24a, { metalness: 0.9, roughness: 0.3 });
  const capM = mat(0xb07a2a, { metalness: 0.6, roughness: 0.4 });

  if (brand === 'AMD') {
    // Sustrato azul-verdoso, tapa plateada con 8 muescas y texto grabado oscuro (foto: Ryzen 7 7800X3D)
    cpuBase(root, s, T, 0x0d6674, '#0b4f5a', false);
    const I = 3.4, nw = 0.9, nd = 0.42, off = 0.8;
    // grupos de pads dorados dentro de las muescas
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      for (const k of [-1, 1]) {
        const a = k * off, e = I / 2 - nd / 2;
        for (const [px, py] of [[a * sx, e * sy], [e * sx, a * sy]]) {
          const horiz = Math.abs(px) < Math.abs(py) ? false : true; // true: muesca en lado izq/der
          for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
            const ox = horiz ? (j - 0.5) * 0.18 : (i - 1) * 0.2, oy = horiz ? (i - 1) * 0.2 : (j - 0.5) * 0.18;
            box(root, 0.1, 0.1, 0.05, gold, px + ox, py + oy, T + 0.02, 'pad');
          }
        }
      }
    }
    extrude(root, notchedShape(I, I, nw, nd, off, 0.45), IH, mat(0xb2b5ba, { metalness: 0.55, roughness: 0.42 }), 0, 0, T, 'ihs');
    planeTex(root, canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#3a3c41'; g.textBaseline = 'middle';
      g.font = 'bold 150px Arial'; g.textAlign = 'left'; g.fillText('AMD', 215, 300);
      g.beginPath(); g.moveTo(700, 220); g.lineTo(800, 220); g.lineTo(800, 320); g.lineTo(770, 290); g.lineTo(700, 360); g.closePath(); g.fill();
      g.font = 'bold 230px Arial'; g.textAlign = 'center'; g.fillText('RYZEN', w / 2, 480);
      g.font = 'italic bold 78px Arial'; g.fillText('AMD Ryzen 7 7800X3D', w / 2, 650);
      dataMatrix(g, 220, 740, 170, '#3a3c41', 3);
      g.font = '38px monospace'; g.textAlign = 'left';
      ['100-000000910', 'BS 2312PGY', 'MADE IN MALAYSIA'].forEach((t, i) => g.fillText(t, 420, 770 + i * 46));
    }), I - 0.5, I - 0.5, 0, 0, T + IH + 0.01, true, 'ihs_text');
    // triangulo dorado de orientacion en la esquina superior izquierda del sustrato
    const tri = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.06, 3), gold);
    tri.rotation.x = Math.PI / 2; tri.position.set(-s.w / 2 + 0.3, s.h / 2 - 0.3, T + 0.03); tri.name = 'pin1_marker'; root.add(tri);
  } else {
    // Sustrato verde, tapa grisacea granulada con "orejas" laterales y texto negro (foto: Core i7-12700K)
    cpuBase(root, s, T, 0x1f7a62, '#175c4a', true);
    const grain = canvasTex(512, 512, (g, w, h) => {
      const r = rng(5); fillBase(g, w, h, '#c4c2bf');
      for (let i = 0; i < 9000; i++) { const v = 150 + r() * 90; g.fillStyle = `rgb(${v},${v - 2},${v - 5})`; g.fillRect(r() * w, r() * h, 2, 2); }
    });
    const ihsM = new THREE.MeshStandardMaterial({ map: grain, roughness: 0.85, metalness: 0.25 });
    extrude(root, chamferShape(3.5, 3.05, 0.3), IH, ihsM, 0, 0, T, 'ihs');
    extrude(root, chamferShape(1.5, 3.55, 0.15), IH * 0.98, ihsM, 0, 0, T, 'ihs_ears');   // orejas arriba/abajo
    planeTex(root, canvasTex(1024, 900, (g, w, h) => {
      g.fillStyle = '#16171a'; g.textBaseline = 'middle'; g.textAlign = 'left';
      g.strokeStyle = '#16171a'; g.lineWidth = 8; g.beginPath(); g.ellipse(150, 160, 60, 38, -0.4, 0, Math.PI * 2); g.stroke();
      g.font = 'bold 92px Arial'; g.fillText('INTEL(R) CORE(TM) i7', 120, 330);
      g.font = 'bold 100px Arial'; g.fillText('i7-14700K', 120, 470);
      g.strokeStyle = '#16171a'; g.lineWidth = 6; g.beginPath(); g.moveTo(70, 700); g.lineTo(70, 820); g.lineTo(190, 820); g.closePath(); g.stroke();
    }), 3.3, 2.9, 0, 0, T + IH + 0.01, true, 'ihs_text');
    // matriz de datos en la esquina y SMD alrededor
    planeTex(root, canvasTex(128, 128, (g, w) => { fillBase(g, w, w, '#e7e7e7'); dataMatrix(g, 6, 6, 116, '#111', 9); }), 0.34, 0.34, 2.0, 1.4, T + 0.005, false, 'datamatrix');
    for (let i = 0; i < 4; i++) box(root, 0.14, 0.2, 0.06, capM, -2.0, -0.4 - i * 0.2, T + 0.03, 'smd_l' + i);
    ['#c9c9c9', '#7aa7c7', '#c9c9c9', '#7aa7c7'].forEach((c, i) => box(root, 0.18, 0.12, 0.06, mat(c, { metalness: 0.4 }), 0.9 + i * 0.22, -1.78, T + 0.03, 'smd_b' + i));
  }
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}


// ===================== DETALLE v3 (socket real, componentes, puertos, contactos) =====================
const _mc = {};
function M(key, c, o = {}) { return _mc[key] || (_mc[key] = mat(c, o)); }
function cylX(parent, r, l, m, x, y, z, name = '') {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 24), m);
  mesh.rotation.z = Math.PI / 2; mesh.position.set(x, y, z); if (name) mesh.name = name; parent.add(mesh); return mesh;
}
function frame(parent, ow, oh, iw, ih, d, m, x, y, z, name) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.name = name; parent.add(g);
  const sx = (ow - iw) / 2, sy = (oh - ih) / 2;
  box(g, ow, sy, d, m, 0, (oh - sy) / 2, 0); box(g, ow, sy, d, m, 0, -(oh - sy) / 2, 0);
  box(g, sx, ih, d, m, (ow - sx) / 2, 0, 0); box(g, sx, ih, d, m, -(ow - sx) / 2, 0, 0);
  return g;
}
function padGridTex(cols, rows, hole, base, dot, caps = false) {
  return canvasTex(768, Math.round(768 * rows / cols), (g, w, h) => {
    fillBase(g, w, h, base); const cw = w / cols, ch = h / rows;
    g.fillStyle = dot;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const u = (i + 0.5) / cols - 0.5, v = (j + 0.5) / rows - 0.5;
      if (Math.abs(u) < hole / 2 && Math.abs(v) < hole / 2) continue;
      g.fillRect(i * cw + cw * 0.22, j * ch + ch * 0.22, cw * 0.56, ch * 0.56);
    }
    if (caps) { // condensadores SMD en el centro (reverso del CPU)
      const r = rng(13);
      for (let k = 0; k < 60; k++) {
        const x = w / 2 + (r() - 0.5) * w * hole * 0.85, y = h / 2 + (r() - 0.5) * h * hole * 0.85;
        g.fillStyle = '#b08a52'; g.fillRect(x, y, cw * 0.9, ch * 0.45);
        g.fillStyle = '#d9d9d9'; g.fillRect(x, y, cw * 0.18, ch * 0.45); g.fillRect(x + cw * 0.72, y, cw * 0.18, ch * 0.45);
      }
    }
  });
}
function substrateShape(w, h, ny, nw, nd) { // muescas de alineacion en los lados izq/der
  const x = w / 2, y = h / 2, s = new THREE.Shape();
  s.moveTo(-x, -y); s.lineTo(x, -y);
  for (const c of [-ny, ny]) { s.lineTo(x, c - nw / 2); s.lineTo(x - nd, c - nw / 2); s.lineTo(x - nd, c + nw / 2); s.lineTo(x, c + nw / 2); }
  s.lineTo(x, y); s.lineTo(-x, y);
  for (const c of [ny, -ny]) { s.lineTo(-x, c + nw / 2); s.lineTo(-x + nd, c + nw / 2); s.lineTo(-x + nd, c - nw / 2); s.lineTo(-x, c - nw / 2); }
  s.closePath(); return s;
}

// ---------- Socket: AM5 (AMD) o LGA1700 (Intel), con placa de carga y palanca animables ----------
function buildSocket(root, kind, SX, SY, top) {
  const isAM5 = kind !== 'LGA1700';
  const cpu = isAM5 ? CPU_SKINS.AMD : CPU_SKINS.Intel;
  const steel = M('sockSteel', 0xa3a8b0, { metalness: 0.8, roughness: 0.32 });
  const steelD = M('sockSteelD', 0x6f747c, { metalness: 0.7, roughness: 0.4 });
  const body = M('sockBody', 0x1d1c1a, { roughness: 0.75 });
  const fw = isAM5 ? 6.0 : 5.6, fh = isAM5 ? 6.0 : 6.6;
  const bw = isAM5 ? 4.4 : 4.8, bh = isAM5 ? 4.4 : 4.0;
  const g = new THREE.Group(); g.name = 'socket_' + kind; root.add(g);
  frame(g, fw, fh, bw + 0.3, bh + 0.3, 0.16, steelD, SX, SY, top + 0.08, 'socket_stiffener');
  box(g, bw, bh, 0.33, body, SX, SY, top + 0.165, 'socket_body');
  planeTex(g, padGridTex(isAM5 ? 42 : 44, isAM5 ? 42 : 37, 0.26, '#1d1c1a', '#c9a24a'), bw - 0.3, bh - 0.3, SX, SY, top + 0.333, false, 'socket_contacts', 0.4);
  for (const s of [-1, 1]) box(g, 0.1, 0.26, 0.07, body, SX + s * (cpu.w / 2 - 0.06), SY + cpu.ny, top + 0.36, 'socket_key');
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    cyl(g, 0.24, 0.1, steel, SX + sx * (fw / 2 - 0.35), SY + sy * (fh / 2 - 0.35), top + 0.21, 'socket_screw');
    cyl(g, 0.1, 0.11, steelD, SX + sx * (fw / 2 - 0.35), SY + sy * (fh / 2 - 0.35), top + 0.215);
  }
  const tri = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.05, 3), M('gold', 0xc9a24a, { metalness: 0.9, roughness: 0.3 }));
  tri.rotation.x = Math.PI / 2; tri.position.set(SX - fw / 2 + 0.35, SY - fh / 2 + 0.9, top + 0.19); g.add(tri);
  // placa de carga (pivota en el borde trasero)
  const pw = isAM5 ? 4.8 : 5.0, ph = isAM5 ? 4.8 : 4.4, ww = isAM5 ? 3.6 : 3.8, wh = isAM5 ? 3.6 : 3.66;
  const plate = new THREE.Group(); plate.name = 'socket_load_plate'; plate.position.set(SX, SY + ph / 2, top + 0.49); g.add(plate);
  frame(plate, pw, ph, ww, wh, 0.06, steel, 0, -ph / 2, 0, 'load_plate_frame');
  box(plate, 1.4, 0.35, 0.06, steel, 0, -ph - 0.15, 0, 'load_plate_tongue');
  for (const sx of [-1, 1]) box(plate, 0.6, 0.18, 0.08, steelD, sx * (pw / 2 - 0.5), -ph / 2 + sx * 0, 0.04);
  cylX(g, 0.09, pw * 0.7, steelD, SX, SY + ph / 2, top + 0.49, 'load_plate_hinge');
  // palanca de retencion (AM5 a la derecha, LGA1700 a la izquierda)
  const side = isAM5 ? 1 : -1, L = fh - 0.5;
  const lever = new THREE.Group(); lever.name = 'socket_lever';
  lever.position.set(SX + side * (fw / 2 + 0.2), SY + fh / 2 - 0.3, top + 0.35); g.add(lever);
  box(lever, 0.14, L, 0.14, steel, 0, -L / 2, 0, 'lever_rod');
  box(lever, 0.6, 0.14, 0.14, steel, -side * 0.3, -L, 0, 'lever_hook');
  box(lever, 0.3, 0.7, 0.22, M('leverGrip', 0x2a2b30, { roughness: 0.6 }), 0, -L + 0.4, 0, 'lever_grip');
  box(g, 0.5, 0.5, 0.4, steelD, SX + side * (fw / 2 + 0.2), SY + fh / 2 - 0.3, top + 0.2, 'lever_bracket');
  g.userData.kind = kind;
}

// ---------- Detalle de la placa: VRM, condensadores, puertos traseros, cabezales, serigrafia, SMD ----------
function addBoardDetails(root, o) {
  const { isAsus, accM, heatM, top, SX, SY } = o;
  const blk = M('blk', 0x0c0c0e, { roughness: 0.8 });
  const steel = M('steelP', 0xb4b8bf, { metalness: 0.8, roughness: 0.3 });
  const chokeM = M('choke', 0x3a3c41, { metalness: 0.3, roughness: 0.6 });
  const capM = M('cap', 0x2b2d33, { metalness: 0.5, roughness: 0.4 });
  const capTop = M('captop', 0xc8ccd2, { metalness: 0.8, roughness: 0.3 });
  const white = M('wh', 0xece8da, { roughness: 0.7 });
  const pinM = M('gold', 0xc9a24a, { metalness: 0.9, roughness: 0.3 });
  const groove = M('groove', 0x050506, { roughness: 0.9 });
  const silk = '#c9ccd2';
  const silkL = (t, x, y, w = 1.4, rot = 0) => label(root, t, null, w, w * 0.22, x, y, top + 0.012, silk, null, rot);

  // VRM: bobinas (chokes) junto al socket
  for (let i = 0; i < 9; i++) { const y = 4.6 + i * 0.85; box(root, 0.62, 0.62, 0.55, chokeM, -5.0, y, top + 0.275, 'choke_l' + i); box(root, 0.34, 0.2, 0.01, M('chokeMark', 0x7a7d84), -5.0, y, top + 0.556); }
  for (let i = 0; i < 9; i++) { const x = -4.0 + i * 0.75; box(root, 0.52, 0.52, 0.5, chokeM, x, 12.1, top + 0.25, 'choke_t' + i); }
  // condensadores solidos
  const capAt = (x, y, r = 0.17, h = 0.6) => { cyl(root, r, h, capM, x, y, top + h / 2); cyl(root, r * 0.98, 0.02, capTop, x, y, top + h + 0.01); };
  for (let i = 0; i < 5; i++) capAt(-1.2 + i * 0.45, 14.85);
  for (let i = 0; i < 4; i++) capAt(10.0, 1.0 + i * 0.8);
  // condensadores de audio y linea de aislamiento
  const audioCap = isAsus ? M('acapA', 0xd9b23b, { metalness: 0.5, roughness: 0.35 }) : M('acapM', 0xc42a2f, { metalness: 0.5, roughness: 0.35 });
  for (let i = 0; i < 5; i++) { cyl(root, 0.22, 0.8, audioCap, -11.6 + i * 0.6, -11.4, top + 0.4, 'audio_cap' + i); cyl(root, 0.21, 0.02, capTop, -11.6 + i * 0.6, -11.4, top + 0.81); }
  const isoM = M(isAsus ? 'isoA' : 'isoM', isAsus ? 0xf2b31d : 0xe0262d, { emissive: isAsus ? 0x3a2a00 : 0x3a0000 });
  box(root, 0.06, 4.4, 0.01, isoM, -8.3, -12.9, top + 0.01); box(root, 3.9, 0.06, 0.01, isoM, -10.25, -10.7, top + 0.01);
  silkL('AUDIO', -10.4, -10.95, 1.2);

  // Puertos traseros (cara -X del panel de E/S)
  const io = (y, z, w, h, inner, name) => {
    box(root, 0.6, w, h, steel, -12.25, y, top + z, name);
    box(root, 0.04, w * 0.82, h * 0.7, blk, -12.56, y, top + z);
    if (inner) box(root, 0.06, w * 0.62, h * 0.22, inner, -12.57, y, top + z - h * 0.1);
  };
  const usb2 = M('usb2', 0x151515), usb3 = M('usb3', 0x1f5fd1, { roughness: 0.4 }), usb32 = M('usb32', 0xc8202a, { roughness: 0.4 }), usbT = M('usbT', 0x19a7a0, { roughness: 0.4 });
  io(14.9, 0.55, 1.35, 0.6, usb2, 'io_usb2_a'); io(14.9, 1.25, 1.35, 0.6, usb2, 'io_usb2_b');
  io(13.3, 0.55, 1.5, 0.55, blk, 'io_hdmi'); io(13.3, 1.3, 1.6, 0.6, blk, 'io_displayport');
  io(11.7, 0.55, 1.35, 0.6, usb3, 'io_usb3_a'); io(11.7, 1.25, 1.35, 0.6, usb3, 'io_usb3_b'); io(11.7, 1.95, 1.35, 0.6, usb3, 'io_usb3_c');
  io(9.9, 0.55, 1.35, 0.6, usb32, 'io_usb32_a'); io(9.9, 1.25, 1.35, 0.6, usb32, 'io_usb32_b');
  box(root, 0.7, 1.6, 1.25, steel, -12.25, 9.9, top + 2.15, 'io_rj45');
  box(root, 0.04, 1.1, 0.85, blk, -12.62, 9.9, top + 2.1);
  box(root, 0.05, 0.25, 0.12, M('ledG', 0x2fe36a, { emissive: 0x2fe36a, emissiveIntensity: 0.8 }), -12.62, 9.4, top + 2.65);
  box(root, 0.05, 0.25, 0.12, M('ledO', 0xff9a1f, { emissive: 0xff9a1f, emissiveIntensity: 0.8 }), -12.62, 10.4, top + 2.65);
  box(root, 0.6, 0.9, 0.32, steel, -12.25, 8.3, top + 1.95, 'io_usb_c'); box(root, 0.04, 0.72, 0.18, blk, -12.56, 8.3, top + 1.95);
  io(8.3, 0.55, 1.35, 0.6, usbT, 'io_usb32_c'); io(8.3, 1.25, 1.35, 0.6, usbT, 'io_usb32_d');
  const jack = ['#7cc242', '#e86aa8', '#3d8fd6', '#f39a2b', '#151515', '#9a9da3'];
  [[7.0, 0.6], [7.0, 1.35], [7.0, 2.1], [6.35, 0.6], [6.35, 1.35], [6.35, 2.1]].forEach(([y, z], i) => {
    cylX(root, 0.3, 0.4, steel, -12.32, y, top + z, 'io_audio_' + i);
    cylX(root, 0.26, 0.06, M('jack' + i, jack[i], { roughness: 0.5 }), -12.54, y, top + z);
    cylX(root, 0.11, 0.08, blk, -12.56, y, top + z);
  });

  // Ranuras RAM: canal, segundo seguro y serigrafia
  for (let i = 0; i < 4; i++) {
    const x = 4.3 + i * 1.2;
    box(root, 0.22, 12.9, 0.02, groove, x, SY, top + 0.905);
    box(root, 0.75, 0.6, 1.1, white, x, SY - 7.1, top + 0.55, 'ram_latch_b' + i);
    silkL(`DIMM_${'AABB'[i]}${i % 2 + 1}`, x, 0.45, 1.2, Math.PI / 2);
  }
  // PCIe: ranura de contactos y seguro
  [[-1.0, 8.9, -2.6, true], [-5.4, 2.4, -6.1, false], [-8.6, 8.9, -2.6, true], [-12.6, 2.4, -6.1, false]].forEach(([y, len, x, big], i) => {
    const zt = top + 1.1 + (i === 0 ? 0.13 : 0);
    box(root, len - 0.5, 0.22, 0.02, groove, x + 0.1, y, zt + 0.005);
    box(root, len - 0.8, 0.05, 0.022, pinM, x + 0.1, y, zt + 0.007);
    if (big) box(root, 0.5, 1.0, 1.25, isAsus ? white : blk, x + len / 2 + 0.25, y, top + 0.62, 'pcie_latch_' + i);
    silkL(big ? `PCIEX16_${i ? 2 : 1}` : `PCIEX1_${i > 1 ? 2 : 1}`, x, y + 0.75, 1.5);
  });
  // M.2: tornillo y segunda ranura con disipador
  cyl(root, 0.18, 0.12, steel, SX + 3.9, 2.9, top + 0.5, 'm2_screw');
  box(root, 7.2, 1.6, 0.4, isAsus ? heatM : M('m2b', 0xa6aab2, { metalness: 0.7, roughness: 0.3 }), -0.3, -3.2, top + 0.2, 'm2_2_heatsink');
  box(root, 7.2, 0.12, 0.42, accM, -0.3, -2.5, top + 0.21);
  for (let k = 0; k < 6; k++) box(root, 0.06, 1.2, 0.02, M('m2line', isAsus ? 0x3a3d45 : 0x7c8088), -2.6 + k * 0.45, -3.25, top + 0.405);
  label(root, 'M.2_2', null, 1.3, 0.38, 2.4, -3.25, top + 0.41, isAsus ? '#d0d3da' : '#1a1a1e');
  cyl(root, 0.18, 0.12, steel, 3.55, -3.2, top + 0.45, 'm2_2_screw');
  // Chips: Super I/O y BIOS
  box(root, 1.1, 1.1, 0.12, M('ic', 0x16171a, { roughness: 0.5 }), -1.0, -11.0, top + 0.06, 'super_io');
  label(root, 'SIO', 'NCT', 0.8, 0.45, -1.0, -11.0, top + 0.125, '#8a8d94');
  for (let k = 0; k < 10; k++) for (const s of [-1, 1]) { box(root, 0.04, 0.12, 0.03, steel, -1.45 + k * 0.1, -11.0 + s * 0.6, top + 0.02); box(root, 0.12, 0.04, 0.03, steel, -1.0 + s * 0.6, -11.45 + k * 0.1, top + 0.02); }
  box(root, 0.8, 0.8, 0.35, blk, 9.6, -12.0, top + 0.17, 'bios_chip'); silkL('BIOS', 9.6, -12.75, 1.0);
  // Cabezales
  const header = (x, y, w, h, m, name, txt, lx, ly, rot = 0) => {
    box(root, w, h, 0.6, m, x, y, top + 0.3, name);
    box(root, w * 0.8, h * 0.6, 0.02, groove, x, y, top + 0.605);
    if (txt) silkL(txt, lx ?? x, ly ?? y - 0.55, 1.4, rot);
  };
  header(2.4, 14.85, 1.0, 0.5, white, 'hdr_cpu_fan', 'CPU_FAN', 2.4, 14.3);
  header(11.4, 13.8, 0.5, 1.0, white, 'hdr_sys_fan', 'SYS_FAN1', 10.6, 13.8, Math.PI / 2);
  header(11.4, 12.2, 0.5, 1.0, white, 'hdr_aio', 'AIO_PUMP', 10.6, 12.2, Math.PI / 2);
  header(11.6, -2.6, 0.9, 2.6, M('usb3h', 0x1f5fd1, { roughness: 0.5 }), 'hdr_usb3', 'U32G1', 10.7, -2.6, Math.PI / 2);
  header(-1.6, -14.2, 1.3, 0.6, blk, 'hdr_usb2_1', 'USB_1', -1.6, -13.55);
  header(-3.4, -14.2, 1.3, 0.6, blk, 'hdr_usb2_2', 'USB_2', -3.4, -13.55);
  header(6.4, -14.2, 0.9, 0.5, white, 'hdr_argb', 'ARGB', 6.4, -13.6);
  silkL('F_PANEL', 3.0, -12.95); silkL('SATA6G', 9.6, -7.9, 1.6, Math.PI / 2); silkL('ATX_PWR', 10.0, 4.7, 1.4, Math.PI / 2);
  // jumper CLR_CMOS
  for (const dx of [0, 0.25]) box(root, 0.07, 0.07, 0.5, pinM, 9.7 + dx, -3.8, top + 0.25);
  silkL('CLR_CMOS', 9.85, -4.3, 1.3);
  // LEDs de diagnostico
  [['CPU', 0xff3030], ['DRAM', 0xffc21f], ['VGA', 0xf2f2f2], ['BOOT', 0x30e060]].forEach(([t, c], i) => {
    box(root, 0.22, 0.14, 0.1, M('dbg' + t, c, { emissive: c, emissiveIntensity: 0.9 }), 8.8, 12.0 - i * 0.5, top + 0.05, 'led_' + t);
    label(root, t, null, 0.7, 0.2, 9.5, 12.0 - i * 0.5, top + 0.012, silk);
  });
  // anillos de montaje
  [[-11.3, 14], [11.3, 14], [-11.3, -14], [11.3, -14], [-11.3, -2], [11.3, -2], [0, 1.5]].forEach(([x, y]) => cyl(root, 0.55, 0.01, M('ring', 0xb9bcc2, { metalness: 0.8, roughness: 0.35 }), x, y, top + 0.004));
  // Componentes SMD (instanciados para no cargar el render)
  const N = 1300, inst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.07, 0.045), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.3 }), N);
  inst.name = 'smd_components';
  const r = rng(isAsus ? 21 : 37), d = new THREE.Object3D(), col = new THREE.Color();
  const pal = [0x1a1a1a, 0x8c6a3a, 0x3a3a3a, 0x9c9ea4, 0x6b4f2a];
  for (let i = 0; i < N; i++) {
    let x, y;
    if (i < 350) { const a = r() * Math.PI * 2, rad = 3.4 + r() * 0.6; x = SX + Math.cos(a) * rad; y = SY + Math.sin(a) * rad * 1.05; }
    else { x = (r() - 0.5) * 23.4; y = (r() - 0.5) * 29.4; }
    d.position.set(x, y, top + 0.03); d.rotation.set(0, 0, r() > 0.5 ? 0 : Math.PI / 2); d.updateMatrix();
    inst.setMatrixAt(i, d.matrix); inst.setColorAt(i, col.setHex(pal[Math.floor(r() * pal.length)]));
  }
  inst.castShadow = false; inst.receiveShadow = true; root.add(inst);
}

// ---------- Base del CPU: sustrato con muescas y contactos LGA en el reverso ----------
function cpuBase(root, s, T, color, css, isIntel) {
  extrude(root, substrateShape(s.w, s.h, s.ny, 0.3, 0.14), T, mat(color, { roughness: 0.55, metalness: 0.1 }), 0, 0, 0, 'substrate');
  const p = planeTex(root, padGridTex(Math.round(s.w * 10.5), Math.round(s.h * 10.5), 0.3, css, '#d6b25a', true), s.w - 0.35, s.h - 0.35, 0, 0, -0.003, false, 'contacts_bottom', 0.35);
  p.rotation.y = Math.PI; p.material.metalness = 0.45;
  box(root, s.w - 0.02, s.h - 0.02, 0.012, M('subEdge', 0x0b0b0c, { roughness: 0.8 }), 0, 0, T * 0.5, 'substrate_core');
  if (isIntel) {
    const tri = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.06, 3), M('gold', 0xc9a24a, { metalness: 0.9, roughness: 0.3 }));
    tri.rotation.x = Math.PI / 2; tri.position.set(-s.w / 2 + 0.3, -s.h / 2 + 0.3, T + 0.03); tri.name = 'pin1_marker'; root.add(tri);
  }
}
