import * as THREE from 'three';
import { buildCPU } from '../models.js';

// M.2 · CPU genérica (model_key: cpu_generic)
// Respaldo visual para cualquier CPU sin fabricante reconocido.
// No afirma marca, modelo, núcleos ni compatibilidad: solo representa "un procesador" del tamaño del socket.
// Reutiliza el sustrato, las muescas de alineación y la rejilla de contactos del CPU existente
// (models.js, sin modificarlo) y reemplaza la tapa y todo rasgo de marca por una versión neutra.
//   socket 'AM5'     -> 40 x 40 mm (huella LGA1718)
//   socket 'LGA1700' -> 45 x 37.5 mm (huella LGA1700)

const BASE_FOR_SOCKET = { AM5: 'AMD', LGA1700: 'Intel' };
const BRAND_PARTS = ['ihs', 'ihs_text', 'ihs_ears', 'datamatrix'];
const NEUTRAL = {
  substrate: 0x2b3a33,   // verde grisáceo apagado, sin el azul AMD ni el verde Intel
  ihs: 0xa9adb3,         // níquel satinado
  ink: '#4a4e55',
};

function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function roundRect(w, h, r) {
  const x = w / 2, y = h / 2, s = new THREE.Shape();
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}

// Tapa (IHS) neutra: rectángulo de esquinas redondeadas con borde biselado y acabado satinado
function satinTex() {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rng(21);
    g.fillStyle = '#b4b8be'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) { const v = 160 + r() * 60; g.fillStyle = `rgba(${v},${v + 2},${v + 6},0.55)`; g.fillRect(r() * w, r() * h, 2, 2); }
  });
}
// Leyenda neutra grabada: "CPU", el socket y un código de lote de ejemplo; sin logos ni nombres de marca
function engravingTex(socket) {
  return canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = NEUTRAL.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 260px Arial'; g.fillText('CPU', w / 2, 400);
    g.font = 'bold 90px Arial'; g.fillText(socket, w / 2, 600);
    g.font = '52px monospace'; g.fillText('LOT 0000-GEN', w / 2, 730);
    // marco grabado alrededor de la leyenda
    g.strokeStyle = NEUTRAL.ink; g.lineWidth = 10; g.strokeRect(150, 200, w - 300, 600);
    // indicador de pin 1 (triángulo) en la esquina, alineado con el marcador dorado del sustrato
    g.beginPath(); g.moveTo(80, 80); g.lineTo(190, 80); g.lineTo(80, 190); g.closePath(); g.fill();
  });
}

export function buildCPUGeneric(socket = 'AM5') {
  const sock = BASE_FOR_SOCKET[socket] ? socket : 'AM5';
  const root = buildCPU(BASE_FOR_SOCKET[sock]);   // geometría base (sustrato, muescas, contactos)
  root.name = 'cpu_generic';
  const { width_mm, height_mm } = root.userData;
  const W = width_mm / 10, H = height_mm / 10, T = 0.12, IH = 0.28;

  // 1) Quitar tapa de marca, texto, orejas, matriz de datos, pads dorados de las muescas AMD y SMD superiores
  const drop = [];
  root.traverse(o => {
    if (BRAND_PARTS.includes(o.name) || o.name === 'pad' || o.name.startsWith('smd_')) drop.push(o);
  });
  drop.forEach(o => o.parent.remove(o));

  // 2) Sustrato a color neutro (material clonado para no tocar la caché de los otros modelos)
  root.traverse(o => {
    if (o.isMesh && o.name === 'substrate') { o.material = o.material.clone(); o.material.color.setHex(NEUTRAL.substrate); }
  });

  // 3) Tapa neutra con bisel
  const iw = W * 0.82, ih = H * 0.82;
  const ihsGeo = new THREE.ExtrudeGeometry(roundRect(iw, ih, 0.32), { depth: IH, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10 });
  const ihs = new THREE.Mesh(ihsGeo, new THREE.MeshStandardMaterial({ map: satinTex(), color: NEUTRAL.ihs, metalness: 0.6, roughness: 0.38 }));
  ihs.position.set(0, 0, T); ihs.name = 'ihs_generic'; root.add(ihs);
  // reborde de sellado (silicona) entre tapa y sustrato
  const seal = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(iw + 0.14, ih + 0.14, 0.38), { depth: 0.03, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.9 }));
  seal.position.set(0, 0, T); seal.name = 'ihs_seal'; root.add(seal);
  // leyenda grabada
  const txt = new THREE.Mesh(new THREE.PlaneGeometry(iw - 0.4, ih - 0.4),
    new THREE.MeshStandardMaterial({ map: engravingTex(sock), transparent: true, roughness: 0.6, metalness: 0.3 }));
  txt.position.set(0, 0, T + IH + 0.05); txt.name = 'ihs_text_generic'; root.add(txt);

  // 4) Condensadores SMD neutros en dos lados libres del sustrato (comunes a cualquier CPU)
  const capM = new THREE.MeshStandardMaterial({ color: 0x9c7a46, metalness: 0.5, roughness: 0.45 });
  const endM = new THREE.MeshStandardMaterial({ color: 0xd4d6d8, metalness: 0.7, roughness: 0.3 });
  const cap = (x, y, rot) => {
    const g = new THREE.Group(); g.position.set(x, y, T + 0.03); g.rotation.z = rot; g.name = 'smd_generic'; root.add(g);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.06), capM); g.add(b);
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.095, 0.065), endM); e.position.x = s * 0.075; g.add(e); }
  };
  const ex = (W - iw) / 4 + iw / 2, ey = (H - ih) / 4 + ih / 2;
  for (let i = 0; i < 6; i++) { cap(-1.0 + i * 0.4, -ey, 0); cap(-1.0 + i * 0.4, ey, 0); }
  for (let i = 0; i < 3; i++) { cap(-ex, -0.5 + i * 0.5, Math.PI / 2); cap(ex, -0.5 + i * 0.5, Math.PI / 2); }

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData = {
    ...root.userData,
    model_key: 'cpu_generic',
    brand: null,
    generic: true,
    socket: sock,
    width_mm, height_mm,
    note: 'Representación visual genérica: no afirma marca, modelo ni compatibilidad. El socket solo define el tamaño de la huella.',
  };
  return root;
}
