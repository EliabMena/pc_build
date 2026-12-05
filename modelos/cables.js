import * as THREE from 'three';

// ===================== CABLES: alimentacion de GPU (PSU -> GPU) y SSD SATA (datos + energia) =====================
// Se calculan con las posiciones reales (mundo) de los conectores ya montados, asi siguen a la pieza elegida.
// Rutas: los cables de la GPU bajan por el lado del vidrio y entran a la cubierta de la fuente por un pasacables.

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.2, ...o });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function box(p, w, h, d, m, x, y, z, n = '') { const s = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); s.position.set(x, y, z); if (n) s.name = n; p.add(s); return s; }
function tube(p, pts, r, m, n = '') {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const t = new THREE.Mesh(new THREE.TubeGeometry(c, 90, r, 10, false), m); if (n) t.name = n; p.add(t); return t;
}
let _sl;
function sleeveMat() { // malla trenzada (sleeve) negra con brillo suave
  if (_sl) return _sl;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
  g.fillStyle = '#101114'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#2b2e36'; g.lineWidth = 3;
  for (let k = -64; k < 128; k += 8) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(60, 1); t.colorSpace = THREE.SRGBColorSpace;
  return (_sl = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.15 }));
}
const plugM = () => mat(0x0b0b0d, { roughness: 0.7 });
const combM = () => mat(0x15161a, { roughness: 0.5, metalness: 0.1 });

// conector "hembra" de cable: cuerpo + pestana de seguro + lineas de pines
function plug(p, w, h, d, x, y, z, latchSide, n) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.name = n; p.add(g);
  box(g, w, h, d, plugM(), 0, 0, 0);
  box(g, w * 0.25, latchSide.h, latchSide.d, plugM(), 0, latchSide.y, latchSide.z);
  return g;
}

function wp(o, name) { const m = o.getObjectByName(name); if (!m) return null; m.updateWorldMatrix(true, false); return m.getWorldPosition(new THREE.Vector3()); }

// ---------- GPU: 12VHPWR (NVIDIA) o 2 x PCIe 8 pines (AMD) ----------
export function buildGpuCables(gpu, psu, brand, glassZ = 18.4, shroudY = -15.4) {
  const root = new THREE.Group(); root.name = 'gpu_power_cables';
  const sleeve = sleeveMat();
  const conns = brand === 'AMD'
    ? [{ g: 'power_8pin_1', p: 'psu_port_pcie1', cols: 4, rows: 2, pitch: 0.42, r: 0.105, w: 2.15, h: 0.95, label: 'PCIe 8P' },
       { g: 'power_8pin_2', p: 'psu_port_pcie2', cols: 4, rows: 2, pitch: 0.42, r: 0.105, w: 2.15, h: 0.95, label: 'PCIe 8P' }]
    : [{ g: 'power_16pin', p: 'psu_port_12vhpwr', cols: 6, rows: 2, pitch: 0.3, r: 0.085, w: 2.05, h: 0.7, label: '12VHPWR' }];
  conns.forEach((c, ci) => {
    const base = wp(gpu, c.g), pins = wp(gpu, c.g + '_pins'), port = wp(psu, c.p);
    if (!base || !pins || !port) return;
    const top = pins.z;                     // cara del conector (mira al vidrio, +Z)
    const lane = Math.min(glassZ - 1.2 - ci * 1.1, top + 2.6 - ci * 0.9); // carril vertical junto al vidrio
    // enchufe del cable sobre el conector de la GPU, con su seguro
    plug(root, c.w, c.h + 0.1, 1.0, base.x, base.y, top + 0.5, { h: 0.25, d: 0.5, y: c.h / 2 + 0.12, z: 0.1 }, 'gpu_plug_' + ci);
    // enchufe en el panel modular de la fuente
    plug(root, 0.9, c.h + 0.1, c.w, port.x + 0.45, port.y, port.z, { h: 0.25, d: 0.5, y: c.h / 2 + 0.12, z: 0 }, 'psu_plug_' + ci);
    const sx = port.x + 0.9;
    const holeX = base.x, holeZ = lane;
    for (let i = 0; i < c.cols; i++) for (let j = 0; j < c.rows; j++) {
      const ox = (i - (c.cols - 1) / 2) * c.pitch, oy = (j - (c.rows - 1) / 2) * c.pitch;
      const oz = oy; // al bajar, las filas pasan a ir en profundidad
      const pts = [
        V(base.x + ox, base.y + oy, top + 1.0),
        V(base.x + ox, base.y + oy, top + 1.7),
        V(holeX + ox, base.y - 1.2, lane + oz),
        V(holeX + ox, shroudY + 3.0, lane + oz),
        V(holeX + ox, shroudY - 0.6, lane + oz),
        V((holeX + sx) / 2 + ox, shroudY - 1.6, (lane + port.z) / 2 + oz),
        V(sx + 1.2, port.y + oy, port.z + ox),
        V(sx, port.y + oy, port.z + ox),
      ];
      tube(root, pts, c.r, sleeve, `gpu_wire_${ci}_${i}_${j}`);
    }
    // peines (cable combs) que mantienen ordenados los hilos
    const span = c.cols * c.pitch + 0.25, dep = c.rows * c.pitch + 0.2;
    [base.y - 4.5, shroudY + 1.6].forEach((y, k) => {
      const cm = box(root, span, 0.35, dep, combM(), holeX, y, lane, `cable_comb_${ci}_${k}`);
      for (let i = 0; i < c.cols; i++) box(root, 0.04, 0.37, dep + 0.02, mat(0x2a2c33), holeX + (i - (c.cols - 1) / 2) * c.pitch + c.pitch / 2, y, lane).visible = i < c.cols - 1;
    });
    // pasacables de goma en la cubierta de la fuente
    box(root, span + 0.8, 0.06, dep + 0.8, mat(0x050506, { roughness: 1 }), holeX, shroudY + 0.02, lane, 'shroud_grommet_' + ci);
  });
  root.userData = { connectors: conns.map(c => c.label) };
  return root;
}

// ---------- SSD SATA: datos (placa) + energia (fuente) ----------
export function buildSataCables(ssd, psu, mobo, shroudY = -15.4) {
  const root = new THREE.Group(); root.name = 'sata_cables';
  ssd.updateWorldMatrix(true, true);
  const d = ssd.localToWorld(V(...ssd.userData.ports.data)), p = ssd.localToWorld(V(...ssd.userData.ports.power));
  const mb = wp(mobo, 'sata_3'), ps = wp(psu, 'psu_port_sata1');
  if (!mb || !ps) return root;
  // cable de datos: plano (2 hilos juntos), con conectores en "L" y seguro metalico
  const dataM = mat(0x1a1b20, { roughness: 0.45 });
  plug(root, 0.7, 0.5, 1.3, d.x - 0.3, d.y, d.z, { h: 0.12, d: 0.8, y: 0.3, z: 0 }, 'sata_data_plug_ssd');
  const mbEnd = V(mb.x + 1.15, mb.y, mb.z);
  plug(root, 0.8, 0.75, 1.0, mbEnd.x, mbEnd.y, mbEnd.z, { h: 0.12, d: 0.6, y: 0.42, z: 0 }, 'sata_data_plug_mobo');
  [-0.13, 0.13].forEach((o, i) => tube(root, [
    V(d.x - 0.65, d.y, d.z + o), V(d.x - 1.6, d.y + 0.1, d.z + o), V(d.x - 2.4, shroudY + 3.0, d.z - 2.0 + o),
    V(mbEnd.x + 1.6, mb.y - 1.2, mb.z + 3.0 + o), V(mbEnd.x + 0.8, mb.y + o * 0.4, mb.z + 0.9), V(mbEnd.x + 0.42, mb.y + o, mb.z),
  ], 0.12, dataM, 'sata_data_wire_' + i));
  // cable de energia: 4 hilos negros planos hasta el panel modular de la fuente
  plug(root, 0.7, 0.5, 2.3, p.x - 0.3, p.y, p.z, { h: 0.12, d: 1.2, y: 0.3, z: 0 }, 'sata_power_plug_ssd');
  plug(root, 0.9, 0.7, 1.8, ps.x + 0.45, ps.y, ps.z, { h: 0.2, d: 0.5, y: 0.42, z: 0 }, 'sata_power_plug_psu');
  const holeX = p.x - 2.0;
  for (let i = 0; i < 4; i++) { const o = (i - 1.5) * 0.2;
    tube(root, [V(p.x - 0.65, p.y, p.z + o), V(p.x - 1.4, p.y, p.z + o), V(holeX, shroudY + 0.4, p.z + o), V(holeX, shroudY - 0.8, p.z + o),
      V((holeX + ps.x) / 2, ps.y + 1.6, (p.z + ps.z) / 2 + o), V(ps.x + 2.0, ps.y, ps.z + o), V(ps.x + 0.9, ps.y, ps.z + o)], 0.08, sleeveMat(), 'sata_power_wire_' + i); }
  box(root, 1.6, 0.06, 1.4, mat(0x050506, { roughness: 1 }), holeX, shroudY + 0.02, p.z, 'shroud_grommet_sata');
  return root;
}
