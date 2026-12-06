# Índice de specs — PC Builder

Un archivo por spec: `<id>-<slug>.md`. Primera línea de cada uno: `# Spec <id> — <título>`.
Buscar uno: `ls specs | grep "^2.4-"`. Buscar referencias: `grep -rl "spec 2.4" .`
Reglas globales (FPS estimado, "dataset", "no verificable", backend única verdad, etc.) viven en `AGENTS.md` §3. No se repiten aquí.
Un spec no empieza hasta que sus dependencias (columna *Requiere*) cumplen su aceptación.

**MVP:** Fase 0, 1.1–1.5, 1.7, 2.1–2.5, 3.1–3.4, 4.1–4.5.
**Segundo entregable:** 1.6, 2.6–2.9, 3.5–3.7, 4.6–4.7.
**Opcional:** Fase 6.
**Fuera de alcance por ahora:** Fase 5 (despliegue). Sin specs.

Anexo: `anexo-A-modelos-3d.md` (aplica a 1.7 y Fase 4).

| ID | Archivo | Título | Requiere |
|---|---|---|---|
| 0.1 | `0.1-repositorio-convenciones.md` | Repositorio y convenciones | — |
| 0.2 | `0.2-entorno-local-contenedores.md` | Entorno local con contenedores | 0.1 |
| 0.3 | `0.3-integracion-continua.md` | Integración continua | 0.1 |
| 1.1 | `1.1-adquisicion-fuentes.md` | Adquisición y congelado de fuentes | 0.1 |
| 1.2 | `1.2-auditoria-campos-compatibilidad.md` | Auditoría de campos de compatibilidad | 1.1 |
| 1.3 | `1.3-normalizacion-nombres.md` | Normalización de nombres | 1.1 |
| 1.4 | `1.4-modelo-datos-migraciones.md` | Modelo de datos y migraciones | 0.2, 1.2 |
| 1.5 | `1.5-carga-catalogo.md` | Carga del catálogo | 1.2, 1.3, 1.4 |
| 1.6 | `1.6-carga-benchmarks-puntajes.md` | Carga de benchmarks y puntajes | 1.3, 1.4, 1.5 |
| 1.7 | `1.7-asignacion-model-key.md` | Asignación de modelo 3D (`model_key`) | 1.5 |
| 2.1 | `2.1-esqueleto-api.md` | Esqueleto de la API | 0.2 |
| 2.2 | `2.2-catalogo-api.md` | Catálogo (API) | 1.5, 1.7, 2.1 |
| 2.3 | `2.3-configuraciones.md` | Configuraciones | 2.2 |
| 2.4 | `2.4-validador-compatibilidad.md` | Validador de compatibilidad | 2.3 |
| 2.5 | `2.5-consumo-fuente-recomendada.md` | Consumo y fuente recomendada | 2.4 |
| 2.6 | `2.6-modelo-estimacion-fps.md` | Modelo de estimación de FPS (offline) | 1.6 |
| 2.7 | `2.7-simulador-fps.md` | Simulador de FPS | 2.6, 2.3 |
| 2.8 | `2.8-costo-beneficio.md` | Costo-beneficio | 2.7 |
| 2.9 | `2.9-reportes-dashboard.md` | Reportes y dashboard | 2.4, 2.7 |
| 3.1 | `3.1-base-aplicacion.md` | Base de la aplicación | 2.1 |
| 3.2 | `3.2-catalogo-web.md` | Catálogo (web) | 2.2, 3.1 |
| 3.3 | `3.3-armador.md` | Armador de configuración | 2.3, 3.2 |
| 3.4 | `3.4-compatibilidad-en-vivo.md` | Compatibilidad en vivo | 2.4, 3.3 |
| 3.5 | `3.5-panel-fps.md` | Panel de FPS | 2.7, 3.4 |
| 3.6 | `3.6-costo-beneficio-comparacion.md` | Costo-beneficio y comparación | 2.8, 3.5 |
| 3.7 | `3.7-dashboard-reporte-web.md` | Dashboard y reporte (web) | 2.9, 3.5 |
| 4.1 | `4.1-integracion-modelos.md` | Integración del paquete de modelos | 3.1 |
| 4.2 | `4.2-escena-base.md` | Escena base | 4.1 |
| 4.3 | `4.3-configuracion-a-modelo.md` | De la configuración al modelo | 1.7, 3.3, 4.2 |
| 4.4 | `4.4-montaje-animado.md` | Montaje animado | 4.3 |
| 4.5 | `4.5-visor-validador.md` | Visor conectado al validador | 2.4, 4.4 |
| 4.6 | `4.6-controles-vista.md` | Controles de vista | 4.4 |
| 4.7 | `4.7-rendimiento-visor.md` | Rendimiento del visor | 4.5 |
| 6.1 | `6.1-precios-en-vivo.md` | Precios en vivo (opcional) | 2.8 |
| 6.2 | `6.2-modelos-3d-mejorados.md` | Modelos 3D mejorados (opcional) | 4.7 |
