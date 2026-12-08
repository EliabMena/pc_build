import * as THREE from 'three';
import { canvasTex } from '../M3_gpu_generic/gpu_shared_helpers.js';

// M.6 · Almacenamiento genérico (model_key: storage_generic)
// Respaldo visual para cualquier unidad cuyo formato no tiene modelo propio
// (HDD 2.5", M.2 2230/2242, tarjetas PCIe, formatos desconocidos).
// No afirma marca, capacidad, interfaz ni velocidad: esos datos vienen del catálogo.
// Forma: unidad de 2.5" (100 x 69.85 x 9.5 mm) con carcasa de policarbonato gris mate,
// esquinas redondeadas, rejilla lateral y etiqueta blanca neutra. Se distingue del
// SSD SATA (aluminio, 7 mm, franja azul) por material, grosor y etiqueta.
// Usa los mismos puertos (datos + alimentación) y el mismo anclaje sobre la cubierta de la fuente.
// Unidades: centímetros. Marco local: X = largo (conectores en -X), Y = grosor, Z = ancho.

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.2, ...o });
function box(p, w, h, d, m, x = 0, y = 0, z = 0, n = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function cyl(p, r, h, m, x, y, z, n = '', seg = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); mesh.position.set(x, y, z); if (n) mesh.name = n; p.add(mesh); return mesh;
}
function plane(p, tex, w, h, x, y, z, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: o.rough ?? 0.7, metalness: o.metal ?? 0.05 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.position.set(x, y, z);
  if (o.rx) mesh.rotation.x = o.rx; if (o.ry) mesh.rotation.y = o.ry; if (o.name) mesh.name = o.name; p.add(mesh); return mesh;
}
function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}

const _t = {};
function topTex() { // carcasa superior: textura fina + etiqueta blanca neutra
  return _t.top || (_t.top = canvasTex(1400, 980, (g, w, h) => {
    g.fillStyle = '#4a4e55'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${(Math.random() * 0.08).toFixed(3)})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.strokeStyle = '#3a3d43'; g.lineWidth = 6; g.strokeRect(40, 40, w - 80, h - 80);
    // etiqueta
    g.fillStyle = '#e9eaec'; g.fillRect(150, 150, w - 300, h - 300);
    g.fillStyle = '#5c6068'; g.fillRect(150, 150, w - 300, 70);
    g.fillStyle = '#f4f5f6'; g.font = 'bold 44px Arial'; g.fillText('STORAGE DEVICE', 190, 200);
    g.fillStyle = '#1d1f23'; g.font = 'bold 120px Arial'; g.fillText('DRIVE', 190, 390);
    g.font = '42px Arial'; g.fillStyle = '#3c4048';
    ['CAPACITY: SEE CATALOG', 'INTERFACE: SEE CATALOG', 'FORM FACTOR: SEE CATALOG'].forEach((s, i) => g.fillText(s, 190, 480 + i * 62));
    g.font = '30px Arial'; g.fillStyle = '#6a6e76'; g.fillText('S/N: EJ-0000-STG (EJEMPLO)', 190, 720);
    // icono de disco neutro
    g.strokeStyle = '#5c6068'; g.lineWidth = 10; g.beginPath(); g.arc(1030, 470, 120, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(1030, 470, 26, 0, Math.PI * 2); g.stroke();
  }));
}
function bottomTex() {
  return _t.bot || (_t.bot = canvasTex(1400, 980, (g, w, h) => {
    g.fillStyle = '#3e4248'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d8dadd'; g.fillRect(200, 260, 640, 300);
    g.fillStyle = '#222'; g.font = '34px Arial';
    ['GENERIC STORAGE', 'RATED: SEE CATALOG', 'WARRANTY VOID IF REMOVED'].forEach((s, i) => g.fillText(s, 230, 330 + i * 70));
  }));
}
function pinStripTex(n) {
  return canvasTex(256, 32, (g, w, h) => { g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, w, h); const pw = w / n; g.fillStyle = '#c9a24a';
    for (let i = 0; i < n; i++) g.fillRect(i * pw + pw * 0.25, h * 0.35, pw * 0.5, h * 0.3); });
}

export function buildStorageGeneric() {
  const root = new THREE.Group(); root.name = 'storage_generic';
  const L = 10.0, H = 0.95, W = 6.985;
  const shell = mat(0x4a4e55, { roughness: 0.78, metalness: 0.05 });
  const dark = mat(0x2a2d32, { roughness: 0.85 });
  const blk = mat(0x0b0b0d, { roughness: 0.75 });
  // carcasa: dos mitades extruidas con esquinas redondeadas y junta oscura al medio
  const half = (h, y, n) => {
    const g = new THREE.ExtrudeGeometry(roundedRect(L, W, 0.45), { depth: h, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2); g.translate(0, y - h / 2, 0);
    const m = new THREE.Mesh(g, shell); m.name = n; root.add(m); return m;
  };
  half(0.42, 0.25, 'stg_top_shell');
  half(0.42, -0.25, 'stg_bottom_shell');
  box(root, L - 0.1, 0.06, W - 0.1, dark, 0, 0.0, 0, 'stg_seam');
  plane(root, topTex(), L - 0.4, W - 0.4, 0, H / 2 + 0.05, 0, { rx: -Math.PI / 2, name: 'stg_top_label' });
  plane(root, bottomTex(), L - 0.6, W - 0.6, 0, -H / 2 - 0.05, 0, { rx: Math.PI / 2, name: 'stg_bottom_label' });
  // rejilla lateral (ranuras de ventilación) en ambos laterales
  [-1, 1].forEach(s => { for (let i = 0; i < 9; i++) box(root, 0.35, 0.12, 0.03, dark, -1.6 + i * 0.5, 0.18, s * (W / 2 + 0.03)); });
  // agujeros de montaje laterales y de fondo
  const hole = mat(0x050506, { roughness: 1 });
  [-1, 1].forEach(s => [-3.5, 3.1].forEach(x => { const c = cyl(root, 0.15, 0.04, hole, x, -0.15, s * (W / 2 + 0.03), '', 16); c.rotation.x = Math.PI / 2; }));
  [[-3.5, -2.5], [-3.5, 2.5], [3.1, -2.5], [3.1, 2.5]].forEach(([x, z]) => cyl(root, 0.15, 0.03, hole, x, -H / 2 - 0.06, z, '', 16));
  // 4 patas de goma (amortiguación) en el fondo
  const rub = mat(0x16171a, { roughness: 0.95 });
  [[-4.3, -2.9], [-4.3, 2.9], [4.3, -2.9], [4.3, 2.9]].forEach(([x, z]) => cyl(root, 0.32, 0.06, rub, x, -H / 2 - 0.08, z, 'stg_foot', 20));
  // LED de actividad en el frente opuesto a los conectores
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.3), new THREE.MeshStandardMaterial({ color: 0x55ff88, emissive: 0x22cc55, emissiveIntensity: 1.2 }));
  led.position.set(L / 2 + 0.06, 0.15, 2.4); led.name = 'stg_activity_led'; root.add(led);
  // conectores en -X: datos (7) + alimentación (15), mismas posiciones que el SSD SATA para reutilizar cables
  const conn = new THREE.Group(); conn.name = 'stg_connectors'; conn.position.set(-L / 2 - 0.04, -0.02, 0); root.add(conn);
  box(conn, 0.06, 0.6, W - 0.4, mat(0x1a1b1f, { roughness: 0.8 }), 0, 0, 0);
  const dataZ = 1.85, pwrZ = -0.95;
  box(conn, 0.1, 0.24, 1.2, blk, -0.06, 0, dataZ, 'stg_data_port');
  box(conn, 0.1, 0.24, 2.2, blk, -0.06, 0, pwrZ, 'stg_power_port');
  box(conn, 0.1, 0.12, 0.1, blk, -0.06, 0.1, dataZ + 0.55); box(conn, 0.1, 0.12, 0.1, blk, -0.06, 0.1, pwrZ + 1.05);
  plane(conn, pinStripTex(7), 1.0, 0.18, -0.115, 0, dataZ, { ry: -Math.PI / 2, metal: 0.6 });
  plane(conn, pinStripTex(15), 2.0, 0.18, -0.115, 0, pwrZ, { ry: -Math.PI / 2, metal: 0.6 });
  root.userData = {
    model_key: 'storage_generic', type: 'Almacenamiento (formato no reconocido)', form_factor: 'según catálogo',
    interface: 'según catálogo', capacity: 'según catálogo', length_mm: 100, width_mm: 70, thickness_mm: 9.5,
    inspired_by: 'Unidad genérica de 2.5" con carcasa plástica (sin marca)', fallback: true,
    ports: { data: [-L / 2 - 0.14, -0.02, dataZ], power: [-L / 2 - 0.14, -0.02, pwrZ] }
  };
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
