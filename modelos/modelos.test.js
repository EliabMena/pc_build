import { test, expect } from 'bun:test';

test('modelos adicionales cargan y conservan anclajes de placa', async () => {
  const context = new Proxy({}, { get: (target, key) => target[key] ?? (key.toString().startsWith('create') ? () => ({ addColorStop() {} }) : () => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  const modules = [
    ['M1_mobo_generic/mobo_generic.js', 'buildMotherboardGeneric', 'mobo_generic', true],
    ['M2_cpu_generic/cpu_generic.js', 'buildCPUGeneric', 'cpu_generic'],
    ['M3_gpu_generic/gpu_generic.js', 'buildGPUGeneric', 'gpu_generic'],
    ['M4_ram_generic/ram_generic.js', 'buildRAMGeneric', 'ram_generic'],
    ['M5_cooler_generic/cooler_generic.js', 'buildCoolerGeneric', 'cooler_generic'],
    ['M6_storage_generic/storage_generic.js', 'buildStorageGeneric', 'storage_generic'],
    ['M7_mobo_gigabyte/mobo_gigabyte.js', 'buildMotherboardGigabyte', 'mobo_gigabyte', true],
    ['M8_mobo_asrock/mobo_asrock.js', 'buildMotherboardASRock', 'mobo_asrock', true],
    ['M9_mobo_intel/mobo_intel.js', 'buildMotherboardIntel', 'mobo_intel', true],
    ['M10_mobo_evga/mobo_evga.js', 'buildMotherboardEVGA', 'mobo_evga', true],
    ['M11_mobo_zotac/mobo_zotac.js', 'buildMotherboardZotac', 'mobo_zotac', true],
    ['M12_mobo_nzxt/mobo_nzxt.js', 'buildMotherboardNZXT', 'mobo_nzxt', true],
    ['M13_hdd_35/hdd_35.js', 'buildHDD35', 'hdd_35'],
    ['M14_ssd_m2_sata/ssd_m2sata.js', 'buildM2Sata', 'ssd_m2_sata'],
    ['M15_ssd_msata/ssd_msata.js', 'buildMSATA', 'ssd_msata'],
  ];
  for (const [path, factory, modelKey, board] of modules) {
    const model = (await import(`./${path}`))[factory]();
    expect(model.isObject3D).toBe(true);
    expect(model.userData.model_key).toBe(modelKey);
    if (board) {
      for (const name of ['anchor_cpu', 'anchor_gpu', 'anchor_ram_0', 'anchor_ram_1', 'anchor_ram_2', 'anchor_ram_3']) {
        expect(model.getObjectByName(name)).toBeDefined();
      }
    }
  }
});
