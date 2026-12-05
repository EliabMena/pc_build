# Anexo A — Paquete de modelos 3D

Aplica a specs 1.7 y Fase 4. Carpeta `modelos/`. Solo lectura. Formas básicas de three.js, sin texturas externas. Logos y rótulos son dibujos propios, no los oficiales.

## Modelos

| Archivo | Qué construye | `model_key` |
|---|---|---|
| `models.js` | Placa madre ATX (ASUS/MSI) con sockets AM5 y LGA1700, ranuras y anclajes; CPU AMD e Intel | `mobo_asus`, `mobo_msi`, `cpu_amd`, `cpu_intel` |
| `gpu.js` | GPU NVIDIA y AMD | `gpu_nvidia`, `gpu_amd` |
| `ram.js` | RAM DDR4 16 GB 3200 MHz con y sin RGB | `ram_rgb`, `ram_norgb` |
| `cooler.js` | Cooler de aire y AIO 240 mm, ventilador de 120 mm | `cooler_air`, `cooler_liquid` |
| `case.js` | Gabinete media torre y fuente 750 W | `case_midtower`, `psu_generic` |
| `ssd.js` | SSD M.2 NVMe 2280 y SSD SATA 2.5" | `ssd_m2_nvme`, `ssd_sata_25` |
| `cables.js` | Cables de energía de la GPU (12VHPWR o 2×8 pines) y cables SATA | — |
| `referencia/app.js`, `referencia/index.html` | Visor de prueba. Solo referencia de comportamiento, no es parte del producto | — |

## Datos que exponen

Cada modelo incluye su `model_key` y medidas (formato y socket de placa, longitud de GPU, tamaño de radiador, longitud máxima de GPU del gabinete). Sirven para posicionar y escalar. **Las reglas de compatibilidad usan siempre datos del catálogo, nunca estos valores.**

## Anclajes

- Placa: CPU, GPU (PCIe x16), ranuras de RAM.
- Gabinete: posición de placa, fuente, radiador superior, SSD SATA.

## Pendientes conocidos (resolver en 4.2–4.6)

- Vista frontal del gabinete demasiado oscura.
- Cámara de "SSD solos" demasiado cerca.
- Rótulo de la cubierta de la fuente algo grande.
- Cable de datos SATA cruza un tramo largo y se ve forzado.
- Sin revisión visual: cables de GPU AMD, cables SATA, M.2 montado, seguros de RAM abiertos.
- Los modelos son visuales: la RAM es DDR4 aunque el socket AM5 real solo admite DDR5. La coherencia la garantiza el validador (2.4).
