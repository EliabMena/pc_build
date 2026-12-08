import * as THREE from 'three';
import { bladeGeometry, canvasTex } from '../M3_gpu_generic/gpu_shared_helpers.js';

// M.5 · Cooler genérico (model_key: cooler_generic)
// Respaldo visual para cualquier disipador cuyo tipo (aire / líquido) no se reconoce en el catálogo.
// No afirma marca, TDP ni tipo: representa "un disipador" de perfil bajo, de flujo descendente (top-down),
// el formato más común y el que menos choca con RAM, GPU o gabinete.
// No modifica los modelos cooler_air / cooler_liquid.
//   Tamaño: 108 x 108 x 40 mm (aprox.), ventilador de 92 mm, aletas radiales de aluminio, núcleo de cobre.
//   Montaje: 4 tornillos con resorte en esquinas; mismo anclaje de CPU que los otros coolers.
// Unidades: centímetros. Marco local: origen sobre la tapa del CPU, Z sale de la placa.

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.25, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cyl(p, rT, rB, h, m, x, y, z, n = '', seg = 48) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rT, rB, h, seg), m);
  mesh.rotation.x = Math.PI / 2; mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}

const _t = {};
function capTex() { // tapa del ventilador: solo rótulo técnico neutro
  return _t.cap || (_t.cap = canvasTex(256, 256, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 10, w / 2, w / 2, w / 2);
    gr.addColorStop(0, '#2c2f35'); gr.addColorStop(1, '#16181c');
    g.fillStyle = gr; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#7d828b'; g.lineWidth = 4; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 14, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#c9ccd2'; g.textAlign = 'center'; g.font = 'bold 34px Arial'; g.fillText('CPU FAN', w / 2, w / 2 - 4);
    g.font = '22px Arial'; g.fillText('12V  0.20A', w / 2, w / 2 + 30);
  }));
}
function shroudTex() { // cubierta superior: plástico negro texturizado con rótulo neutro
  return _t.sh || (_t.sh = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#17181b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = 20 + Math.random() * 22; g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    // líneas de bisel en las esquinas
    g.strokeStyle = '#3a3d44'; g.lineWidth = 6;
    [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]].forEach(([x, y, sx, sy]) => {
      g.beginPath(); g.moveTo(x + sx * 40, y + sy * 200); g.lineTo(x + sx * 200, y + sy * 40); g.stroke();
    });
    g.fillStyle = '#8a8f98'; g.font = 'bold 34px Arial'; g.textAlign = 'center';
    g.fillText('CPU COOLER', w / 2, h - 34);
  }));
}
function contactTex() { // base: cobre pulido con sello de pasta térmica preaplicada (gris)
  return _t.ct || (_t.ct = canvasTex(256, 256, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 8, w / 2, w / 2, w / 2);
    gr.addColorStop(0, '#e0a174'); gr.addColorStop(1, '#a9643a'); g.fillStyle = gr; g.fillRect(0, 0, w, w);
    g.fillStyle = 'rgba(150,152,158,0.95)';
    for (let i = 0; i < 3; i++) g.fillRect(40, 60 + i * 52, w - 80, 34); // franjas de pasta
  }));
}

function fan92(p) {
  const g = new THREE.Group(); g.name = 'generic_fan'; p.add(g);
  const R = 4.45, ri = 1.45;
  const black = mat(0x121316, { roughness: 0.7, metalness: 0.05 });
  // marco redondo del ventilador integrado en la cubierta + rejilla de 4 brazos
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.08, R + 0.08, 1.6, 96, 1, true), mat(0x0d0e11, { roughness: 0.85, side: THREE.BackSide }));
  ring.rotation.x = Math.PI / 2; ring.position.z = -0.8; g.add(ring);
  for (let i = 0; i < 4; i++) { const s = box(g, R, 0.28, 0.22, black, 0, 0, -1.45); s.geometry.translate(R / 2, 0, 0); s.rotation.z = i * Math.PI / 2 + Math.PI / 4; }
  cyl(g, 1.6, 1.6, 0.45, black, 0, 0, -1.4, 'fan_motor');
  const rotor = new THREE.Group(); rotor.name = 'fan_rotor'; rotor.userData.speed = 7; rotor.position.z = -0.7; g.add(rotor);
  const n = 7;
  const bgeo = bladeGeometry(ri, R - 0.12, n, { sweep: 0.8, pitch: 0.75, wRoot: 0.7, wTip: 1.0, thick: 0.06 });
  const bladeM = new THREE.MeshPhysicalMaterial({ color: 0x1a1b1f, roughness: 0.45, metalness: 0.05, clearcoat: 0.3, clearcoatRoughness: 0.4, side: THREE.DoubleSide });
  for (let i = 0; i < n; i++) { const b = new THREE.Mesh(bgeo, bladeM); b.rotation.z = i * 2 * Math.PI / n; rotor.add(b); }
  cyl(rotor, ri + 0.05, ri + 0.05, 0.9, mat(0x17181c, { roughness: 0.5 }), 0, 0, 0, 'fan_hub', 64);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(ri, 64), new THREE.MeshStandardMaterial({ map: capTex(), roughness: 0.4, metalness: 0.2 }));
  cap.position.z = 0.46; rotor.add(cap);
  return g;
}

function build(root) {
  const alu = new THREE.MeshStandardMaterial({ color: 0xbfc3c9, metalness: 0.85, roughness: 0.32 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xc27a43, metalness: 0.9, roughness: 0.28 });
  const steel = mat(0x8d9199, { metalness: 0.8, roughness: 0.35 });
  const black = mat(0x141518, { roughness: 0.65, metalness: 0.1 });

  // base de cobre (contacto) + núcleo cilíndrico de cobre
  box(root, 3.8, 3.8, 0.35, copper, 0, 0, 0.18, 'copper_base');
  texPlaneBottom(root);
  cyl(root, 1.7, 1.9, 2.6, copper, 0, 0, 1.65, 'copper_core', 48);

  // aletas radiales de aluminio (InstancedMesh), con perfil curvo y alturas que bajan hacia las esquinas
  const N = 56, Rin = 1.75, Rout = 5.1, H = 2.9, Z0 = 0.35;
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(Rout - Rin, 0); s.lineTo(Rout - Rin, H * 0.78); s.quadraticCurveTo(Rout - Rin - 0.6, H, (Rout - Rin) * 0.55, H); s.lineTo(0, H); s.closePath();
  const finGeo = new THREE.ExtrudeGeometry(s, { depth: 0.045, bevelEnabled: false });
  finGeo.rotateX(Math.PI / 2); finGeo.translate(Rin, 0, 0); // aleta en el plano XZ, sale radial en +X
  const fins = new THREE.InstancedMesh(finGeo, alu, N); fins.name = 'radial_fins';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(0, 0, Z0);
  for (let i = 0; i < N; i++) {
    const a = i * 2 * Math.PI / N;
    // ligera curvatura: cada aleta gira un poco sobre su eje (efecto "remolino")
    q.setFromEuler(new THREE.Euler(0, 0, a + 0.18));
    fins.setMatrixAt(i, m.compose(pos, q, sc));
  }
  root.add(fins);

  // cubierta superior cuadrada con esquinas cortadas y hueco del ventilador
  const S = 5.4, c = 1.4, sh = new THREE.Shape();
  sh.moveTo(-S + c, -S); sh.lineTo(S - c, -S); sh.lineTo(S, -S + c); sh.lineTo(S, S - c); sh.lineTo(S - c, S); sh.lineTo(-S + c, S); sh.lineTo(-S, S - c); sh.lineTo(-S, -S + c); sh.closePath();
  const hole = new THREE.Path(); hole.absarc(0, 0, 4.55, 0, Math.PI * 2, true); sh.holes.push(hole);
  const shGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.55, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2, curveSegments: 64 });
  // UV planos para la textura
  const uv = shGeo.attributes.uv, p = shGeo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + S) / (2 * S), (p.getY(i) + S) / (2 * S));
  const shroud = new THREE.Mesh(shGeo, [new THREE.MeshStandardMaterial({ map: shroudTex(), roughness: 0.7, metalness: 0.1 }), black]);
  shroud.position.z = Z0 + H + 0.05; shroud.name = 'fan_shroud'; root.add(shroud);
  // patas de la cubierta que bajan hasta las esquinas (soportes)
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([i, j]) => {
    const leg = box(root, 0.7, 0.7, H - 0.2, black, i * (S - 0.9), j * (S - 0.9), Z0 + H / 2 + 0.05, 'shroud_leg');
    leg.rotation.z = Math.PI / 4;
  });

  // ventilador de 92 mm encima, empuja el aire hacia la placa
  const f = fan92(root); f.position.z = Z0 + H + 0.62;

  // 4 tornillos de montaje con resorte en un brazo cruzado bajo las aletas
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([i, j]) => {
    const a = Math.atan2(j, i), arm = box(root, 4.6, 0.8, 0.25, steel, 0, 0, 0.45, 'mount_arm');
    arm.geometry.translate(2.3, 0, 0); arm.rotation.z = a;
    const x = Math.cos(a) * 4.6, y = Math.sin(a) * 4.6;
    cyl(root, 0.32, 0.32, 0.5, steel, x, y, 0.75, 'mount_screw', 20);
    for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 6, 18), steel); sp.position.set(x, y, 0.15 + k * 0.16); root.add(sp); }
  });

  // cable del ventilador con conector de 4 pines
  box(root, 0.22, 3.2, 0.12, mat(0x0d0d0f), -S + 0.5, -S - 1.4, Z0 + H, 'fan_cable');
  box(root, 0.9, 0.5, 0.5, mat(0xf2f2f2, { roughness: 0.6, metalness: 0 }), -S + 0.5, -S - 3.1, Z0 + H, 'fan_connector');
}
function texPlaneBottom(root) {
  const cp = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), new THREE.MeshStandardMaterial({ map: contactTex(), metalness: 0.7, roughness: 0.3 }));
  cp.rotation.x = Math.PI; cp.position.z = 0.0; cp.name = 'contact_surface'; root.add(cp);
}

export function buildCoolerGeneric() {
  const root = new THREE.Group(); root.name = 'cooler_generic';
  root.userData = { tick: () => {}, setLed: () => {} };
  build(root);
  Object.assign(root.userData, {
    model_key: 'cooler_generic', type: 'Genérico (tipo no reconocido)', inspired_by: 'Ninguno (respaldo neutro, disipador de perfil bajo top-down)',
    height_mm: 40, dims: '108 × 108 × 40 mm (aprox.)', fans: '1 × 92 mm', rgb: false,
    note: 'Respaldo visual: tipo, TDP y altura reales se toman del catálogo',
  });
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const rotors = []; root.traverse(o => { if (o.name === 'fan_rotor') rotors.push(o); }); root.userData.rotors = rotors;
  return root;
}
