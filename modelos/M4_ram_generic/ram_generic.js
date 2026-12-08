import * as THREE from 'three';
import { L, PCB_T, mat, box, canvasTex, plane, extrudeXY, polyShape, brushed, buildPCB, uvNormalize } from '../M4_ram_generic/ram_piezas_compartidas.js';

// M.4 · RAM genérica (model_key: ram_generic)
// Respaldo visual para cualquier módulo cuyo tipo de iluminación o marca no se reconoce.
// No afirma marca, velocidad real ni RGB: disipador bajo de aluminio gris liso, sin logos ni barra de luz.
// Reutiliza la PCB del modelo RAM existente (exportada sin cambiar su comportamiento).
//   Tamaño: 133.35 x 32 mm (perfil bajo), grosor ~6.4 mm.
//   Rasgos: disipador de una pieza con dos rebajes horizontales, borde superior con ranura
//   central, etiqueta trasera neutra con datos de ejemplo.

const _t = {};
function faceTex(back) {
  const k = back ? 'b' : 'f';
  return _t[k] || (_t[k] = canvasTex(2048, 480, (g, w, h) => {
    g.drawImage(brushed('#6f747c', '#c3c8cf', 'bgen', 2048, 480).image, 0, 0, w, h);
    // dos rebajes horizontales (sombreado) y marco perimetral
    [[0.30, 0.38], [0.62, 0.70]].forEach(([a, b]) => {
      const gr = g.createLinearGradient(0, h * a, 0, h * b);
      gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0.18)');
      g.fillStyle = gr; g.fillRect(60, h * a, w - 120, h * (b - a));
    });
    g.strokeStyle = 'rgba(40,42,46,0.55)'; g.lineWidth = 5; g.strokeRect(30, 26, w - 60, h - 52);
    if (back) return;
    // solo rótulos técnicos neutros (sin marca)
    g.fillStyle = 'rgba(30,32,36,0.75)'; g.font = 'bold 64px Arial'; g.textAlign = 'right';
    g.fillText('MEMORY MODULE', w - 90, h * 0.55);
  }));
}
function stickerTex() { // datos de ejemplo, no un producto real
  return _t.s || (_t.s = canvasTex(1024, 300, (g, w, h) => {
    g.fillStyle = '#f2f2ef'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111'; g.font = 'bold 52px Arial'; g.fillText('MEMORY MODULE', 30, 66);
    g.font = '36px Arial'; g.fillText('CAPACITY / SPEED: SEE CATALOG', 30, 118);
    g.font = '30px Arial'; g.fillText('P/N GEN-EJEMPLO-0000', 30, 164);
    let x = 30; for (let i = 0; i < 88; i++) { const bw = 2 + (i * 7919 % 5); if (i % 3) g.fillRect(x, 192, bw, 78); x += bw + 2; }
    g.font = '28px Arial'; g.fillText('S/N 0000000000', 560, 230); g.fillText('LOT GEN', 560, 268);
  }));
}
function shapeGeneric(yb, yt) { // rectángulo con esquinas superiores achaflanadas y ranura central arriba
  const hx = L / 2, c = 0.22;
  return polyShape([[-hx, yb], [hx, yb], [hx, yt - c], [hx - c, yt], [0.9, yt], [0.75, yt - 0.12], [-0.75, yt - 0.12], [-0.9, yt], [-hx + c, yt], [-hx, yt - c]]);
}
function spreader(root, side, yb, yt) {
  const g = new THREE.Group(); g.name = side > 0 ? 'spreader_front' : 'spreader_back'; g.userData.side = side; root.add(g);
  const thick = 0.14, z0 = PCB_T / 2 + 0.1 + 0.03;
  const faceM = new THREE.MeshStandardMaterial({ map: faceTex(side < 0), metalness: 0.7, roughness: 0.4 });
  const edgeM = mat(0x5d6168, { metalness: 0.8, roughness: 0.35 });
  const m = extrudeXY(g, shapeGeneric(yb, yt), thick, [faceM, edgeM], side > 0 ? z0 : -z0, 'heatspreader', 0.012);
  uvNormalize(m, yb, yt); if (side < 0) m.rotation.y = Math.PI;
  const zf = side * (z0 + thick + 0.014);
  if (side < 0) { const st = plane(g, stickerTex(), 5.2, 1.5, 1.4, (yb + yt) / 2, zf - 0.004, { transparent: false, rough: 0.8, metal: 0, name: 'spec_sticker' }); st.rotation.y = Math.PI; }
  box(g, L - 1.2, 1.3, 0.03, mat(0x7b8089, { roughness: 0.9, metalness: 0 }), 0, 1.95, side * (z0 - 0.015), 'thermal_pad');
  return g;
}

export function buildRAMGeneric(seed = 0) {
  const root = new THREE.Group(); root.name = 'ram_generic';
  const yb = 0.78, yt = 3.2;
  root.userData = { model_key: 'ram_generic', type: 'según catálogo', capacity: 'según catálogo', speed: 'según catálogo', voltage: '—',
    inspired_by: 'ninguno (respaldo neutro)', length_mm: 133.35, height_mm: yt * 10, thickness_mm: 6.4, rgb: false, spreaders: [], tick: () => {} };
  buildPCB(root, false);
  root.userData.spreaders = [spreader(root, 1, yb, yt), spreader(root, -1, yb, yt)];
  // clip superior que une las dos mitades (centro) — rasgo neutro
  box(root, 1.6, 0.08, 0.62, mat(0x4a4e55, { metalness: 0.85, roughness: 0.3 }), 0, yt - 0.06, 0, 'top_clip');
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}
