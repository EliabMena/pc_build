import * as THREE from 'three';
import { fan, pcbAndFinger, bracket, powerConnector, finStack, plateWithHoles, screws, textTex, mat, box, cylY, canvasTex, brushedTex } from '../M3_gpu_generic/gpu_shared_helpers.js';

// M.3 · GPU genérica (model_key: gpu_generic) · v2 con más detalle
// Respaldo visual para cualquier tarjeta sin modelo propio. No afirma marca, chip, VRAM ni rendimiento.
// Reutiliza ventilador, PCB/dedos PCIe, bracket y conector de gpu.js sin modificar NVIDIA/AMD.
//   Tamaño: 2 ranuras, 250 x 115 x 42 mm, 2 ventiladores de 90 mm. Energía: 1x 8 pines ('power_8pin_1').
//   Puertos: 3x DisplayPort + 1x HDMI.
// Detalle v2: cubierta con textura y marco en relieve, biseles de ventilador, columna central con LED,
//   panel lateral con ranuras, borde superior con ventana a heatpipes y aletas, tapa trasera con ranuras reales,
//   componentes del VRM visibles por detrás, marco del extremo, interruptor BIOS y LED de energía.

function rrInto(p, w, h, r) {
  const x = -w / 2, y = -h / 2;
  p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r);
  p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r);
  p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p;
}
function polyInto(p, pts) { pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; }
function circlePath(cx, cy, r) { const p = new THREE.Path(); p.absarc(cx, cy, r, 0, Math.PI * 2, true); return p; }
function slitPath(cx, cy, w, h, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return polyInto(new THREE.Path(), [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]));
}
function extr(p, shape, depth, m, x, y, z, name, bevel = 0.03) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 40 });
  const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.name = name; p.add(mesh); return mesh;
}
function cylX(p, r, len, m, x, y, z, name) { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 20), m); c.rotation.z = Math.PI / 2; c.position.set(x, y, z); c.name = name; p.add(c); return c; }
function cylZ2(p, r, h, m, x, y, z, name) { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), m); c.rotation.x = Math.PI / 2; c.position.set(x, y, z); c.name = name; p.add(c); return c; }
function ribs(p, xa, xb, pitch, y, z, w, h, d, m, name) {
  const n = Math.max(1, Math.floor((xb - xa) / pitch)); const im = new THREE.InstancedMesh(new THREE.BoxGeometry(w, h, d), m, n); im.name = name;
  const o = new THREE.Object3D(); for (let i = 0; i < n; i++) { o.position.set(xa + (i + 0.5) * pitch, y, z); o.updateMatrix(); im.setMatrixAt(i, o.matrix); } p.add(im); return im;
}
function plane(p, tex, w, h, x, y, z, o = {}) {
  const m = o.transparent === false ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.1 }) : new THREE.MeshBasicMaterial({ map: tex, transparent: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.rx) mesh.rotation.x = o.rx; if (o.ry) mesh.rotation.y = o.ry; if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}

// Textura de la cubierta: facetas diagonales finas + grano (también como bump)
function shroudTex() {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#30333a'; g.fillRect(0, 0, w, h);
    for (let k = -h; k < w + h; k += 16) {
      g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 2; g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 2; g.beginPath(); g.moveTo(k + 8, 0); g.lineTo(k + 8 + h, h); g.stroke();
    }
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(255,255,255,${(Math.random() * 0.04).toFixed(3)})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 3, 1 / 3); return t;
}
function capTexGeneric() {
  return canvasTex(256, 256, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 8, w / 2, w / 2, w / 2); gr.addColorStop(0, '#3b3e44'); gr.addColorStop(1, '#1a1b1f');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
    g.strokeStyle = '#6d727a'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, w / 2, w * 0.3, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3; g.strokeStyle = '#4a4e55'; g.beginPath(); g.arc(w / 2, w / 2, w * 0.18, 0, Math.PI * 2); g.stroke();
  });
}

function buildGenericBody(body) {
  const L = 25.0, H = 11.5, D = 4.2, x0 = -9.6, x1 = x0 + L, xc = (x0 + x1) / 2;
  const R = 4.3, fx = [x0 + 6.4, x0 + 17.4], ph = H - 1.2, pyc = 1.0 + ph / 2;
  const zp = 3.55, zf = zp + 0.38 + 0.07;                                   // cara trasera de la cubierta y cara frontal (~4.0)
  const stTex = shroudTex();
  const shroud = new THREE.MeshStandardMaterial({ map: stTex, bumpMap: stTex, bumpScale: 1.2, metalness: 0.5, roughness: 0.5 });
  const trim = mat(0x8e939b, { metalness: 0.85, roughness: 0.3 });
  const satin = mat(0x3d4047, { metalness: 0.85, roughness: 0.35 });
  const dark = mat(0x17181b, { metalness: 0.6, roughness: 0.45 });
  const edge = mat(0x1a1b1e, { metalness: 0.4, roughness: 0.55 });
  const finM = mat(0x55595f, { metalness: 0.8, roughness: 0.35 });
  const cu = mat(0xb87333, { metalness: 0.95, roughness: 0.28 });
  const led = new THREE.MeshStandardMaterial({ color: 0xeaf2ff, emissive: 0xcfe0ff, emissiveIntensity: 1.4 });

  pcbAndFinger(body, { x0, pcbLen: L - 2.2, pcbH: H - 1.2, pcbColor: 0x14161a });
  finStack(body, x0 + 0.5, x1 - 0.5, 0.6, H - 0.6, 0.25, zp, 0.18, finM, 'fin_stack');

  // ---- cubierta frontal: placa con textura, marco en relieve, biseles, columna central, paneles laterales
  plateWithHoles(body, L - 0.2, ph, 0.38, 0.9, fx.map(x => ({ x: x - xc, y: 0, r: R + 0.1 })), shroud, xc, pyc, zp, 'shroud_front');
  const fr = new THREE.Shape(); rrInto(fr, L - 0.2, ph, 0.9); fr.holes.push(rrInto(new THREE.Path(), L - 1.0, ph - 0.8, 0.6));
  extr(body, fr, 0.1, satin, xc, pyc, zf - 0.03, 'shroud_frame', 0.02);
  fx.forEach((x, i) => {
    const ring = new THREE.Shape(); ring.absarc(0, 0, R + 0.42, 0, Math.PI * 2, false); ring.holes.push(circlePath(0, 0, R + 0.12));
    extr(body, ring, 0.14, satin, x, pyc, zf - 0.03, 'fan_bezel_' + i, 0.025);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(R + 0.13, 0.04, 8, 96), trim); lip.position.set(x, pyc, zf + 0.08); lip.name = 'fan_lip_' + i; body.add(lip);
  });
  extr(body, polyInto(new THREE.Shape(), [[0, -3.3], [0.55, -2.7], [0.55, 2.7], [0, 3.3], [-0.55, 2.7], [-0.55, -2.7]]), 0.12, dark, xc, pyc, zf - 0.02, 'spine', 0.025);
  box(body, 0.1, 4.2, 0.04, led, xc, pyc, zf + 0.13, 'spine_led');
  screws(body, [[xc, pyc + 2.7], [xc, pyc - 2.7]], zf + 0.15);
  const strip = (x, y, len, ang, n) => { const b = box(body, len, 0.22, 0.1, trim, x, y, zf + 0.0, n); b.rotation.z = ang; };
  strip(xc, pyc + ph / 2 - 0.55, 3.2, 0, 'trim_top_mid'); strip(xc - 1.9, pyc + ph / 2 - 1.05, 1.3, -0.75, 'trim_top_l'); strip(xc + 1.9, pyc + ph / 2 - 1.05, 1.3, 0.75, 'trim_top_r');
  strip(xc, pyc - ph / 2 + 0.55, 3.2, 0, 'trim_bot_mid'); strip(xc - 1.9, pyc - ph / 2 + 1.05, 1.3, 0.75, 'trim_bot_l'); strip(xc + 1.9, pyc - ph / 2 + 1.05, 1.3, -0.75, 'trim_bot_r');
  // panel derecho con ranuras diagonales reales (fondo negro) y costillas en el lado izquierdo
  const pw = 2.3, ph2 = ph - 1.6, px = x1 - 0.2 - 0.5 - pw / 2 + 0.2;
  const pn = new THREE.Shape(); rrInto(pn, pw, ph2, 0.35);
  for (let i = 0; i < 7; i++) pn.holes.push(slitPath(0, (i - 3) * 1.05, 0.28, 1.35, 0.7));
  box(body, pw + 0.04, ph2 + 0.04, 0.02, new THREE.MeshBasicMaterial({ color: 0x050506 }), px, pyc, zf - 0.04, 'side_vent_back');
  extr(body, pn, 0.1, satin, px, pyc, zf - 0.03, 'side_vent_panel', 0.02);
  [-9.05, -8.7, -8.35].forEach((x, i) => box(body, 0.14, ph2 - 0.8, 0.1, satin, x, pyc, zf + 0.02, 'rib_left_' + i));

  // ---- ventiladores
  const fanOpt = { ring: false, blade: 0x18191c, hub: 0x1d1e22, capTex: capTexGeneric(), collar: 0x3a3c42, capRing: 0x7d828a, speed: 5,
    bladeShape: { sweep: 0.8, wRoot: 0.75, wTip: 1.12, pitch: 0.52 } };
  fx.forEach((x, i) => fan(body, R, 9, fanOpt, x, pyc, zp + 0.08, 'fan_' + i));

  // ---- borde superior: tapas con costillas, ventana con 4 heatpipes sobre las aletas, rieles
  const yT = H - 0.15, zc = D / 2 - 0.1;
  box(body, 8.4, 0.3, 3.8, edge, x0 + 4.4, yT, zc, 'edge_top_l');
  box(body, 7.6, 0.3, 3.8, edge, x0 + 21.0, yT, zc, 'edge_top_r');
  box(body, 8.6, 0.3, 0.4, edge, x0 + 12.9, yT, 0.3, 'edge_rail_rear');
  box(body, 8.6, 0.3, 0.4, edge, x0 + 12.9, yT, 3.7, 'edge_rail_front');
  [0.95, 1.55, 2.15, 2.75].forEach((z, i) => cylX(body, 0.22, 9.8, cu, x0 + 12.9, 10.85, z, 'heatpipe_' + i));
  ribs(body, x0 + 2.2, x0 + 4.4, 0.44, H + 0.03, zc, 0.14, 0.07, 2.8, trim, 'ribs_top_l');
  ribs(body, x0 + 17.5, x0 + 19.2, 0.44, H + 0.03, zc, 0.14, 0.07, 2.8, trim, 'ribs_top_r1');
  ribs(body, x0 + 22.5, x0 + 24.6, 0.44, H + 0.03, zc, 0.14, 0.07, 2.8, trim, 'ribs_top_r2');
  box(body, 5.0, 0.04, 0.12, led, x0 + 12.9, H + 0.02, 3.7, 'top_led_bar');
  box(body, 0.9, 0.08, 0.5, dark, x0 + 1.2, H + 0.04, 3.0, 'bios_switch'); box(body, 0.3, 0.1, 0.3, trim, x0 + 1.05, H + 0.1, 3.0, 'bios_slider');
  box(body, 0.2, 0.06, 0.2, new THREE.MeshStandardMaterial({ color: 0x35e07a, emissive: 0x20c060, emissiveIntensity: 1.1 }), x1 - 4.2 - 1.55, H + 0.04, zc, 'pwr_led');
  plane(body, textTex('PCIe x16 GRAPHICS', 8, 0.6, { fg: '#9aa0a8', spacing: 6 }), 3.6, 0.3, x0 + 6.2, H + 0.012, zc - 0.5, { rx: -Math.PI / 2, name: 'edge_label' });
  powerConnector(body, '8pin', x1 - 4.2, H, zc, 'power_8pin_1');

  // ---- extremo abierto: marco y bastidor lateral
  box(body, 0.25, 0.3, 3.3, satin, x1 - 0.125, H - 0.45, 1.9, 'end_top'); box(body, 0.25, 0.3, 3.3, satin, x1 - 0.125, 0.75, 1.9, 'end_bottom');
  box(body, 0.25, 10.2, 0.2, satin, x1 - 0.125, 5.9, 3.45, 'end_front'); box(body, 0.25, 10.2, 0.2, satin, x1 - 0.125, 5.9, 0.35, 'end_rear');
  box(body, 0.3, H - 1.2, D - 0.4, edge, x0 + 0.15, H / 2 + 0.5, D / 2 - 0.1, 'edge_io');
  box(body, L - 0.6, 0.25, 0.8, dark, xc, 0.88, 3.65, 'bottom_lip');

  // ---- backplate: placa con ranuras y ventana reales, banda en relieve, componentes del VRM visibles
  const bx = xc, by = H / 2 + 0.4;
  const bt = brushedTex('#2c2e33'); bt.wrapS = bt.wrapT = THREE.RepeatWrapping; bt.repeat.set(1 / 24.7, 1 / 10.7);
  const bpM = new THREE.MeshStandardMaterial({ map: bt, metalness: 0.7, roughness: 0.4 });
  const bps = new THREE.Shape(); rrInto(bps, L - 0.3, H - 0.8, 0.5);
  for (let i = 0; i < 6; i++) bps.holes.push(slitPath(-0.6 + i * 0.95, 0, 0.32, 5.4, 0.45));
  bps.holes.push(polyInto(new THREE.Path(), [[6.2, -3.6], [11.2, -3.6], [11.2, 3.4], [8.6, 3.4]]));
  extr(body, bps, 0.14, bpM, bx, by, -0.34, 'backplate', 0.012);
  const bandM = new THREE.MeshStandardMaterial({ color: 0x41444b, metalness: 0.8, roughness: 0.32 });
  extr(body, polyInto(new THREE.Shape(), [[-11.8, -4.9], [-4.2, -4.9], [-2.4, 4.9], [-11.8, 4.9]]), 0.05, bandM, bx, by, -0.39, 'backplate_band', 0.008);
  [[-11.2, -4.3], [-4.9, -4.3], [-11.2, 4.3], [-3.2, 4.3]].forEach(([dx, dy], i) => { cylZ2(body, 0.14, 0.05, mat(0x1b1c1f, { metalness: 0.9, roughness: 0.3 }), bx + dx, by + dy, -0.44, 'band_screw_' + i); });
  // componentes del lado trasero del PCB (se ven por la ventana)
  const choke = mat(0x131417, { metalness: 0.5, roughness: 0.5 }), capM = mat(0xbfc3c9, { metalness: 0.8, roughness: 0.3 }), mosf = mat(0x1f2024, { roughness: 0.6 });
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
    const x = x0 + 19.5 + c * 0.7 + r * 0.15, y = 3.7 + r * 1.35;
    if (r % 2 === 0) box(body, 0.5, 0.5, 0.1, choke, x, y, -0.13, `vrm_choke_${r}_${c}`);
    else cylZ2(body, 0.2, 0.1, capM, x, y, -0.13, `vrm_cap_${r}_${c}`);
  }
  for (let i = 0; i < 8; i++) box(body, 0.34, 0.2, 0.06, mosf, x0 + 19.2 + i * 0.55, 9.0, -0.12, 'vrm_fet_' + i);
  box(body, 1.8, 1.8, 0.06, mat(0x2a2c30, { metalness: 0.5 }), x0 + 12.0, 6.1, -0.12, 'gpu_die_backside');
  screws(body, [[x0 + 0.8, H - 0.9], [x0 + 0.8, 1.3], [x0 + 11.6, H - 0.9], [x0 + 11.6, 1.3], [x1 - 0.8, H - 0.9], [x1 - 0.8, 1.3]], -0.4, 1);
  // etiqueta trasera sin marca
  plane(body, canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#eceef0'; g.fillRect(0, 0, w, h); g.fillStyle = '#222';
    g.font = 'bold 34px Arial'; g.fillText('GRAPHICS CARD', 24, 52);
    g.font = '26px Arial'; g.fillText('P/N: GEN-0000-000', 24, 100); g.fillText('S/N: 000000000000', 24, 140);
    for (let i = 0; i < 60; i++) { const bw = 2 + (i * 7 % 5); g.fillRect(24 + i * 7.2, 170, bw, 56); }
  }), 3.6, 1.8, x0 + 5.6, H / 2 + 0.4, -0.42, { ry: Math.PI, transparent: false, name: 'back_label' });
  bracket(body, { D: 4.2, bracketH: 12.0, ports: ['HDMI', 'DP', 'DP', 'DP'] });
  return { L, H, D, x0, x1, slots: 2, model: 'GPU genérica (respaldo)', ports: '3x DisplayPort, 1x HDMI', power: '1x 8 pines' };
}

export function buildGPUGeneric() {
  const root = new THREE.Group(); root.name = 'gpu_generic';
  const body = new THREE.Group(); body.name = 'gpu_body'; body.rotation.x = Math.PI / 2; root.add(body);
  const r = buildGenericBody(body);
  root.userData = {
    model_key: 'gpu_generic', brand: 'GEN', model: r.model,
    length_mm: Math.round(r.L * 10), height_mm: Math.round(r.H * 10), thickness_mm: Math.round(r.D * 10), slots: r.slots,
    ports: r.ports, power: r.power, cable_profile: 'PCIE_8PIN', cx: (r.x0 + r.x1) / 2, cy: r.H / 2, cz: r.D / 2,
    detail: 'v2: cubierta texturizada, marco y biseles, columna central con LED, panel con ranuras, ventana con 4 heatpipes, tapa trasera con ranuras y VRM visible',
  };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const rotors = []; root.traverse(o => { if (o.name === 'fan_rotor') rotors.push(o); }); root.userData.rotors = rotors;
  return root;
}
