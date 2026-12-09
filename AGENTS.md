# AGENTS — PC Builder

Entrada obligatoria. Orquestador y subagentes leen esto primero. Stack en `stack.md`. Specs en `specs/`.

---

 
## 1. Reglas operativas
 
1. **NO crear `.md` nuevos sin pedido.** Sin resúmenes, reportes ni changelogs. Excepciones: §6 de este archivo y `bitacoras/<spec>.md`.
2. **Bitácora por spec** (`bitacoras/2.4.md`): máx 1,500 caracteres. Secciones: Hecho, Decisiones, Verificación, Siguiente.
3. **Leer poco.** Solo spec actual, sus dependencias y su bitácora. No escanear todo `specs/`. Buscar spec: `ls specs | grep "^2.4-"`. Fase cerrada → borrar bitácoras viejas.
4. **Subagentes: tarea corta, una sola cosa.** Ej: "migración tabla componentes (1.4)", "regla 5 del validador (2.4)", "pantalla catálogo (3.2)". Prompt gigante prohibido.
5. **Spec manda.** No inventar reglas ni campos. Dependencia sin cumplir → no empezar. Spec ambiguo o contradictorio → parar y preguntar al orquestador.
6. **Cero datos de piezas en código.** Componentes, precios, FPS, compatibilidades: todo sale de PostgreSQL.
7. **Una rama por spec:** `spec/2.4-validador`. Commit: `feat(api): regla 5 del validador (spec 2.4)`.
   **Todo commit lleva al final el modelo que lo hizo**, como línea aparte (trailer), con el nombre de la tabla de §2 o el nombre real del modelo del orquestador:
```
feat(api): regla 5 del validador (spec 2.4)
 
Modelo: GPT 6 Luna
```
   Orquestador usa su propio nombre (ej. `Modelo: Claude Opus`). Sin trailer, el orquestador rechaza el commit.
8. **Terminado** = criterios de aceptación del spec + comandos de `stack.md` §4 en verde.
 


## 2. Modelos

El **Agente Principal** es arquitecto, coordinador y revisor final. Ejecución operativa se delega así:

| Modelo | Rol | Criterio |
| :--- | :--- | :--- |
| **MiniMax M3.1 Flash** | Coding / formato / testing | Ultra rápido. Tareas mecánicas |
| **DeepSeek V4.1 Flash 1017** | Coding / testing / lectura de specs | Principal para trabajo diario y pruebas |
| **GPT 6 Luna** *(OpenAI o OpenCode Go)* | Módulos / API / UI / visor 3D | Razonamiento sólido: arquitectura, endpoints, vistas |
| **GPT 6.1 Terra Low** | Coding operativo / UI / integración | Ligero. Componentes y pantallas |
| **GPT 6.1 Sol Low** *(solo reserva)* | Coding / lógica acotada / testing | Sub-módulos y pruebas |
| **DeepSeek V4 Pro** *(solo reserva)* | Debug de validador y FPS / SQL crítico | Solo ante bloqueo de reglas o precisión |
| **Qwen4 Max** *(solo reserva)* | Debug / revisión crítica | Solo si falla la batería de 2.4 tras 2 intentos |
| **Hy4 flash Free** (`hy4-flash-free`) | Lectura amplia / UI / borradores | No juez final de compatibilidad ni FPS |
| **Beam Free** (`beam-free`) | Bloques de UI / borradores | Evitar datos sensibles si hay retención |
| **HungerG Free** (`hungerg-free`) | Tareas acotadas / apoyo | Evitar datos sensibles si retiene o entrena |
| **Iceman Contributor Free** (`iceman-contributor-free`) | Tareas puntuales, bajo riesgo | Evitar datos sensibles. Verificar salida con comandos de `stack.md` |

---

## 3. Reglas innegociables

1. **FPS siempre estimado:** rango + etiqueta "Estimado" + confianza (alta/media/baja). Sin datos → "sin datos suficientes". Nunca número inventado.
2. **Fuentes = "dataset"** en UI y reportes. Detalle solo en registro interno.
3. **"No verificable" ≠ compatible.** Falta dato → decir cuál falta.
4. **Backend única verdad.** Web y visor no calculan compatibilidad, consumo ni FPS. Solo muestran lo que dice la API.
5. **Modelo 3D = tipo de pieza, no producto.** Toda pieza tiene `model_key`. Sin regla → genérico de su categoría.
6. **3D solo en navegador.** Sin WebGL → «Visor 3D no disponible», sin vista 2D.
7. **UI y errores en español.** Detalle técnico solo en logs.
8. **Sin login. Sin datos personales.** Eventos de uso anónimos.
9. **Sin secretos en repo.** Todo por variables de entorno.

**Fuera de alcance:** despliegue y producción (Fase 5: VPS, HTTPS, imágenes de producción, respaldos, monitoreo), login/cuentas, carrito/compra, entrenar modelos en la API (FPS es offline, 2.6), precios en vivo (solo Fase 6).

---

## 4. Mapa de documentación

| Archivo / carpeta | Contenido |
| :--- | :--- |
| `stack.md` | Stack, estructura, convenciones, comandos |
| `specs/` | Un archivo por spec: `<id>-<slug>.md`. Empezar por `00-indice.md`. Incluye `anexo-A-modelos-3d.md` |
| `modelos/` | Paquete 3D. Solo lectura. No cambiar apariencia. `referencia/` = solo referencia de comportamiento |
| `bitacoras/` | Una por spec |

---

## 5. Arquitectura resumen

```
datasets congelados → datos/ (Python) → PostgreSQL ← api/ (Rust, OpenAPI) → web/ (TanStack Start + visor 3D)
```

- Esquema: solo `api/` migra. `datos/` carga, nunca crea ni altera tablas.
- FPS: `datos/` calcula offline y publica tabla precalculada. API solo consulta.
- Contrato: API publica OpenAPI. Web genera cliente tipado de ahí.

---

## 6. Estado de fases

> Marcar `[x]` solo con criterios de aceptación cumplidos y comandos de `stack.md` en verde. Nota de estado: máx 2 líneas. Detalle va en `bitacoras/<spec>.md`. No crear otros `.md`.
>
> **MVP:** Fase 0, 1.1–1.5, 1.7, 2.1–2.5, 3.1–3.4, 4.1–4.5. **Segundo entregable:** simulador FPS, costo-beneficio, dashboard.

- [x] **Fase 0 — Fundamentos**
  - [x] 0.1 Repositorio y convenciones
  - [x] 0.2 Entorno local con contenedores
  - [x] 0.3 Integración continua

- [ ] **Fase 1 — Datos**
  - [x] 1.1 Adquisición y congelado de fuentes
  - [x] 1.2 Auditoría de campos de compatibilidad
  - [x] 1.3 Normalización de nombres
  - [x] 1.4 Modelo de datos y migraciones
  - [x] 1.5 Carga del catálogo
  - [x] 1.6 Carga de benchmarks y puntajes
  - [x] 1.7 Asignación de `model_key`
  - [x] 1.7.1 Incorporar modelos 3D faltantes y completar asignaciones pendientes (placas de otras marcas, GPU Intel y variantes de almacenamiento; revisar piezas con atributos desconocidos).

- [ ] **Fase 2 — API (Rust)**
  - [x] 2.1 Esqueleto de la API
  - [x] 2.2 Catálogo
  - [x] 2.3 Configuraciones
  - [x] 2.4 Validador de compatibilidad
  - [x] 2.5 Consumo y fuente recomendada
  - [x] 2.6 Modelo de estimación de FPS (offline)
  - [x] 2.7 Simulador de FPS
  - [x] 2.8 Costo-beneficio
  - [x] 2.9 Reportes y dashboard

- [ ] **Fase 3 — Frontend**
  - [x] 3.1 Base de la aplicación
  - [x] 3.2 Catálogo
  - [x] 3.3 Armador de configuración
    - [ ] Prueba pendiente con usuario nuevo: armar y compartir PC completa en menos de 2 minutos.
  - [x] 3.4 Compatibilidad en vivo
  - [x] 3.5 Panel de FPS
  - [x] 3.6 Costo-beneficio y comparación
  - [x] 3.7 Dashboard y reporte

- [ ] **Fase 4 — Visor 3D**
  - [x] 4.1 Integración del paquete de modelos
  - [x] 4.2 Escena base
    - [ ] Validación visual del usuario pendiente: WebGL, cámaras, mouse y tacto.
  - [x] 4.3 De la configuración al modelo
    - [ ] Validación y corrección visual pendiente a cargo del usuario.
  - [x] 4.4 Montaje animado
    - [ ] Validación/corrección visual pendiente a cargo del usuario.
  - [x] 4.5 Visor conectado al validador
    - [ ] Validación/corrección visual pendiente a cargo del usuario.
- [x] 4.6 Controles de vista
  - [ ] Validación y corrección visual pendiente a cargo del usuario.
- [x] 4.7 Rendimiento del visor (criterios ajustados aprobados)
  - [ ] Medición física en portátil promedio y móvil de gama media.
  - [ ] Validación/corrección visual a cargo del usuario.

- **Fase 5 — Despliegue:** fuera de alcance por ahora. No tocar. Sin specs.

- [ ] **Fase 6 — Opcional**
  - [ ] 6.1 Precios en vivo
  - [ ] 6.2 Modelos 3D mejorados

---

## 7. Flujo del orquestador

Orquestador no programa. Reparte, revisa, integra. Subagentes programan.

1. **Leer:** `AGENTS.md`, `stack.md`, `specs/00-indice.md` y §6.
2. **Elegir specs listos:** sin marcar y con dependencias en `[x]`. Máx 1 subagente por carpeta (`api/`, `web/`, `datos/`). Máx 3 a la vez.
3. **Aislar:** un `git worktree` y una rama `spec/<id>-<slug>` por subagente. Nunca dos en el mismo checkout.
4. **Encargar:** una tarea corta por subagente, con este formato:
   ```
   Spec: 2.4
   Leer: specs/2.4-*.md, specs/2.3-*.md, bitacoras/2.3.md
   Carpeta permitida: api/ (no tocar otras)
   Modelo: según §2
   Verificar: comandos de api/ en stack.md §4
   Entregar: commit con (spec 2.4), bitácora, reporte de máx 5 líneas
   ```
5. **Subagente:** implementa, corre los comandos de `stack.md` §4, escribe `bitacoras/<spec>.md`, commitea, reporta.
6. **Revisar:** criterios de aceptación del spec cumplidos. Diff solo dentro de su carpeta. Reglas de §3 respetadas. Si falla, devolver con el error exacto. Dos fallos seguidos → pasar a modelo de reserva (§2).
7. **Integrar:** merge a la rama principal solo con CI verde. Solo el orquestador marca `[x]` en §6.
8. **Migraciones:** un solo subagente en `api/` a la vez.
9. **Bloqueo:** spec ambiguo o contradictorio → preguntar al usuario. No decidir solo.
10. **Repetir** desde 2. Al cerrar una fase, borrar bitácoras viejas.
