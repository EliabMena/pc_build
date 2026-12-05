import * as THREE from 'three';
import { OrbitControls } from './vendor/jsm/OrbitControls.js';
import { GLTFExporter } from './vendor/jsm/GLTFExporter.js';
import { buildMotherboard, buildCPU } from './models.js?v=4';
import { buildGPU } from './gpu.js?v=4';
import { buildRAM } from './ram.js?v=3';
import { buildCooler } from './cooler.js?v=2';
import { buildCase, buildPSU } from './case.js?v=1';
import { buildM2, buildSATA } from './ssd.js?v=1';
import { buildGpuCables, buildSataCables } from './cables.js?v=1';

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0e1117);
const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 500);
const ctl = new OrbitControls(cam, canvas); ctl.enableDamping = true; ctl.autoRotate = true; ctl.autoRotateSpeed = 0.8;

scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x20242c, 1.1));
const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(18, 26, 30); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 120 });
scene.add(key);
const rim = new THREE.DirectionalLight(0x6aa0ff, 1.2); rim.position.set(-25, 10, -15); scene.add(rim);
const front = new THREE.DirectionalLight(0xffffff, 1.6); front.position.set(5, 8, 40); scene.add(front);
const back2 = new THREE.DirectionalLight(0xdfe8ff, 1.2); back2.position.set(-5, 10, -40); scene.add(back2);
const fill = new THREE.PointLight(0xffe2b0, 600, 80); fill.position.set(-12, 6, 22); scene.add(fill);

const stage = new THREE.Group(); scene.add(stage);
let cooler = null, coolerAnim = 0, coolerAnimTarget = 0;
let pcCase = null, psu = null, m2 = null, sata = null, gpuCab = null, sataCab = null;
let mobo, cpu, gpu, rams = [], state = { pcCase: true, psu: true, glass: true, shroud: true, psuSolo: false, cooler: 'AIR', coolerSolo: false, board: 'ASUS', cpu: 'AMD', gpu: 'NVIDIA', ram: 'RGB', ramCount: 2, inserted: true, exploded: false, solo: false, ramSolo: false, led: true, storage: 'BOTH', ssdSolo: false, cables: true, m2Heat: false };
let ramAnim = 0, ramAnimTarget = 0;
const RAM_BASIS = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,1,0), new THREE.Vector3(0,0,1), new THREE.Vector3(1,0,0)));
let gpuAnim = 0, gpuAnimTarget = 0;
let t = { cpuZ: 0 }; // 0 = insertado, 1 = fuera
let cpuAnim = 0, cpuAnimTarget = 0;
const exploded = () => state.exploded ? 1 : 0;

function rebuild() {
  if (mobo) stage.remove(mobo); if (cpu) stage.remove(cpu); if (gpu) stage.remove(gpu);
  mobo = buildMotherboard(state.board, state.cpu === 'Intel' ? 'LGA1700' : 'AM5'); stage.add(mobo);
  cpu = buildCPU(state.cpu); stage.add(cpu);
  gpu = state.gpu === 'none' ? null : buildGPU(state.gpu); if (gpu) stage.add(gpu);
  rams.forEach(r => stage.remove(r)); rams = [];
  if (state.ram !== 'none') {
    const slots = state.ramSolo ? [0] : (state.ramCount === 4 ? [0, 1, 2, 3] : [1, 3]); // 2 modulos: A2 y B2 (doble canal)
    slots.forEach((sl, i) => { const r = buildRAM(state.ram, i); r.userData.slot = sl; if (r.userData.setLed) r.userData.setLed(state.led); stage.add(r); rams.push(r); });
  }
  if (cooler) stage.remove(cooler);
  cooler = state.cooler === 'none' ? null : buildCooler(state.cooler);
  if (cooler) { cooler.userData.setLed(state.led); stage.add(cooler); }
  if (!pcCase) { pcCase = buildCase(); stage.add(pcCase); }
  if (!psu) { psu = buildPSU(); stage.add(psu); }
  const solo = state.solo || state.ramSolo || state.coolerSolo || state.psuSolo || state.ssdSolo;
  pcCase.visible = state.pcCase && !solo; pcCase.userData.setGlass(state.glass); pcCase.userData.setShroud(state.shroud);
  for (let i = 0; i < 7; i++) { const c = pcCase.getObjectByName('slot_cover_' + i); if (c) c.visible = !(gpu && i < 3); }
  psu.visible = state.psuSolo || (state.psu && !solo);
  if (state.psuSolo) psu.position.set(0, 0, 0); else psu.position.set(...pcCase.userData.anchors.psu);
  mobo.visible = cpu.visible = !solo;
  if (gpu) gpu.visible = !state.ramSolo && !state.coolerSolo && !state.psuSolo;
  rams.forEach(r => r.visible = !state.solo && !state.coolerSolo && !state.psuSolo);
  if (cooler) cooler.visible = !state.solo && !state.ramSolo && !state.psuSolo;
  // --- almacenamiento ---
  [m2, sata, gpuCab, sataCab].forEach(o => o && stage.remove(o)); m2 = sata = gpuCab = sataCab = null;
  if (state.storage === 'BOTH' || state.storage === 'M2') { m2 = buildM2(); stage.add(m2); }
  if (state.storage === 'BOTH' || state.storage === 'SATA') { sata = buildSATA(); stage.add(sata); }
  const hs = mobo.getObjectByName('m2_2_heatsink'); if (hs) { hs.visible = state.m2Heat || !m2; mobo.traverse(o => { if (o.name === 'm2_2_screw') o.visible = hs.visible; }); }
  placeStorage();
  // --- cables (solo con todo montado) ---
  if (gpu) { const a = mobo.getObjectByName('anchor_gpu'); gpu.rotation.x = 0; gpu.position.set(a.position.x, a.position.y, a.position.z - 0.55); }
  if (state.cables && !solo && state.psu) {
    stage.updateMatrixWorld(true);
    if (gpu) { gpuCab = buildGpuCables(gpu, psu, state.gpu); stage.add(gpuCab); }
    if (sata) { sataCab = buildSataCables(sata, psu, mobo); stage.add(sataCab); }
  }
  if (m2) m2.visible = !state.solo && !state.ramSolo && !state.coolerSolo && !state.psuSolo;
  if (sata) sata.visible = !state.solo && !state.ramSolo && !state.coolerSolo && !state.psuSolo;
  if (state.ssdSolo && gpu) gpu.visible = false;
  if (state.ssdSolo && cooler) cooler.visible = false;
  if (state.ssdSolo) rams.forEach(r => r.visible = false);
  place(); info();
}
function placeStorage(lift = 0) {
  if (state.ssdSolo) {
    if (m2) { m2.rotation.set(0, 0, 0); m2.position.set(-6, 0, 0); }
    if (sata) { sata.rotation.set(Math.PI / 2, 0, 0); sata.position.set(5.5, 0, 0); }
    return;
  }
  if (m2) { m2.rotation.set(0, 0, 0); m2.position.set(-0.3, -3.2, 0.085 + 0.12 + lift * 5); }
  if (sata) { sata.rotation.set(0, 0, 0); sata.position.set(21.5, -15.4 + 0.36 + lift * 6, 8.6); }
}
function place() {
  const a = mobo.getObjectByName('anchor_cpu');
  const lift = Math.max(cpuAnim, state.exploded ? 1 : 0);
  cpu.position.set(a.position.x, a.position.y, a.position.z + lift * 7);
  mobo.position.z = 0;
}
function info() {
  const m = mobo.userData, c = cpu.userData;
  document.getElementById('info').innerHTML =
    `<b>Placa:</b> ${state.board} ATX · socket ${m.socket}<br>model_key: <code>${m.model_key}</code><br>${m.width_mm}×${m.height_mm} mm<br><br>` +
    `<b>CPU:</b> ${state.cpu}<br>model_key: <code>${c.model_key}</code><br>${c.width_mm}×${c.height_mm} mm<br><br>` +
    (gpu ? `<b>GPU:</b> ${state.gpu} \u00b7 ${gpu.userData.model}<br>model_key: <code>${gpu.userData.model_key}</code><br>${gpu.userData.length_mm}\u00d7${gpu.userData.height_mm}\u00d7${gpu.userData.thickness_mm} mm \u00b7 ${gpu.userData.slots} ranuras<br>Puertos: ${gpu.userData.ports}<br>Energ\u00eda: ${gpu.userData.power}<br><br>` : '<b>GPU:</b> sin GPU<br><br>') +
    (rams.length ? `<b>RAM:</b> ${state.ram === 'RGB' ? 'con RGB' : 'sin RGB'} \u00b7 ${state.ramSolo ? 1 : state.ramCount} \u00d7 ${rams[0].userData.capacity}<br>model_key: <code>${rams[0].userData.model_key}</code><br>${rams[0].userData.type} \u00b7 ${rams[0].userData.speed} \u00b7 ${rams[0].userData.voltage}<br>${rams[0].userData.length_mm}\u00d7${rams[0].userData.height_mm}\u00d7${rams[0].userData.thickness_mm} mm<br><br>` : '<b>RAM:</b> sin RAM<br><br>') +
    (cooler ? `<b>Cooler:</b> ${cooler.userData.type}<br>model_key: <code>${cooler.userData.model_key}</code><br>Inspirado en: ${cooler.userData.inspired_by}<br>${cooler.userData.dims}<br>Ventiladores: ${cooler.userData.fans}${cooler.userData.heatpipes ? '<br>Heatpipes: ' + cooler.userData.heatpipes : ''}<br><br>` : '<b>Cooler:</b> sin cooler<br><br>') +
    (state.pcCase ? `<b>Gabinete:</b> ${pcCase.userData.type}<br>model_key: <code>${pcCase.userData.model_key}</code><br>Inspirado en: ${pcCase.userData.inspired_by}<br>${pcCase.userData.dims}<br>GPU m\u00e1x.: ${pcCase.userData.max_gpu_mm} mm \u00b7 cooler m\u00e1x.: ${pcCase.userData.max_cooler_mm} mm<br>Ventiladores: ${pcCase.userData.fans}<br><br>` : '<b>Gabinete:</b> oculto<br><br>') +
    (state.psu || state.psuSolo ? `<b>Fuente:</b> ${psu.userData.wattage} W \u00b7 ${psu.userData.efficiency} \u00b7 ${psu.userData.type}<br>model_key: <code>${psu.userData.model_key}</code><br>${psu.userData.dims} \u00b7 ventilador ${psu.userData.fan}<br>Conectores: ${psu.userData.connectors}<br><br>` : '<b>Fuente:</b> oculta<br><br>') +
    (m2 ? `<b>SSD M.2:</b> ${m2.userData.capacity} · ${m2.userData.interface}<br>model_key: <code>${m2.userData.model_key}</code><br>${m2.userData.form_factor} · ${m2.userData.length_mm}×${m2.userData.width_mm} mm<br><br>` : '') +
    (sata ? `<b>SSD SATA:</b> ${sata.userData.capacity} · ${sata.userData.interface}<br>model_key: <code>${sata.userData.model_key}</code><br>${sata.userData.form_factor} · ${sata.userData.length_mm}×${sata.userData.width_mm}×${sata.userData.thickness_mm} mm<br><br>` : '') +
    (gpuCab ? `<b>Cables:</b> GPU ${gpuCab.userData.connectors.join(' + ')}${sataCab ? ' · SATA datos + energía' : ''}<br><br>` : '') +
    `Estado: ${(cpuAnimTarget || state.exploded) ? 'CPU fuera' : 'CPU instalado'}` + (gpu ? ` \u00b7 ${(gpuAnimTarget || state.exploded) ? 'GPU fuera' : 'GPU instalada'}` : '');
}
const $ = id => document.getElementById(id);
function pick(group, val) { group.forEach(([id, v]) => $(id).classList.toggle('on', v === val)); }
$('bASUS').onclick = () => { state.board = 'ASUS'; pick([['bASUS','ASUS'],['bMSI','MSI']], 'ASUS'); rebuild(); };
$('bMSI').onclick = () => { state.board = 'MSI'; pick([['bASUS','ASUS'],['bMSI','MSI']], 'MSI'); rebuild(); };
$('bAMD').onclick = () => { state.cpu = 'AMD'; pick([['bAMD','AMD'],['bIntel','Intel']], 'AMD'); rebuild(); };
$('bIntel').onclick = () => { state.cpu = 'Intel'; pick([['bAMD','AMD'],['bIntel','Intel']], 'Intel'); rebuild(); };
$('bIns').onclick = () => { cpuAnimTarget = cpuAnimTarget ? 0 : 1; state.exploded = false; info(); };
$('bExp').onclick = () => { state.exploded = !state.exploded; $('bExp').classList.toggle('on', state.exploded); info(); };
const gpuBtns = [['bNV','NVIDIA'],['bRad','AMD'],['bNoG','none']];
$('bNV').onclick = () => { state.gpu = 'NVIDIA'; pick(gpuBtns, 'NVIDIA'); rebuild(); };
$('bRad').onclick = () => { state.gpu = 'AMD'; pick(gpuBtns, 'AMD'); rebuild(); };
$('bNoG').onclick = () => { state.gpu = 'none'; state.solo = false; $('bSolo').classList.remove('on'); pick(gpuBtns, 'none'); rebuild(); };
$('bGIns').onclick = () => { gpuAnimTarget = gpuAnimTarget ? 0 : 1; state.exploded = false; info(); };
$('bSolo').onclick = () => { if (!gpu) return; state.solo = !state.solo; state.ramSolo = false; $('bRSolo').classList.remove('on'); $('bSolo').classList.toggle('on', state.solo); rebuild(); view(state.solo ? 'GS' : 'I'); };
const ramBtns = [['bRNo','NORGB'],['bRRgb','RGB'],['bRNone','none']];
$('bRNo').onclick = () => { state.ram = 'NORGB'; pick(ramBtns, 'NORGB'); rebuild(); };
$('bRRgb').onclick = () => { state.ram = 'RGB'; pick(ramBtns, 'RGB'); rebuild(); };
$('bRNone').onclick = () => { state.ram = 'none'; state.ramSolo = false; $('bRSolo').classList.remove('on'); pick(ramBtns, 'none'); rebuild(); };
$('bR2').onclick = () => { state.ramCount = 2; pick([['bR2',2],['bR4',4]], 2); rebuild(); };
$('bR4').onclick = () => { state.ramCount = 4; pick([['bR2',2],['bR4',4]], 4); rebuild(); };
$('bRIns').onclick = () => { ramAnimTarget = ramAnimTarget ? 0 : 1; state.exploded = false; info(); };
$('bRSolo').onclick = () => { if (state.ram === 'none') return; state.ramSolo = !state.ramSolo; state.solo = false; $('bSolo').classList.remove('on'); $('bRSolo').classList.toggle('on', state.ramSolo); rebuild(); view(state.ramSolo ? 'RS' : 'I'); };
$('bLed').onclick = () => { state.led = !state.led; $('bLed').textContent = 'Luz RGB: ' + (state.led ? 'on' : 'off'); rams.forEach(r => r.userData.setLed && r.userData.setLed(state.led)); if (cooler) cooler.userData.setLed(state.led); };
const coolBtns = [['bCAir','AIR'],['bCLiq','LIQUID'],['bCNone','none']];
const soloOff = () => { state.solo = state.ramSolo = state.coolerSolo = state.psuSolo = state.ssdSolo = false; ['bSolo','bRSolo','bCSolo','bPSolo','bSSolo'].forEach(i => $(i).classList.remove('on')); };
const stBtns = [['bS2','BOTH'],['bSM','M2'],['bSS','SATA'],['bSN','none']];
stBtns.forEach(([id, v]) => $(id).onclick = () => { state.storage = v; if (v === 'none' && state.ssdSolo) soloOff(); pick(stBtns, v); rebuild(); });
$('bSSolo').onclick = () => { if (state.storage === 'none') return; const v = !state.ssdSolo; soloOff(); state.ssdSolo = v; $('bSSolo').classList.toggle('on', v); rebuild(); view(v ? 'SS' : 'K'); };
$('bM2H').onclick = () => { state.m2Heat = !state.m2Heat; $('bM2H').textContent = 'Disipador M.2: ' + (state.m2Heat ? 'on' : 'off'); rebuild(); };
$('bCab').onclick = () => { state.cables = !state.cables; $('bCab').textContent = 'Cables: ' + (state.cables ? 'on' : 'off'); rebuild(); };
$('vS1').onclick = () => { ctl.autoRotate = false; view(state.ssdSolo ? 'SS' : 'SM'); };
$('vS2').onclick = () => { ctl.autoRotate = false; view(state.ssdSolo ? 'SSB' : 'SSATA'); };
$('vS3').onclick = () => { ctl.autoRotate = false; view(state.ssdSolo ? 'SSC' : 'GPWR'); };
$('bCAir').onclick = () => { state.cooler = 'AIR'; pick(coolBtns, 'AIR'); rebuild(); };
$('bCLiq').onclick = () => { state.cooler = 'LIQUID'; pick(coolBtns, 'LIQUID'); rebuild(); };
$('bCNone').onclick = () => { state.cooler = 'none'; if (state.coolerSolo) soloOff(); pick(coolBtns, 'none'); rebuild(); };
$('bCIns').onclick = () => { coolerAnimTarget = coolerAnimTarget ? 0 : 1; state.exploded = false; info(); };
$('bCSolo').onclick = () => { if (!cooler) return; const v = !state.coolerSolo; soloOff(); state.coolerSolo = v; $('bCSolo').classList.toggle('on', v); rebuild(); view(v ? (state.cooler === 'LIQUID' ? 'CLS' : 'CAS') : 'I'); };
$('vC1').onclick = () => { ctl.autoRotate = false; view(state.coolerSolo ? (state.cooler === 'LIQUID' ? 'CLS' : 'CAS') : (state.cooler === 'LIQUID' ? 'CL' : 'CA')); };
$('vC2').onclick = () => { ctl.autoRotate = false; view(state.coolerSolo ? 'CST' : (state.cooler === 'LIQUID' ? 'CLT' : 'CAT')); };
$('vC3').onclick = () => { ctl.autoRotate = false; if (!state.coolerSolo) $('bCSolo').onclick(); view('CSB'); };
$('vRF').onclick = () => { ctl.autoRotate = false; view(state.ramSolo ? 'RS' : 'RF'); };
$('vRB').onclick = () => { ctl.autoRotate = false; view(state.ramSolo ? 'RSB' : 'RT'); };
$('vRT').onclick = () => { ctl.autoRotate = false; view(state.ramSolo ? 'RST' : 'RT'); };
$('vGF').onclick = () => { ctl.autoRotate = false; view(state.solo ? 'GS' : 'GF'); };
$('vGB').onclick = () => { ctl.autoRotate = false; view(state.solo ? 'GSB' : 'GB'); };
$('vGT').onclick = () => { ctl.autoRotate = false; view(state.solo ? 'GST' : 'GT'); };
const tog = (id, k, txt) => { $(id).onclick = () => { state[k] = !state[k]; $(id).textContent = txt + ': ' + (state[k] ? 'on' : 'off'); rebuild(); }; };
tog('bCase', 'pcCase', 'Gabinete'); tog('bGlass', 'glass', 'Vidrio'); tog('bShroud', 'shroud', 'Cubierta fuente'); tog('bPsu', 'psu', 'Fuente');
$('bPSolo').onclick = () => { const v = !state.psuSolo; soloOff(); state.psuSolo = v; $('bPSolo').classList.toggle('on', v); rebuild(); view(v ? 'PS' : 'K'); };
$('vK').onclick = () => { ctl.autoRotate = false; view('K'); }; $('vKR').onclick = () => { ctl.autoRotate = false; view('KR'); }; $('vKF').onclick = () => { ctl.autoRotate = false; view('KF'); };
$('vP1').onclick = () => { ctl.autoRotate = false; view(state.psuSolo ? 'PS' : 'PI'); }; $('vP2').onclick = () => { ctl.autoRotate = false; view(state.psuSolo ? 'PSM' : 'PI'); }; $('vP3').onclick = () => { ctl.autoRotate = false; view(state.psuSolo ? 'PSF' : 'KR'); };
$('bRot').onclick = () => { ctl.autoRotate = !ctl.autoRotate; $('bRot').textContent = 'Rotar: ' + (ctl.autoRotate ? 'on' : 'off'); };
const views = { F: [0, 0, 62, 0, 0, 0], I: [26, 18, 48, 0, 0, 0], C: [7, 2, 13, -1.5, 8.5, 1], IO: [-34, 10, 14, -10, 9, 1], B: [14, -20, 30, 2, -8, 0],
  GF: [6, -38, 24, 2, -5, 6], GB: [10, 26, 30, 2, 0, 6], GT: [-4, -8, 44, 2, -4, 10],
  RF: [26, 2, 22, 5.5, 8.5, 3], RT: [8, 6, 34, 5.5, 8.5, 3], RS: [0, 2, 24, 0, 2.2, 0], RSB: [3, 2, -24, 0, 2.2, 0], RST: [10, 16, 12, 0, 3.2, 0],
  CA: [26, -6, 30, -1.5, 8.5, 8], CAT: [6, 4, 38, -1.5, 8.5, 6], CL: [34, 4, 40, 1, 11, 7], CLT: [-8, 40, 26, 1, 12, 7],
  CAS: [30, -16, 34, 1, 0, 8], CLS: [34, -22, 40, 3, 4, 6], CST: [4, 6, 36, 1, 2, 6], CSB: [8, -10, -18, 0, 0, 0],
  K: [78, 26, 96, 10, -2, 8], KR: [-78, 14, 52, -12, -2, 8], KF: [96, 6, 30, 30, -2, 8], PI: [22, -14, 46, -4, -19, 8],
  PS: [24, 14, 30, 0, 0, 0], SS: [0, 4, 40, 0, 0, 0], SSB: [2, -4, -40, 0, 0, 0], SSC: [-16, 3, 8, -3, 0, 0],
  SM: [6, -12, 22, -0.3, -3.2, 0], SSATA: [44, 4, 34, 18, -14, 8], GPWR: [30, -4, 44, 4, -9, 14], PSM: [32, 6, 10, 0, 0, 0], PSF: [10, -30, 14, 0, 0, 0],
  GS: [16, 10, 62, 9, 0, 0], GSB: [2, 8, -62, 9, 0, 0], GST: [12, 44, 22, 9, 2, 0] };
function view(k) { const v = views[k]; cam.position.set(v[0], v[1], v[2]); ctl.target.set(v[3], v[4], v[5]); ctl.update(); }
$('vF').onclick = () => { ctl.autoRotate = false; view('F'); };
$('vI').onclick = () => view('I');
$('vC').onclick = () => { ctl.autoRotate = false; view('C'); };
$('vIO').onclick = () => { ctl.autoRotate = false; view('IO'); };
$('vB').onclick = () => { ctl.autoRotate = false; view('B'); };
$('bFlip').onclick = () => { state.flip = !state.flip; $('bFlip').classList.toggle('on', state.flip); if (!cpuAnimTarget && !state.exploded) { cpuAnimTarget = 1; info(); } };

function resize() { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const ease = x => x * x * (3 - 2 * x);
let last = performance.now();
function loop(now) {
  const dt = (now - last) / 1000; last = now;
  const tgt = cpuAnimTarget; cpuAnim += Math.sign(tgt - cpuAnim) * Math.min(Math.abs(tgt - cpuAnim), dt * 0.7);
  if (cpu) {
    const a = mobo.getObjectByName('anchor_cpu');
    const lift = ease(Math.max(cpuAnim, state.exploded ? 1 : 0));
    cpu.position.set(a.position.x, a.position.y, a.position.z + lift * 7);
    cpu.rotation.x = state.flip ? Math.PI * lift : 0;
    const open = ease(Math.min(1, Math.max(cpuAnim, state.exploded ? 1 : 0) * 3));
    const plate = mobo.getObjectByName('socket_load_plate'), lever = mobo.getObjectByName('socket_lever');
    if (plate) plate.rotation.x = -open * 1.9;
    if (lever) lever.rotation.x = -open * 1.6;
  }
  gpuAnim += Math.sign(gpuAnimTarget - gpuAnim) * Math.min(Math.abs(gpuAnimTarget - gpuAnim), dt * 0.6);
  if (gpu) {
    if (state.solo) { // tarjeta sola, en su marco de presentacion y centrada
      gpu.rotation.x = -Math.PI / 2; const u = gpu.userData;
      gpu.position.set(-u.cx + 9, -u.cy, -u.cz);
    } else {
      gpu.rotation.x = 0;
      const a = mobo.getObjectByName('anchor_gpu');
      const lift = ease(Math.max(gpuAnim, state.exploded ? 1 : 0));
      gpu.position.set(a.position.x, a.position.y, a.position.z - 0.55 + lift * 12);
    }
    const spin = state.fans ? dt : 0;
    gpu.userData.rotors.forEach(r => r.rotation.z -= spin * r.userData.speed);
  }
  ramAnim += Math.sign(ramAnimTarget - ramAnim) * Math.min(Math.abs(ramAnimTarget - ramAnim), dt * 0.7);
  rams.forEach((r, i) => {
    r.userData.tick(dt);
    if (state.ramSolo) { r.quaternion.identity(); r.position.set(0, 0, 0); return; }
    const a = mobo.getObjectByName('anchor_ram_' + r.userData.slot);
    const lift = ease(Math.min(1, Math.max(0, Math.max(ramAnim, state.exploded ? 1 : 0) * 1.3 - i * 0.1)));
    r.quaternion.copy(RAM_BASIS);
    r.position.set(a.position.x, a.position.y, a.position.z - 0.62 + lift * 9);
  });
  {
    const latch = state.ramSolo ? 0 : ease(Math.min(1, Math.max(ramAnim, state.exploded ? 1 : 0) * 3));
    for (let i = 0; i < 4; i++) ['ram_latch_', 'ram_latch_b'].forEach((n, k) => { const l = mobo.getObjectByName(n + i); if (l) l.rotation.x = (k ? 1 : -1) * latch * 0.5; });
  }
  coolerAnim += Math.sign(coolerAnimTarget - coolerAnim) * Math.min(Math.abs(coolerAnimTarget - coolerAnim), dt * 0.6);
  if (cooler) {
    cooler.userData.tick(dt);
    if (state.coolerSolo) cooler.position.set(0, 0, 0);
    else {
      const a = mobo.getObjectByName('anchor_cpu');
      const cpuLift = ease(Math.max(cpuAnim, state.exploded ? 1 : 0)) * 7;
      const lift = ease(Math.max(coolerAnim, state.exploded ? 1 : 0)) * 12;
      cooler.position.set(a.position.x, a.position.y, a.position.z + 0.4 + cpuLift + lift);
    }
    const spin = state.fans ? dt : 0;
    cooler.userData.rotors.forEach(r => r.rotation.z -= spin * r.userData.speed);
  }
  { const spin = state.fans ? dt : 0; if (pcCase) pcCase.userData.rotors.forEach(r => r.rotation.z -= spin * r.userData.speed); if (psu) psu.traverse(o => { if (o.name === 'fan_rotor') o.rotation.z -= spin * 4; }); }
  { const moving = state.exploded || gpuAnim > 0.001 || gpuAnimTarget || cpuAnim > 0.001;
    if (gpuCab) gpuCab.visible = !moving; if (sataCab) sataCab.visible = !state.exploded;
    placeStorage(state.exploded ? 1 : 0); }
  ctl.update(); renderer.render(scene, cam); requestAnimationFrame(loop);
}
state.fans = true;
$('bFan').onclick = () => { state.fans = !state.fans; $('bFan').textContent = 'Ventiladores: ' + (state.fans ? 'on' : 'off'); };
rebuild(); view('K'); requestAnimationFrame(loop);

window.__api = {
  ready: true, lite() { renderer.shadowMap.enabled = false; renderer.setPixelRatio(1); scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); }); }, coolerSet(v) { coolerAnimTarget = v; coolerAnim = v; }, ramSet(v) { ramAnimTarget = v; ramAnim = v; }, gpuSet(v) { gpuAnimTarget = v; gpuAnim = v; },
  set(o) { Object.assign(state, o); rebuild(); },
  storageDims() { const T = THREE, bb = o => { if (!o) return null; o.updateMatrixWorld(true); const b = new T.Box3().setFromObject(o); return [b.min.toArray().map(v=>+v.toFixed(1)), b.max.toArray().map(v=>+v.toFixed(1))]; }; return { m2: bb(m2), sata: bb(sata), gpuCab: bb(gpuCab), sataCab: bb(sataCab), gpu: bb(gpu) }; },
  dims() { const T = THREE, bb = o => { o.updateMatrixWorld(true); const b = new T.Box3().setFromObject(o); return [b.min.toArray().map(v=>+v.toFixed(1)), b.max.toArray().map(v=>+v.toFixed(1))]; }; return { gpu: gpu && bb(gpu), cooler: cooler && bb(cooler), psu: bb(psu), mobo: bb(mobo) }; },
  view, stopRot() { ctl.autoRotate = false; },
  setLift(v) { cpuAnimTarget = v; cpuAnim = v; }, flip(v) { state.flip = v; },
  async exportGLB(which) {
    const g = which === 'cpu' ? buildCPU(state.cpu) : buildMotherboard(state.board);
    const buf = await new GLTFExporter().parseAsync(g, { binary: true });
    const u8 = new Uint8Array(buf); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
};
