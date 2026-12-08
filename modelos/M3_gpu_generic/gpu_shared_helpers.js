import * as THREE from 'three';

// ===================== GPU (NVIDIA y AMD) =====================
// Unidades: centimetros. Se construye en un "marco de presentacion":
//   X = largo de la tarjeta (bracket en el lado -X), Y = alto (conector PCIe en y=0),
//   Z = grosor (ventiladores mirando +Z, backplate en -Z).
// El grupo 'gpu_body' se rota +90 grados en X para montarla en la placa:
//   ventiladores hacia abajo (-Y de la placa) y la tarjeta saliendo hacia +Z.
// Rasgos inspirados en fotos de referencia (RTX 4090 Founders Edition y Radeon RX 7900 XTX de referencia).
// No son copias exactas: medidas reales aproximadas, detalles simplificados.

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.25, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cylZ(p, r, h, m, x, y, z, n = '', seg = 40) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); mesh.rotation.x = Math.PI / 2; mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cylY(p, r, h, m, x, y, z, n = '') {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function plane(p, tex, w, h, x, y, z, o = {}) {
  const m = o.lit ? new THREE.MeshStandardMaterial({ map: tex, transparent: !!o.transparent, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0.2 })
                  : new THREE.MeshBasicMaterial({ map: tex, transparent: o.transparent !== false, toneMapped: !o.glow });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.rx) mesh.rotation.x = o.rx; if (o.ry) mesh.rotation.y = o.ry; if (o.rz) mesh.rotation.z = o.rz;
  if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}
function textTex(text, w, h, { fg = '#ffffff', bg = null, weight = 'bold', italic = false, glow = null, size = 0.62, font = 'Arial', spacing = 0 } = {}) {
  const W = 1024, H = Math.max(32, Math.round(1024 * h / w));
  return canvasTex(W, H, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
    g.font = `${italic ? 'italic ' : ''}${weight} ${Math.round(H * size)}px ${font}`;
    if ('letterSpacing' in g) g.letterSpacing = spacing + 'px';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (glow) { g.shadowColor = glow; g.shadowBlur = H * 0.25; }
    g.fillStyle = fg; g.fillText(text, W / 2, H / 2, W * 0.96);
    if (glow) g.fillText(text, W / 2, H / 2, W * 0.96);
  });
}
function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
// Placa (cubierta) con huecos circulares (ventiladores) o rectangulares (ventanas de aletas)
function plateWithHoles(p, w, h, depth, r, holes, m, x, y, z, name) {
  const s = roundedRect(w, h, r);
  holes.forEach(hh => {
    const ph = new THREE.Path();
    if (hh.r) ph.absarc(hh.x, hh.y, hh.r, 0, Math.PI * 2, true);
    else { ph.moveTo(hh.x0, hh.y0); ph.lineTo(hh.x0, hh.y1); ph.lineTo(hh.x1, hh.y1); ph.lineTo(hh.x1, hh.y0); ph.lineTo(hh.x0, hh.y0); }
    s.holes.push(ph);
  });
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 2, curveSegments: 56 });
  const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.name = name; p.add(mesh); return mesh;
}
// Bloque de aletas: laminas verticales (plano YZ) repetidas a lo largo de X
function finStack(p, x0, x1, y0, y1, z0, z1, pitch, m, name) {
  const n = Math.floor((x1 - x0) / pitch);
  const geo = new THREE.BoxGeometry(0.045, y1 - y0, z1 - z0);
  const im = new THREE.InstancedMesh(geo, m, n); im.name = name;
  const d = new THREE.Object3D();
  for (let i = 0; i < n; i++) { d.position.set(x0 + (i + 0.5) * pitch, (y0 + y1) / 2, (z0 + z1) / 2); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }
  p.add(im); return im;
}
// Ventilador v5: aspas torcidas (paso helicoidal) generadas como superficie con grosor,
// borde de ataque curvo, puntas anchas que se solapan, cubo abombado con logo,
// marco con 3 brazos traseros y motor. Opcional: anillo que une las puntas (estilo FE).
function bladeGeometry(ri, ro, n, o) {
  const NR = 14, NU = 10, step = 2 * Math.PI / n;
  const sweep = o.sweep ?? 0.75, wRoot = step * (o.wRoot ?? 0.78), wTip = step * (o.wTip ?? 1.12), pitch = o.pitch ?? 0.55, th = o.thick ?? 0.045;
  const pos = [], idx = [];
  const P = (r01, u, side) => {
    const r = ri + (ro - ri) * r01;
    const w = wRoot + (wTip - wRoot) * Math.pow(r01, 0.8);
    const a0 = sweep * Math.pow(r01, 1.6);                 // barrido hacia atras
    const a = a0 + u * w;
    let z = (0.5 - u) * pitch * (1 - 0.35 * r01);          // torsion: angulo mayor en la raiz
    z += Math.sin(u * Math.PI) * 0.06;                     // curvatura (camber)
    // borde de salida con muesca en la punta (rasgo AMD) o recto
    let rr = r;
    if (o.notch && r01 > 0.85) rr = r - Math.max(0, (u - 0.55)) * 0.35 * (r01 - 0.85) / 0.15;
    return [rr * Math.cos(a), rr * Math.sin(a), z + side * th / 2];
  };
  for (const side of [1, -1]) for (let i = 0; i <= NR; i++) for (let j = 0; j <= NU; j++) pos.push(...P(i / NR, j / NU, side));
  const S = (NR + 1) * (NU + 1), V = (s, i, j) => s * S + i * (NU + 1) + j;
  for (let i = 0; i < NR; i++) for (let j = 0; j < NU; j++) {
    idx.push(V(0, i, j), V(0, i + 1, j), V(0, i, j + 1), V(0, i + 1, j), V(0, i + 1, j + 1), V(0, i, j + 1));
    idx.push(V(1, i, j), V(1, i, j + 1), V(1, i + 1, j), V(1, i + 1, j), V(1, i, j + 1), V(1, i + 1, j + 1));
  }
  // cantos (grosor)
  for (let i = 0; i < NR; i++) for (const j of [0, NU]) idx.push(V(0, i, j), V(1, i, j), V(0, i + 1, j), V(1, i, j), V(1, i + 1, j), V(0, i + 1, j));
  for (let j = 0; j < NU; j++) idx.push(V(0, NR, j), V(1, NR, j), V(0, NR, j + 1), V(1, NR, j), V(1, NR, j + 1), V(0, NR, j + 1));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function fan(p, R, n, o, x, y, z, name) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.name = name; p.add(g);
  const frameM = mat(o.strut ?? 0x15161a, { roughness: 0.6, metalness: 0.3 });
  // brazos traseros curvos del marco + motor
  for (let i = 0; i < 3; i++) {
    const s = box(g, R * 0.95, 0.22, 0.16, frameM, 0, 0, -0.5); s.geometry.translate(R * 0.475, 0, 0); s.rotation.z = i * 2 * Math.PI / 3 + 0.5;
  }
  cylZ(g, R * 0.31, 0.3, frameM, 0, 0, -0.45, 'motor', 48);
  // canal interior del marco (pared del hueco) con un leve labio
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.03, R * 1.03, 0.7, 96, 1, true), mat(o.wall ?? 0x0e0f12, { roughness: 0.8, side: THREE.BackSide }));
  wall.rotation.x = Math.PI / 2; wall.position.z = -0.2; g.add(wall);
  const rotor = new THREE.Group(); rotor.name = 'fan_rotor'; rotor.userData.speed = o.speed ?? 5; g.add(rotor);
  const ri = R * 0.29, ro = R * (o.ring ? 0.965 : 0.97);
  const bgeo = bladeGeometry(ri * 0.96, ro, n, o.bladeShape || {});
  const bladeM = new THREE.MeshPhysicalMaterial({ color: o.blade ?? 0x1a1b1f, roughness: o.bladeRough ?? 0.38, metalness: 0.1, clearcoat: 0.4, clearcoatRoughness: 0.35, side: THREE.DoubleSide });
  for (let i = 0; i < n; i++) { const b = new THREE.Mesh(bgeo, bladeM); b.rotation.z = i * 2 * Math.PI / n; b.name = 'blade_' + i; rotor.add(b); }
  if (o.ring) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.985, R * 0.985, 0.5, 120, 1, true), bladeM); band.rotation.x = Math.PI / 2; rotor.add(band);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(R * 0.985, 0.05, 8, 120), bladeM); lip.position.z = 0.25; rotor.add(lip);
  }
  // cubo: cilindro + cupula baja + tapa con logo + aro brillante
  cylZ(rotor, ri, 0.5, mat(o.hub ?? 0x1c1d21, { roughness: 0.45 }), 0, 0, -0.02, 'hub', 64);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(ri, 48, 12, 0, Math.PI * 2, 0, 0.42), mat(o.hub ?? 0x1c1d21, { roughness: 0.35, metalness: 0.3 }));
  dome.rotation.x = Math.PI / 2; dome.position.z = 0.23 - ri * Math.cos(0.42); rotor.add(dome);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(ri * 0.86, 64), new THREE.MeshStandardMaterial({ map: o.capTex, roughness: 0.35, metalness: 0.35 }));
  cap.position.z = 0.245; cap.name = 'hub_cap'; rotor.add(cap);
  const capRing = new THREE.Mesh(new THREE.TorusGeometry(ri * 0.9, 0.035, 8, 64), mat(o.capRing ?? 0x8b9098, { metalness: 0.9, roughness: 0.25 })); capRing.position.z = 0.24; rotor.add(capRing);
  // collar fijo del marco
  const collar = new THREE.Mesh(new THREE.TorusGeometry(R * 1.045, 0.08, 10, 120), mat(o.collar ?? 0x2a2c31, { metalness: 0.75, roughness: 0.28 })); collar.position.z = 0.12; g.add(collar);
  return g;
}

function capTexNvidia() {
  return canvasTex(256, 256, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 10, w / 2, w / 2, w / 2); gr.addColorStop(0, '#3a3d43'); gr.addColorStop(1, '#16171b');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
    g.strokeStyle = '#8b9098'; g.lineWidth = 4; g.beginPath(); g.arc(w / 2, w / 2, w * 0.42, 0, Math.PI * 2); g.stroke();
  });
}
function capTexAmd() {
  return canvasTex(256, 256, (g, w) => {
    g.fillStyle = '#1b1c20'; g.fillRect(0, 0, w, w);
    g.fillStyle = '#3c3f46';
    for (let i = 0; i < 3; i++) { // tres "flechas" hundidas, como en la tapa de referencia
      g.save(); g.translate(w / 2, w / 2); g.rotate(i * 2 * Math.PI / 3);
      g.beginPath(); g.moveTo(0, -w * 0.12); g.lineTo(-w * 0.13, -w * 0.4); g.lineTo(w * 0.13, -w * 0.4); g.closePath(); g.fill(); g.restore();
    }
    g.fillStyle = '#d7d9de'; g.beginPath(); g.arc(w / 2, w / 2, w * 0.05, 0, Math.PI * 2); g.fill();
  });
}
function goldFingerTex(n) {
  return canvasTex(1024, 96, (g, w, h) => {
    g.fillStyle = '#1e2a20'; g.fillRect(0, 0, w, h);
    const p = w / n; g.fillStyle = '#d4a441';
    for (let i = 0; i < n; i++) g.fillRect(i * p + p * 0.18, h * 0.12, p * 0.64, h * 0.88);
  });
}
function pinTex(cols, rows, base = '#121214', hole = '#2a2a2e', pin = '#c9a24a') {
  return canvasTex(64 * cols, 64 * rows, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const x = c * 64 + 8, y = r * 64 + 8; g.fillStyle = hole; g.fillRect(x, y, 48, 48);
      g.fillStyle = pin; g.fillRect(x + 18, y + 18, 12, 12);
    }
  });
}
function ventTex(cols, rows, base = '#9da2aa', slot = '#141518') {
  return canvasTex(512, 1024, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = slot;
    const cw = w / cols, rh = h / rows;
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const x = c * cw + cw * 0.18, y = r * rh + rh * 0.2, ww = cw * 0.64, hh = rh * 0.6, rr = ww / 2;
      g.beginPath(); g.moveTo(x + rr, y); g.arcTo(x + ww, y, x + ww, y + hh, rr); g.arcTo(x + ww, y + hh, x, y + hh, rr); g.arcTo(x, y + hh, x, y, rr); g.arcTo(x, y, x + ww, y, rr); g.fill();
    }
  });
}

// PCB visible, dedos dorados con muesca, componentes SMD cerca del conector
function pcbAndFinger(body, o) {
  const { x0, pcbLen, pcbH, pcbColor } = o;
  box(body, pcbLen, pcbH, 0.16, mat(pcbColor, { roughness: 0.75 }), x0 + pcbLen / 2, pcbH / 2, 0, 'pcb');
  // conector PCIe x16: tramo corto (power) + muesca + tramo largo
  const fm = (n) => new THREE.MeshStandardMaterial({ map: goldFingerTex(n), roughness: 0.35, metalness: 0.6 });
  box(body, 1.1, 0.85, 0.165, [mat(0xc59a3f), mat(0xc59a3f), mat(0x1e2a20), mat(0x1e2a20), fm(11), fm(11)], -3.9, -0.42, 0, 'pcie_finger_short');
  box(body, 7.55, 0.85, 0.165, [mat(0xc59a3f), mat(0xc59a3f), mat(0x1e2a20), mat(0x1e2a20), fm(71), fm(71)], 0.68, -0.42, 0, 'pcie_finger_long');
  box(body, 0.6, 0.85, 0.16, mat(pcbColor, { roughness: 0.75 }), -4.75, -0.42, 0, 'pcie_retention_tab');
  // componentes pequenos en el borde de la PCB
  const smd = [mat(0x2b2b2e), mat(0x8a6a3a, { metalness: 0.4 }), mat(0xbfbfbf, { metalness: 0.6 })];
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    const x = x0 + 0.8 + r() * (pcbLen - 1.6); if (x > -5 && x < 5) continue;
    box(body, 0.12 + r() * 0.2, 0.08 + r() * 0.12, 0.06, smd[i % 3], x, 0.12 + r() * 0.2, 0.11, 'smd_' + i);
  }
}
// Bracket (soporte trasero) con puertos y rejilla
function bracket(body, o) {
  const { D, ports, bracketH } = o, bx = -9.8;
  const steel = mat(0xb4b8bf, { metalness: 0.85, roughness: 0.3 });
  const g = new THREE.Group(); g.name = 'io_bracket'; body.add(g);
  box(g, 0.1, bracketH, D - 0.1, steel, bx, -1.6 + bracketH / 2, D / 2 - 0.05, 'bracket_plate');
  box(g, 1.0, 0.1, D - 0.1, steel, bx + 0.5, -1.6 + bracketH, D / 2 - 0.05, 'bracket_tab');              // pestana del tornillo
  cylY(g, 0.28, 0.25, mat(0x3a3c40, { metalness: 0.8, roughness: 0.3 }), bx + 0.6, -1.6 + bracketH + 0.15, D / 2, 'bracket_screw');
  box(g, 0.1, 1.2, 0.6, steel, bx, -2.0, 0.5, 'bracket_tongue');                                        // lengueta inferior
  // rejilla de ventilacion en la zona libre del soporte
  plane(g, ventTex(3, 9), bracketH - 1.2, D - 1.9, bx - 0.06, -1.6 + bracketH / 2 + 0.3, 1.0 + (D - 1.5) / 2 + 0.25, { ry: -Math.PI / 2, rz: Math.PI / 2, transparent: false, name: 'bracket_vents' });
  const shell = mat(0xa9adb4, { metalness: 0.9, roughness: 0.25 }), black = mat(0x0b0b0d, { roughness: 0.8 });
  let y = 0.4;
  ports.forEach((p, i) => {
    const dims = { DP: [1.65, 0.55], HDMI: [1.45, 0.5], USBC: [0.85, 0.28] }[p];
    y += dims[0] / 2 + 0.25;
    box(g, 0.35, dims[0], dims[1], shell, bx - 0.12, y, 0.75, `port_${p}_${i}_shell`);
    box(g, 0.37, dims[0] - 0.12, dims[1] - 0.12, black, bx - 0.13, y, 0.75, `port_${p}_${i}`);
    box(g, 0.38, dims[0] - 0.5, 0.06, mat(0xd8dade, { metalness: 0.5 }), bx - 0.14, y, 0.75, `port_${p}_${i}_tongue`);
    plane(g, textTex(p === 'USBC' ? 'USB-C' : p, 1.2, 0.3, { fg: '#2a2c30' }), 1.1, 0.26, bx - 0.065, y, 0.75 + dims[1] / 2 + 0.22, { ry: -Math.PI / 2, rz: Math.PI / 2 });
    y += dims[0] / 2;
  });
}
// Conector de alimentacion en el borde superior (y = H)
function powerConnector(body, kind, x, H, zc, name) {
  const blk = mat(0x111113, { roughness: 0.7 });
  if (kind === '16pin') {
    box(body, 2.05, 0.75, 0.7, blk, x, H - 0.3, zc, name);
    plane(body, pinTex(6, 2), 1.85, 0.5, x, H + 0.08, zc - 0.05, { rx: -Math.PI / 2, transparent: false, name: name + '_pins' });
    plane(body, pinTex(4, 1, '#121214', '#1d1d20', '#7c6a3b'), 0.9, 0.12, x, H + 0.08, zc + 0.3, { rx: -Math.PI / 2, transparent: false });
  } else {
    box(body, 2.15, 0.8, 0.95, blk, x, H - 0.3, zc, name);
    plane(body, pinTex(4, 2), 1.95, 0.8, x, H + 0.105, zc, { rx: -Math.PI / 2, transparent: false, name: name + '_pins' });
    box(body, 0.5, 0.2, 0.25, blk, x, H + 0.15, zc + 0.5, name + '_latch');
  }
}


function screws(body, pts, z, ry = 0) {
  const m = mat(0x26272b, { metalness: 0.9, roughness: 0.3 }), sl = mat(0x0a0a0b);
  pts.forEach(([x, y], i) => { const c = cylZ(body, 0.17, 0.08, m, x, y, z, 'screw_' + i, 20); const s = box(body, 0.22, 0.04, 0.02, sl, x, y, z + (ry ? -0.05 : 0.05)); s.rotation.z = 0.6; });
}
function brushedTex(base = '#2c2e33') {
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { const y = Math.random() * h, l = 0.04 + Math.random() * 0.1; g.fillStyle = `rgba(255,255,255,${(Math.random()*0.035).toFixed(3)})`; g.fillRect(0, y, w, l * 8); }
  });
}

// ---------------- NVIDIA (inspirada en RTX 4090 Founders Edition) ----------------
function buildNvidia(body) {
  const L = 30.4, H = 13.7, D = 6.1, x0 = -9.6, x1 = x0 + L, xc = (x0 + x1) / 2;
  const silver = mat(0xb9bdc4, { metalness: 0.9, roughness: 0.28 });
  const graphite = new THREE.MeshStandardMaterial({ color: 0x9a9ea6, map: brushedTex('#2e3035'), metalness: 0.6, roughness: 0.4 });
  const finM = mat(0x5d6168, { metalness: 0.8, roughness: 0.35 });
  pcbAndFinger(body, { x0, pcbLen: 17.2, pcbH: 1.0, pcbColor: 0x15161a });
  // bloque de aletas interno (visible por la ventana flow-through y detras de los ventiladores)
  finStack(body, x0 + 0.5, x1 - 0.5, 1.0, H - 0.45, -0.05, D - 0.55, 0.2, finM, 'fin_stack');
  // marco de aluminio: bandas superior/inferior y tapas de los extremos
  box(body, L, 0.42, D - 0.15, silver, xc, H - 0.21, D / 2 - 0.15, 'frame_top');
  box(body, L, 0.42, D - 0.15, silver, xc, 0.79, D / 2 - 0.15, 'frame_bottom');
  box(body, 0.45, H - 0.6, D - 0.15, silver, x0 + 0.22, H / 2 + 0.3, D / 2 - 0.15, 'frame_end_io');
  box(body, 0.45, H - 0.6, D - 0.15, silver, x1 - 0.22, H / 2 + 0.3, D / 2 - 0.15, 'frame_end_far');
  // cubierta frontal: hueco del ventilador A (lado del bracket) + ventana de aletas al fondo
  const pw = L - 0.3, ph = H - 1.4, pyc = 1.0 + ph / 2, fAx = x0 + 8.3, R = 5.35, win = { x0: x0 + 16.0, x1: x1 - 1.0 };
  plateWithHoles(body, pw, ph, 0.35, 0.5, [{ x: fAx - xc, y: 0, r: R + 0.12 }, { x0: win.x0 - xc, x1: win.x1 - xc, y0: -ph / 2 + 0.9, y1: ph / 2 - 0.9 }],
    graphite, xc, pyc, D - 0.5, 'shroud_front');
  // marco plateado en "X": dos diagonales que separan ventilador y ventana (rasgo FE)
  const diag = (x, y, len, ang, z) => { const b = box(body, len, 0.32, 0.12, silver, x, y, z, 'frame_x'); b.rotation.z = ang; };
  diag(win.x0 - 0.9, pyc + ph * 0.28, ph * 0.62, 1.2, D - 0.05); diag(win.x0 - 0.9, pyc - ph * 0.28, ph * 0.62, -1.2, D - 0.05);
  box(body, win.x1 - win.x0 + 0.3, 0.2, 0.12, silver, (win.x0 + win.x1) / 2, pyc + ph / 2 - 0.85, D - 0.08, 'window_rim_top');
  box(body, win.x1 - win.x0 + 0.3, 0.2, 0.12, silver, (win.x0 + win.x1) / 2, pyc - ph / 2 + 0.85, D - 0.08, 'window_rim_bottom');
  const fanOpt = { ring: true, blade: 0x202126, hub: 0x26282c, capTex: capTexNvidia(), collar: 0xa3a8b0, capRing: 0xb9bdc4, speed: 4.5, bladeShape: { sweep: 0.55, wRoot: 0.85, wTip: 1.05, pitch: 0.6 } };
  fan(body, R, 11, fanOpt, fAx, pyc, D - 0.42, 'fan_front');
  // logo grabado en la cubierta frontal
  plane(body, textTex('GEFORCE RTX', 6, 0.5, { fg: '#c7cbd2', spacing: 6 }), 5.4, 0.45, (win.x0 + win.x1) / 2, pyc - ph / 2 + 0.45, D + 0.075, { name: 'front_logo' });
  // cubierta trasera (backplate): solida en el lado del bracket, ventilador B al fondo (flow-through)
  const fBx = x1 - 6.6;
  const back = plateWithHoles(body, pw, ph, 0.3, 0.5, [{ x: -(fBx - xc), y: 0, r: R + 0.12 }], graphite, -xc, pyc, 0.2, 'backplate');
  back.rotation.y = Math.PI; back.position.set(xc, pyc, -0.2);
  fan(body, R, 11, fanOpt, fBx, pyc, -0.12, 'fan_back').rotation.y = Math.PI;
  plane(body, textTex('GEFORCE RTX', 8, 0.7, { fg: '#c7cbd2', spacing: 8 }), 7.5, 0.65, x0 + 7.2, pyc, -0.58, { ry: Math.PI, name: 'back_logo' });
  box(body, 15.0, 0.12, 0.06, silver, x0 + 7.9, pyc - 2.0, -0.58, 'back_line');
  screws(body, [[x0 + 0.9, pyc + ph/2 - 0.5], [x0 + 0.9, pyc - ph/2 + 0.5], [x0 + 15.3, pyc + ph/2 - 0.5], [x0 + 15.3, pyc - ph/2 + 0.5]], -0.58, 1);
  screws(body, [[x0 + 1.0, pyc + ph/2 - 0.55], [x0 + 1.0, pyc - ph/2 + 0.55]], D - 0.08);
  // borde superior: "GEFORCE RTX" iluminado + conector 16 pines (12VHPWR)
  plane(body, textTex('GEFORCE RTX', 8, 0.9, { fg: '#ffffff', glow: '#ffffff', spacing: 10 }), 8.5, 0.95, x0 + 6.8, H + 0.012, D / 2 - 0.15, { rx: -Math.PI / 2, glow: true, name: 'edge_logo_lit' });
  powerConnector(body, '16pin', x0 + 15.2, H, D / 2 - 0.15, 'power_16pin');
  bracket(body, { D: 6.1, bracketH: 12.0, ports: ['HDMI', 'DP', 'DP', 'DP'] });
  return { L, H, D, x0, x1, slots: 3, model: 'GeForce RTX 4090 (referencia FE)', ports: '3x DisplayPort, 1x HDMI', power: '1x 16 pines (12VHPWR)' };
}

// ---------------- AMD (inspirada en Radeon RX 7900 XTX de referencia) ----------------
function buildAmd(body) {
  const L = 28.7, H = 12.3, D = 5.1, x0 = -9.6, x1 = x0 + L, xc = (x0 + x1) / 2;
  const shroud = mat(0x1b1c20, { metalness: 0.35, roughness: 0.5 });
  const edge = mat(0x121316, { metalness: 0.4, roughness: 0.45 });
  const finM = mat(0x4a4d53, { metalness: 0.8, roughness: 0.35 });
  const silver = mat(0xcfd3d9, { metalness: 0.95, roughness: 0.18 });
  pcbAndFinger(body, { x0, pcbLen: L - 0.3, pcbH: H - 0.8, pcbColor: 0x101114 });
  // aletas expuestas en la franja inferior (como en la foto) y detras de los ventiladores
  finStack(body, x0 + 0.4, x1 - 0.4, 0.45, H - 0.5, 0.2, D - 0.5, 0.16, finM, 'fin_stack');
  // heatpipes de cobre visibles en el extremo
  const cu = mat(0xb87333, { metalness: 0.95, roughness: 0.3 });
  [1.2, 2.2, 3.2].forEach((z, i) => cylY(body, 0.22, H - 2.2, cu, x1 - 0.95, H / 2 + 0.2, z, 'heatpipe_' + i));
  // cubierta: cubre desde y=2.4 hasta arriba, tres huecos de ventilador
  const R = 4.12, fx = [x0 + 5.0, x0 + 13.6, x0 + 22.2], ph = H - 2.4, pyc = 2.4 + ph / 2;
  plateWithHoles(body, L - 0.2, ph, 0.4, 0.7, fx.map(x => ({ x: x - xc, y: 0, r: R + 0.08 })), shroud, xc, pyc, D - 0.5, 'shroud_front');
  // borde superior y extremos cerrados
  box(body, L - 0.2, 0.35, D - 0.3, edge, xc, H - 0.17, D / 2 - 0.1, 'edge_top');
  box(body, 0.35, H - 0.4, D - 0.3, edge, x0 + 0.18, H / 2 + 0.2, D / 2 - 0.1, 'edge_io');
  box(body, 0.35, 2.0, D - 0.3, edge, x1 - 0.18, H - 1.4, D / 2 - 0.1, 'edge_far_top');
  // franja plateada curva (rasgo de la referencia): pasa bajo el ventilador central y sube hacia el extremo
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x0 + 7.6, 3.05, 0), new THREE.Vector3(x0 + 11.0, 2.75, 0), new THREE.Vector3(x0 + 15.8, 2.75, 0),
    new THREE.Vector3(x0 + 19.4, 3.35, 0), new THREE.Vector3(x0 + 21.6, 5.0, 0), new THREE.Vector3(x0 + 23.8, 6.3, 0), new THREE.Vector3(x1 - 0.5, 6.5, 0)]);
  const stripe = new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.075, 8, false), silver); stripe.position.z = D + 0.0; stripe.name = 'silver_stripe'; body.add(stripe);
  // panel brillante en el extremo superior
  box(body, 1.9, 3.4, 0.2, mat(0x0d0e10, { metalness: 0.7, roughness: 0.08 }), x1 - 1.35, H - 2.4, D - 0.05, 'gloss_panel');
  const fanOpt = { ring: false, blade: 0x16171a, hub: 0x1b1c20, capTex: capTexAmd(), collar: 0x34363c, capRing: 0xc9ccd2, speed: 5.5, bladeRough: 0.42, bladeShape: { sweep: 0.95, wRoot: 0.7, wTip: 1.2, pitch: 0.5, notch: true } };
  fx.forEach((x, i) => fan(body, R, 9, fanOpt, x, pyc, D - 0.42, 'fan_' + i));
  // borde superior: RADEON + tres franjas rojas + 2 conectores de 8 pines
  plane(body, textTex('RADEON', 6, 0.8, { fg: '#e6e8ec', spacing: 12 }), 5.0, 0.7, x0 + 5.5, H + 0.012, D / 2 - 0.1, { rx: -Math.PI / 2, name: 'edge_logo' });
  for (let i = 0; i < 3; i++) box(body, 0.16, 0.04, D - 0.6, mat(0xd0161f, { emissive: 0x5a0007, roughness: 0.4 }), x0 + 11.5 + i * 0.45, H + 0.02, D / 2 - 0.1, 'red_stripe_' + i);
  powerConnector(body, '8pin', x1 - 5.6, H, D / 2 - 0.1, 'power_8pin_1');
  powerConnector(body, '8pin', x1 - 3.2, H, D / 2 - 0.1, 'power_8pin_2');
  // backplate negro con ventana y logo
  box(body, L - 0.2, H - 0.6, 0.18, mat(0x16171a, { metalness: 0.6, roughness: 0.4 }), xc, H / 2 + 0.3, -0.2, 'backplate');
  box(body, 6.0, 4.2, 0.05, mat(0x0a0a0c, { roughness: 0.9 }), x1 - 5.0, H / 2 + 0.3, -0.31, 'backplate_cutout');
  plane(body, textTex('AMD RADEON', 8, 0.8, { fg: '#c9ccd2', spacing: 8 }), 7.0, 0.7, x0 + 9.0, H / 2 + 0.6, -0.31, { ry: Math.PI, name: 'back_logo' });
  for (let i = 0; i < 3; i++) box(body, 3.2, 0.08, 0.04, mat(0xd0161f, { roughness: 0.4 }), x0 + 9.0, H / 2 - 0.4 - i * 0.22, -0.31, 'back_red_' + i);
  screws(body, [[x0 + 0.8, H - 1.0], [x0 + 0.8, 1.4], [x0 + 14, H - 1.0], [x0 + 14, 1.4], [x1 - 0.9, H - 1.0], [x1 - 0.9, 1.4]], -0.32, 1);
  screws(body, [[x0 + 9.3, pyc + ph/2 - 0.5], [x0 + 17.9, pyc + ph/2 - 0.5]], D - 0.05);
  bracket(body, { D: 5.1, bracketH: 12.0, ports: ['DP', 'DP', 'HDMI', 'USBC'] });
  return { L, H, D, x0, x1, slots: 2.5, model: 'Radeon RX 7900 XTX (referencia)', ports: '2x DisplayPort, 1x HDMI, 1x USB-C', power: '2x 8 pines' };
}

export const GPU_SKINS = { NVIDIA: { model_key: 'gpu_nvidia' }, AMD: { model_key: 'gpu_amd' } };

export function buildGPU(brand = 'NVIDIA') {
  const root = new THREE.Group(); root.name = `gpu_${brand.toLowerCase()}`;
  const body = new THREE.Group(); body.name = 'gpu_body'; body.rotation.x = Math.PI / 2; root.add(body);
  const r = brand === 'AMD' ? buildAmd(body) : buildNvidia(body);
  root.userData = {
    model_key: GPU_SKINS[brand]?.model_key || 'gpu_generic', brand, model: r.model,
    length_mm: Math.round(r.L * 10), height_mm: Math.round(r.H * 10), thickness_mm: Math.round(r.D * 10), slots: r.slots,
    ports: r.ports, power: r.power, cx: (r.x0 + r.x1) / 2, cy: r.H / 2, cz: r.D / 2,
  };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const rotors = []; root.traverse(o => { if (o.name === 'fan_rotor') rotors.push(o); }); root.userData.rotors = rotors;
  return root;
}
export { bladeGeometry, canvasTex };
export { fan, pcbAndFinger, bracket, powerConnector, finStack, plateWithHoles, screws, textTex, mat, box, cylY, brushedTex }; // helpers compartidos (M.3)
