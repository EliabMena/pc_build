//! Reglas del validador de compatibilidad (spec 2.4).
//!
//! La evaluación es pura: recibe las piezas ya cargadas del catálogo y no
//! consulta PostgreSQL. Un dato ausente produce `no_verificable` e indica qué
//! falta; nunca se supone un valor.

use std::collections::BTreeMap;

use crate::catalog::Category;

use super::{
    consumption::{self, Medians},
    model::{
        CompatibilityMeasurements, CompatibilityReport, CompatibilityResult, ComponentRef,
        OverallStatus, Severity,
    },
};

/// Códigos estables de cada comprobación, tal como los publica el validador.
const CPU_SOCKET: &str = "cpu_socket";
const MEMORY_TYPE: &str = "memory_type";
const MEMORY_MODULES: &str = "memory_modules";
const MEMORY_CAPACITY: &str = "memory_capacity";
const CASE_FORM_FACTOR: &str = "case_form_factor";
const GPU_LENGTH: &str = "gpu_length";
const COOLER_CLEARANCE: &str = "cooler_clearance";
const COOLER_SOCKET: &str = "cooler_socket";
const PSU_POWER: &str = "psu_power";
const PSU_CONNECTORS: &str = "psu_connectors";
const STORAGE_SLOTS: &str = "storage_slots";
const M2_SLOTS: &str = "m2_slots";
const SATA_PORTS: &str = "sata_ports";
const INTEGRATED_GRAPHICS: &str = "integrated_graphics";

/// Pares `(regla, código)` que emite este validador.
///
/// El dashboard solo publica errores de esta lista (spec 2.9). Un evento con
/// otro par se descarta: el formato del texto no basta para decidir.
pub(crate) const CANONICAL_CODES: &[(u8, &str)] = &[
    (1, CPU_SOCKET),
    (2, MEMORY_TYPE),
    (3, MEMORY_MODULES),
    (3, MEMORY_CAPACITY),
    (4, CASE_FORM_FACTOR),
    (5, GPU_LENGTH),
    (6, COOLER_CLEARANCE),
    (7, COOLER_SOCKET),
    (8, PSU_POWER),
    (9, PSU_CONNECTORS),
    (10, STORAGE_SLOTS),
    (10, M2_SLOTS),
    (10, SATA_PORTS),
    (11, INTEGRATED_GRAPHICS),
];

/// Indica si el par pertenece al conjunto canónico del validador.
pub(crate) fn is_canonical_code(rule: u8, code: &str) -> bool {
    CANONICAL_CODES
        .iter()
        .any(|&(canonical_rule, canonical_code)| canonical_rule == rule && canonical_code == code)
}

/// Conectores por pieza: `(tipo, cantidad)`.
pub(crate) type Connectors = BTreeMap<i64, Vec<(String, i16)>>;

/// CPU con los datos que usan las reglas.
#[derive(Debug, Clone)]
pub(crate) struct Cpu {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) socket: Option<String>,
    pub(crate) tdp_w: Option<i32>,
    pub(crate) integrated_graphics: Option<String>,
}

/// Placa madre con los datos que usan las reglas.
#[derive(Debug, Clone)]
pub(crate) struct Motherboard {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) socket: Option<String>,
    pub(crate) memory_type: Option<String>,
    pub(crate) form_factor: Option<String>,
    pub(crate) memory_slots: Option<i16>,
    pub(crate) max_memory_gb: Option<i32>,
    pub(crate) m2_slots: Option<i16>,
    pub(crate) sata_ports: Option<i16>,
}

/// Kit de memoria con la cantidad elegida.
#[derive(Debug, Clone)]
pub(crate) struct Memory {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) quantity: i16,
    pub(crate) memory_type: Option<String>,
    pub(crate) module_count: Option<i16>,
    pub(crate) capacity_gb: Option<i32>,
}

/// GPU con los datos que usan las reglas.
#[derive(Debug, Clone)]
pub(crate) struct Gpu {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) length_mm: Option<i32>,
    pub(crate) power_consumption_w: Option<i32>,
}

/// Gabinete con los datos que usan las reglas.
#[derive(Debug, Clone)]
pub(crate) struct Case {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) supported_motherboard_form_factors: Option<Vec<String>>,
    pub(crate) max_gpu_length_mm: Option<i32>,
    pub(crate) max_cooler_height_mm: Option<i32>,
    pub(crate) supported_radiators_mm: Option<Vec<i32>>,
}

/// Fuente con los datos que usan las reglas.
#[derive(Debug, Clone)]
pub(crate) struct Psu {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) wattage_w: Option<i32>,
}

/// Cooler con los datos que usan las reglas.
#[derive(Debug, Clone)]
pub(crate) struct Cooler {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) cooler_type: Option<String>,
    pub(crate) air_height_mm: Option<i32>,
    pub(crate) radiator_size_mm: Option<i32>,
    pub(crate) supported_sockets: Option<Vec<String>>,
}

/// Unidad de almacenamiento con la cantidad elegida.
#[derive(Debug, Clone)]
pub(crate) struct Storage {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) quantity: i16,
    pub(crate) interface: Option<String>,
    pub(crate) form_factor: Option<String>,
}

/// Piezas de la configuración, ya cargadas del catálogo.
#[derive(Debug, Clone, Default)]
pub(crate) struct Parts {
    pub(crate) cpu: Option<Cpu>,
    pub(crate) motherboard: Option<Motherboard>,
    pub(crate) memory: Option<Memory>,
    pub(crate) gpu: Option<Gpu>,
    pub(crate) case: Option<Case>,
    pub(crate) psu: Option<Psu>,
    pub(crate) cooler: Option<Cooler>,
    pub(crate) storage: Vec<Storage>,
}

impl Cpu {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Cpu,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

impl Motherboard {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Motherboard,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

impl Memory {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Memory,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

impl Gpu {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Gpu,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

impl Case {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Case,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

impl Psu {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Psu,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

impl Cooler {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Cooler,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

impl Storage {
    fn reference(&self) -> ComponentRef {
        ComponentRef {
            category: Category::Storage,
            component_id: self.id,
            name: self.name.clone(),
        }
    }
}

/// Evalúa todas las reglas aplicables y arma el informe.
pub(crate) fn evaluate(
    parts: &Parts,
    connectors: &Connectors,
    medians: &Medians,
) -> CompatibilityReport {
    let mut results = Vec::new();

    rule_socket(parts, &mut results);
    rule_memory_type(parts, &mut results);
    rule_memory_capacity(parts, &mut results);
    rule_form_factor(parts, &mut results);
    rule_gpu_length(parts, &mut results);
    rule_cooler_space(parts, &mut results);
    rule_cooler_socket(parts, &mut results);
    rule_psu_power(parts, &mut results);
    rule_psu_connectors(parts, connectors, &mut results);
    rule_storage_slots(parts, &mut results);
    rule_integrated_graphics(parts, &mut results);

    let measurements = measurements(parts);
    let missing_required = required_category_missing(parts);

    let has_error = results
        .iter()
        .any(|result| result.severity == Severity::Error);
    let has_warning = results
        .iter()
        .any(|result| result.severity == Severity::Advertencia);
    let has_unknown = results
        .iter()
        .any(|result| result.severity == Severity::NoVerificable);

    let status = if has_error {
        OverallStatus::Incompatible
    } else if missing_required || has_unknown {
        OverallStatus::Incompleta
    } else if has_warning {
        OverallStatus::CompatibleConAdvertencias
    } else {
        OverallStatus::Compatible
    };

    CompatibilityReport {
        status,
        results,
        measurements,
        consumption: consumption::estimate(parts, medians),
    }
}

fn result(
    rule: u8,
    code: &str,
    severity: Severity,
    components: Vec<ComponentRef>,
    message: String,
) -> CompatibilityResult {
    CompatibilityResult {
        rule,
        code: code.to_owned(),
        severity,
        components,
        message,
        missing_data: Vec::new(),
    }
}

fn info(
    rule: u8,
    code: &str,
    components: Vec<ComponentRef>,
    message: String,
) -> CompatibilityResult {
    result(rule, code, Severity::Informacion, components, message)
}

fn unknown(
    rule: u8,
    code: &str,
    components: Vec<ComponentRef>,
    missing_data: Vec<&str>,
    message: String,
) -> CompatibilityResult {
    let mut result = result(rule, code, Severity::NoVerificable, components, message);
    result.missing_data = missing_data.into_iter().map(str::to_owned).collect();
    result
}

fn same(left: &str, right: &str) -> bool {
    left.trim().eq_ignore_ascii_case(right.trim())
}

/// Regla 1: socket del CPU = socket de la placa.
fn rule_socket(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let (Some(cpu), Some(motherboard)) = (parts.cpu.as_ref(), parts.motherboard.as_ref()) else {
        return;
    };
    let components = vec![cpu.reference(), motherboard.reference()];

    let result = match (cpu.socket.as_deref(), motherboard.socket.as_deref()) {
        (Some(cpu_socket), Some(board_socket)) if same(cpu_socket, board_socket) => info(
            1,
            CPU_SOCKET,
            components,
            format!("El CPU y la placa comparten el socket {board_socket}."),
        ),
        (Some(cpu_socket), Some(board_socket)) => result(
            1,
            CPU_SOCKET,
            Severity::Error,
            components,
            format!(
                "El socket del CPU ({cpu_socket}) no coincide con el de la placa ({board_socket})."
            ),
        ),
        (None, _) => unknown(
            1,
            CPU_SOCKET,
            components,
            vec!["socket del CPU"],
            "No se puede verificar el socket: falta el socket del CPU.".to_owned(),
        ),
        (_, None) => unknown(
            1,
            CPU_SOCKET,
            components,
            vec!["socket de la placa"],
            "No se puede verificar el socket: falta el socket de la placa.".to_owned(),
        ),
    };
    out.push(result);
}

/// Regla 2: el tipo de RAM coincide con el que admite la placa.
fn rule_memory_type(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let (Some(motherboard), Some(memory)) = (parts.motherboard.as_ref(), parts.memory.as_ref())
    else {
        return;
    };
    let components = vec![motherboard.reference(), memory.reference()];

    let result = match (
        motherboard.memory_type.as_deref(),
        memory.memory_type.as_deref(),
    ) {
        (Some(board_type), Some(memory_type)) if same(board_type, memory_type) => info(
            2,
            MEMORY_TYPE,
            components,
            format!("La memoria es {memory_type} y la placa la admite."),
        ),
        (Some(board_type), Some(memory_type)) => result(
            2,
            MEMORY_TYPE,
            Severity::Error,
            components,
            format!("La memoria es {memory_type} y la placa admite {board_type}."),
        ),
        (None, _) => unknown(
            2,
            MEMORY_TYPE,
            components,
            vec!["tipo de memoria de la placa"],
            "No se puede verificar el tipo de memoria: falta el tipo que admite la placa."
                .to_owned(),
        ),
        (_, None) => unknown(
            2,
            MEMORY_TYPE,
            components,
            vec!["tipo de memoria del kit"],
            "No se puede verificar el tipo de memoria: falta el tipo del kit.".to_owned(),
        ),
    };
    out.push(result);
}

/// Regla 3: módulos ≤ ranuras y capacidad total ≤ máximo de la placa.
fn rule_memory_capacity(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let (Some(motherboard), Some(memory)) = (parts.motherboard.as_ref(), parts.memory.as_ref())
    else {
        return;
    };
    let components = vec![motherboard.reference(), memory.reference()];

    let modules = memory
        .module_count
        .map(|count| i32::from(count) * i32::from(memory.quantity));
    let modules_result = match (modules, motherboard.memory_slots) {
        (Some(modules), Some(slots)) if modules > i32::from(slots) => result(
            3,
            MEMORY_MODULES,
            Severity::Error,
            components.clone(),
            format!(
                "La configuración usa {modules} módulos de RAM y la placa solo tiene {slots} ranuras."
            ),
        ),
        (Some(modules), Some(slots)) => info(
            3,
            MEMORY_MODULES,
            components.clone(),
            format!("Los {modules} módulos de RAM caben en las {slots} ranuras de la placa."),
        ),
        (None, _) => unknown(
            3,
            MEMORY_MODULES,
            components.clone(),
            vec!["cantidad de módulos del kit de memoria"],
            "No se puede verificar la cantidad de módulos: falta la cantidad de módulos del kit."
                .to_owned(),
        ),
        (_, None) => unknown(
            3,
            MEMORY_MODULES,
            components.clone(),
            vec!["ranuras de memoria de la placa"],
            "No se puede verificar la cantidad de módulos: faltan las ranuras de la placa."
                .to_owned(),
        ),
    };
    out.push(modules_result);

    let capacity = memory
        .capacity_gb
        .map(|capacity| i64::from(capacity) * i64::from(memory.quantity));
    let capacity_result = match (capacity, motherboard.max_memory_gb) {
        (Some(capacity), Some(maximum)) if capacity > i64::from(maximum) => result(
            3,
            MEMORY_CAPACITY,
            Severity::Error,
            components.clone(),
            format!(
                "La capacidad total de {capacity} GB supera el máximo de {maximum} GB de la placa."
            ),
        ),
        (Some(capacity), Some(maximum)) => info(
            3,
            MEMORY_CAPACITY,
            components,
            format!(
                "La capacidad total de {capacity} GB no supera el máximo de {maximum} GB de la placa."
            ),
        ),
        (None, _) => unknown(
            3,
            MEMORY_CAPACITY,
            components.clone(),
            vec!["capacidad del kit de memoria"],
            "No se puede verificar la capacidad: falta la capacidad del kit.".to_owned(),
        ),
        (_, None) => unknown(
            3,
            MEMORY_CAPACITY,
            components,
            vec!["capacidad máxima de memoria de la placa"],
            "No se puede verificar la capacidad: falta el máximo de memoria de la placa."
                .to_owned(),
        ),
    };
    out.push(capacity_result);
}

/// Regla 4: el formato de la placa está admitido por el gabinete.
fn rule_form_factor(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let (Some(motherboard), Some(case)) = (parts.motherboard.as_ref(), parts.case.as_ref()) else {
        return;
    };
    let components = vec![motherboard.reference(), case.reference()];

    let result = match (
        motherboard.form_factor.as_deref(),
        case.supported_motherboard_form_factors.as_deref(),
    ) {
        (Some(form_factor), Some(supported)) => {
            if supported.iter().any(|value| same(value, form_factor)) {
                info(
                    4,
                    CASE_FORM_FACTOR,
                    components,
                    format!("El gabinete admite el formato {form_factor} de la placa."),
                )
            } else {
                result(
                    4,
                    CASE_FORM_FACTOR,
                    Severity::Error,
                    components,
                    format!("El gabinete no admite el formato {form_factor} de la placa."),
                )
            }
        }
        (None, _) => unknown(
            4,
            CASE_FORM_FACTOR,
            components,
            vec!["formato de la placa"],
            "No se puede verificar el formato: falta el formato de la placa.".to_owned(),
        ),
        (_, None) => unknown(
            4,
            CASE_FORM_FACTOR,
            components,
            vec!["formatos de placa admitidos por el gabinete"],
            "No se puede verificar el formato: faltan los formatos que admite el gabinete."
                .to_owned(),
        ),
    };
    out.push(result);
}

/// Regla 5: longitud de la GPU ≤ máximo del gabinete.
fn rule_gpu_length(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let (Some(gpu), Some(case)) = (parts.gpu.as_ref(), parts.case.as_ref()) else {
        return;
    };
    let components = vec![gpu.reference(), case.reference()];

    let result = match (gpu.length_mm, case.max_gpu_length_mm) {
        (Some(length), Some(maximum)) if length > maximum => result(
            5,
            GPU_LENGTH,
            Severity::Error,
            components,
            format!(
                "La GPU mide {length} mm y el gabinete admite hasta {maximum} mm: sobresale {} mm.",
                length - maximum
            ),
        ),
        (Some(length), Some(maximum)) => info(
            5,
            GPU_LENGTH,
            components,
            format!(
                "La GPU mide {length} mm y el gabinete admite hasta {maximum} mm: deja {} mm de holgura.",
                maximum - length
            ),
        ),
        (None, _) => unknown(
            5,
            GPU_LENGTH,
            components,
            vec!["longitud de la GPU"],
            "No se puede verificar la longitud: falta la longitud de la GPU.".to_owned(),
        ),
        (_, None) => unknown(
            5,
            GPU_LENGTH,
            components,
            vec!["longitud máxima de la GPU del gabinete"],
            "No se puede verificar la longitud: falta la longitud máxima del gabinete.".to_owned(),
        ),
    };
    out.push(result);
}

/// Regla 6: el cooler cabe y, si es líquido, el radiador está admitido.
fn rule_cooler_space(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let (Some(cooler), Some(case)) = (parts.cooler.as_ref(), parts.case.as_ref()) else {
        return;
    };
    let components = vec![cooler.reference(), case.reference()];

    let result = match cooler.cooler_type.as_deref() {
        Some("air") => match (cooler.air_height_mm, case.max_cooler_height_mm) {
            (Some(height), Some(maximum)) if height > maximum => result(
                6,
                COOLER_CLEARANCE,
                Severity::Error,
                components,
                format!(
                    "El cooler de aire mide {height} mm y el gabinete admite hasta {maximum} mm."
                ),
            ),
            (Some(height), Some(maximum)) => info(
                6,
                COOLER_CLEARANCE,
                components,
                format!(
                    "El cooler de aire mide {height} mm y cabe en los {maximum} mm del gabinete."
                ),
            ),
            (None, _) => unknown(
                6,
                COOLER_CLEARANCE,
                components,
                vec!["altura del cooler de aire"],
                "No se puede verificar la altura: falta la altura del cooler.".to_owned(),
            ),
            (_, None) => unknown(
                6,
                COOLER_CLEARANCE,
                components,
                vec!["altura máxima de cooler del gabinete"],
                "No se puede verificar la altura: falta la altura máxima del gabinete.".to_owned(),
            ),
        },
        Some("liquid") => match (
            cooler.radiator_size_mm,
            case.supported_radiators_mm.as_deref(),
        ) {
            (Some(size), Some(supported)) => {
                if supported.contains(&size) {
                    info(
                        6,
                        COOLER_CLEARANCE,
                        components,
                        format!("El gabinete admite el radiador de {size} mm."),
                    )
                } else {
                    result(
                        6,
                        COOLER_CLEARANCE,
                        Severity::Error,
                        components,
                        format!("El gabinete no admite un radiador de {size} mm."),
                    )
                }
            }
            (None, _) => unknown(
                6,
                COOLER_CLEARANCE,
                components,
                vec!["tamaño del radiador del cooler"],
                "No se puede verificar el radiador: falta su tamaño.".to_owned(),
            ),
            (_, None) => unknown(
                6,
                COOLER_CLEARANCE,
                components,
                vec!["tamaños de radiador admitidos por el gabinete"],
                "No se puede verificar el radiador: faltan los tamaños que admite el gabinete."
                    .to_owned(),
            ),
        },
        _ => unknown(
            6,
            COOLER_CLEARANCE,
            components,
            vec!["tipo de cooler"],
            "No se puede verificar el espacio del cooler: falta su tipo.".to_owned(),
        ),
    };
    out.push(result);
}

/// Regla 7: el cooler admite el socket del CPU.
fn rule_cooler_socket(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let (Some(cooler), Some(cpu)) = (parts.cooler.as_ref(), parts.cpu.as_ref()) else {
        return;
    };
    let components = vec![cooler.reference(), cpu.reference()];

    let result = match (cooler.supported_sockets.as_deref(), cpu.socket.as_deref()) {
        (Some(supported), Some(socket)) => {
            if supported.iter().any(|value| same(value, socket)) {
                info(
                    7,
                    COOLER_SOCKET,
                    components,
                    format!("El cooler admite el socket {socket}."),
                )
            } else {
                result(
                    7,
                    COOLER_SOCKET,
                    Severity::Error,
                    components,
                    format!("El cooler no admite el socket {socket}."),
                )
            }
        }
        (None, _) => unknown(
            7,
            COOLER_SOCKET,
            components,
            vec!["sockets admitidos por el cooler"],
            "No se puede verificar el socket del cooler: faltan los sockets que admite.".to_owned(),
        ),
        (_, None) => unknown(
            7,
            COOLER_SOCKET,
            components,
            vec!["socket del CPU"],
            "No se puede verificar el socket del cooler: falta el socket del CPU.".to_owned(),
        ),
    };
    out.push(result);
}

/// Regla 8: potencia de la fuente ≥ consumo estimado + margen del 20 %.
fn rule_psu_power(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let Some(psu) = parts.psu.as_ref() else {
        return;
    };
    let mut components = vec![psu.reference()];
    if let Some(cpu) = parts.cpu.as_ref() {
        components.push(cpu.reference());
    }
    if let Some(gpu) = parts.gpu.as_ref() {
        components.push(gpu.reference());
    }

    let Some(wattage) = psu.wattage_w else {
        out.push(unknown(
            8,
            PSU_POWER,
            components,
            vec!["potencia de la fuente"],
            "No se puede verificar la potencia: falta la potencia de la fuente.".to_owned(),
        ));
        return;
    };

    let consumption = match consumption::exact(parts) {
        Ok(consumption) => consumption,
        Err(missing) => {
            out.push(unknown(
                8,
                PSU_POWER,
                components,
                missing,
                "No se puede verificar la potencia: falta el consumo estimado.".to_owned(),
            ));
            return;
        }
    };

    let wattage = i64::from(wattage);
    let margin = wattage - consumption;
    let required = (consumption * (100 + consumption::SAFETY_MARGIN_PERCENT) + 99) / 100;

    let result = if wattage < consumption {
        result(
            8,
            PSU_POWER,
            Severity::Error,
            components,
            format!("La fuente de {wattage} W no alcanza el consumo estimado de {consumption} W."),
        )
    } else if wattage < required {
        result(
            8,
            PSU_POWER,
            Severity::Advertencia,
            components,
            format!(
                "La fuente de {wattage} W deja {margin} W de margen sobre {consumption} W; con el \
                 {} % de seguridad faltan {} W.",
                consumption::SAFETY_MARGIN_PERCENT,
                required - wattage
            ),
        )
    } else {
        info(
            8,
            PSU_POWER,
            components,
            format!(
                "La fuente de {wattage} W deja {margin} W de margen sobre {consumption} W estimados."
            ),
        )
    };
    out.push(result);
}

/// Regla 9: la fuente tiene los conectores que pide la GPU.
fn rule_psu_connectors(parts: &Parts, connectors: &Connectors, out: &mut Vec<CompatibilityResult>) {
    let (Some(gpu), Some(psu)) = (parts.gpu.as_ref(), parts.psu.as_ref()) else {
        return;
    };
    let components = vec![gpu.reference(), psu.reference()];

    let requested = connectors.get(&gpu.id).map(Vec::as_slice).unwrap_or(&[]);
    if requested.is_empty() {
        out.push(unknown(
            9,
            PSU_CONNECTORS,
            components,
            vec!["conectores de energía que pide la GPU"],
            "No se puede verificar los conectores: falta lo que pide la GPU.".to_owned(),
        ));
        return;
    }

    let offered = connectors.get(&psu.id).map(Vec::as_slice).unwrap_or(&[]);
    if offered.is_empty() {
        out.push(unknown(
            9,
            PSU_CONNECTORS,
            components,
            vec!["conectores de energía que ofrece la fuente"],
            "No se puede verificar los conectores: falta lo que ofrece la fuente.".to_owned(),
        ));
        return;
    }

    let mut missing = Vec::new();
    for (kind, needed) in requested {
        let available: i64 = offered
            .iter()
            .filter(|(offered_kind, _)| same(offered_kind, kind))
            .map(|(_, quantity)| i64::from(*quantity))
            .sum();
        let needed = i64::from(*needed);
        if available < needed {
            missing.push(format!("{}× {kind}", needed - available));
        }
    }

    let result = if missing.is_empty() {
        info(
            9,
            PSU_CONNECTORS,
            components,
            "La fuente tiene los conectores que pide la GPU.".to_owned(),
        )
    } else {
        result(
            9,
            PSU_CONNECTORS,
            Severity::Error,
            components,
            format!(
                "La fuente no tiene los conectores que pide la GPU: {}.",
                missing.join(", ")
            ),
        )
    };
    out.push(result);
}

/// Regla 10: unidades M.2 ≤ ranuras M.2; unidades SATA ≤ puertos SATA.
fn rule_storage_slots(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    let Some(motherboard) = parts.motherboard.as_ref() else {
        return;
    };
    if parts.storage.is_empty() {
        return;
    }

    let mut m2 = Vec::new();
    let mut sata = Vec::new();
    let mut unknown_kind = Vec::new();
    for storage in &parts.storage {
        if storage.form_factor.as_deref() == Some("m2") {
            m2.push(storage);
        } else if storage.interface.as_deref() == Some("sata") {
            sata.push(storage);
        } else {
            unknown_kind.push(storage);
        }
    }

    if !unknown_kind.is_empty() {
        let mut components = vec![motherboard.reference()];
        components.extend(unknown_kind.iter().map(|storage| storage.reference()));
        out.push(unknown(
            10,
            STORAGE_SLOTS,
            components,
            vec!["formato o interfaz de la unidad de almacenamiento"],
            "No se puede verificar el almacenamiento: falta el formato o la interfaz de una unidad."
                .to_owned(),
        ));
    }

    if !m2.is_empty() {
        let units: i64 = m2.iter().map(|storage| i64::from(storage.quantity)).sum();
        let mut components = vec![motherboard.reference()];
        components.extend(m2.iter().map(|storage| storage.reference()));
        out.push(slots_result(
            motherboard.m2_slots.map(i64::from),
            units,
            M2_SLOTS,
            components,
            "M.2",
            "ranuras M.2 de la placa",
        ));
    }

    if !sata.is_empty() {
        let units: i64 = sata.iter().map(|storage| i64::from(storage.quantity)).sum();
        let mut components = vec![motherboard.reference()];
        components.extend(sata.iter().map(|storage| storage.reference()));
        out.push(slots_result(
            motherboard.sata_ports.map(i64::from),
            units,
            SATA_PORTS,
            components,
            "SATA",
            "puertos SATA de la placa",
        ));
    }
}

fn slots_result(
    available: Option<i64>,
    units: i64,
    code: &str,
    components: Vec<ComponentRef>,
    kind: &str,
    missing: &str,
) -> CompatibilityResult {
    let slots = if code == M2_SLOTS {
        "ranuras M.2"
    } else {
        "puertos SATA"
    };
    match available {
        Some(available) if units > available => result(
            10,
            code,
            Severity::Error,
            components,
            format!("Hay {units} unidades {kind} y la placa solo tiene {available} {slots}."),
        ),
        Some(available) => info(
            10,
            code,
            components,
            format!("Las {units} unidades {kind} caben en los {available} disponibles."),
        ),
        None => unknown(
            10,
            code,
            components,
            vec![missing],
            format!("No se puede verificar el almacenamiento: faltan los {missing}."),
        ),
    }
}

/// Regla 11: sin GPU dedicada y CPU sin gráficos integrados no hay imagen.
fn rule_integrated_graphics(parts: &Parts, out: &mut Vec<CompatibilityResult>) {
    if parts.gpu.is_some() {
        return;
    }
    let Some(cpu) = parts.cpu.as_ref() else {
        return;
    };
    let components = vec![cpu.reference()];

    let result = match cpu.integrated_graphics.as_deref() {
        Some(value) if value.trim().eq_ignore_ascii_case("false") => result(
            11,
            INTEGRATED_GRAPHICS,
            Severity::Error,
            components,
            "No hay GPU dedicada y el CPU no tiene gráficos integrados: no habrá imagen."
                .to_owned(),
        ),
        Some(value) if !value.trim().is_empty() => info(
            11,
            INTEGRATED_GRAPHICS,
            components,
            "No hay GPU dedicada; se usarán los gráficos integrados del CPU.".to_owned(),
        ),
        _ => unknown(
            11,
            INTEGRATED_GRAPHICS,
            components,
            vec!["gráficos integrados del CPU"],
            "No se puede verificar la imagen: faltan los gráficos integrados del CPU.".to_owned(),
        ),
    };
    out.push(result);
}

fn measurements(parts: &Parts) -> CompatibilityMeasurements {
    let gpu_clearance_mm = match (parts.gpu.as_ref(), parts.case.as_ref()) {
        (Some(gpu), Some(case)) => gpu
            .length_mm
            .zip(case.max_gpu_length_mm)
            .map(|(length, maximum)| maximum - length),
        _ => None,
    };

    let psu_margin_w = match (parts.psu.as_ref(), consumption::exact(parts)) {
        (Some(psu), Ok(consumption)) => psu.wattage_w.map(|wattage| {
            (i64::from(wattage) - consumption).clamp(i64::from(i32::MIN), i64::from(i32::MAX))
                as i32
        }),
        _ => None,
    };

    CompatibilityMeasurements {
        gpu_clearance_mm,
        psu_margin_w,
    }
}

fn required_category_missing(parts: &Parts) -> bool {
    parts.motherboard.is_none()
        || parts.cpu.is_none()
        || parts.memory.is_none()
        || parts.cooler.is_none()
        || parts.psu.is_none()
        || parts.case.is_none()
        || parts.storage.is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cpu() -> Cpu {
        Cpu {
            id: 1,
            name: "Ryzen 7 9800X3D".to_owned(),
            socket: Some("am5".to_owned()),
            tdp_w: Some(120),
            integrated_graphics: Some("Radeon Graphics".to_owned()),
        }
    }

    fn motherboard() -> Motherboard {
        Motherboard {
            id: 2,
            name: "ROG Strix B650".to_owned(),
            socket: Some("AM5".to_owned()),
            memory_type: Some("ddr5".to_owned()),
            form_factor: Some("atx".to_owned()),
            memory_slots: Some(4),
            max_memory_gb: Some(128),
            m2_slots: Some(2),
            sata_ports: Some(4),
        }
    }

    fn memory() -> Memory {
        Memory {
            id: 3,
            name: "Vengeance DDR5 32GB".to_owned(),
            quantity: 2,
            memory_type: Some("ddr5".to_owned()),
            module_count: Some(2),
            capacity_gb: Some(32),
        }
    }

    fn gpu() -> Gpu {
        Gpu {
            id: 4,
            name: "GeForce RTX 4070".to_owned(),
            length_mm: Some(300),
            power_consumption_w: Some(200),
        }
    }

    fn case() -> Case {
        Case {
            id: 5,
            name: "Lancool 216".to_owned(),
            supported_motherboard_form_factors: Some(vec![
                "atx".to_owned(),
                "micro_atx".to_owned(),
            ]),
            max_gpu_length_mm: Some(400),
            max_cooler_height_mm: Some(165),
            supported_radiators_mm: Some(vec![240, 360]),
        }
    }

    fn psu() -> Psu {
        Psu {
            id: 6,
            name: "RM750".to_owned(),
            wattage_w: Some(750),
        }
    }

    fn cooler() -> Cooler {
        Cooler {
            id: 7,
            name: "NH-D15".to_owned(),
            cooler_type: Some("air".to_owned()),
            air_height_mm: Some(160),
            radiator_size_mm: None,
            supported_sockets: Some(vec!["am5".to_owned(), "lga1700".to_owned()]),
        }
    }

    fn storage_nvme(id: i64, quantity: i16) -> Storage {
        Storage {
            id,
            name: format!("SSD M.2 {id}"),
            quantity,
            interface: Some("nvme".to_owned()),
            form_factor: Some("m2".to_owned()),
        }
    }

    fn storage_sata(id: i64, quantity: i16) -> Storage {
        Storage {
            id,
            name: format!("SSD SATA {id}"),
            quantity,
            interface: Some("sata".to_owned()),
            form_factor: Some("2.5".to_owned()),
        }
    }

    fn parts() -> Parts {
        Parts {
            cpu: Some(cpu()),
            motherboard: Some(motherboard()),
            memory: Some(memory()),
            gpu: Some(gpu()),
            case: Some(case()),
            psu: Some(psu()),
            cooler: Some(cooler()),
            storage: vec![storage_nvme(8, 2), storage_sata(9, 2)],
        }
    }

    fn connectors() -> Connectors {
        let mut map = Connectors::new();
        map.insert(4, vec![("8_pin_pcie".to_owned(), 1)]);
        map.insert(6, vec![("8_pin_pcie".to_owned(), 2)]);
        map
    }

    fn result<'a>(
        report: &'a CompatibilityReport,
        rule: u8,
        code: &str,
    ) -> &'a CompatibilityResult {
        report
            .results
            .iter()
            .find(|result| result.rule == rule && result.code == code)
            .unwrap_or_else(|| panic!("falta el resultado {rule}/{code}"))
    }

    #[test]
    fn una_configuracion_valida_es_compatible() {
        let report = evaluate(&parts(), &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Compatible);
        assert!(
            report
                .results
                .iter()
                .all(|result| result.severity == Severity::Informacion),
            "una configuración válida no debe tener errores ni avisos: {:?}",
            report.results
        );
        assert_eq!(report.measurements.gpu_clearance_mm, Some(100));
        assert_eq!(report.measurements.psu_margin_w, Some(335));
    }

    #[test]
    fn el_socket_distinto_es_error() {
        let mut parts = parts();
        if let Some(cpu) = parts.cpu.as_mut() {
            cpu.socket = Some("lga1700".to_owned());
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        let socket = result(&report, 1, CPU_SOCKET);
        assert_eq!(socket.severity, Severity::Error);
        assert!(socket.message.contains("lga1700"));
        assert_eq!(socket.components.len(), 2);
    }

    #[test]
    fn el_tipo_de_memoria_distinto_es_error() {
        let mut parts = parts();
        if let Some(motherboard) = parts.motherboard.as_mut() {
            motherboard.memory_type = Some("ddr4".to_owned());
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(result(&report, 2, MEMORY_TYPE).severity, Severity::Error);
    }

    #[test]
    fn los_modulos_y_la_capacidad_se_comparan_con_la_placa() {
        let mut parts = parts();
        if let Some(motherboard) = parts.motherboard.as_mut() {
            motherboard.memory_slots = Some(2);
            motherboard.max_memory_gb = Some(32);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(result(&report, 3, MEMORY_MODULES).severity, Severity::Error);
        assert_eq!(
            result(&report, 3, MEMORY_CAPACITY).severity,
            Severity::Error
        );
    }

    #[test]
    fn el_formato_de_placa_debe_caber_en_el_gabinete() {
        let mut parts = parts();
        if let Some(case) = parts.case.as_mut() {
            case.supported_motherboard_form_factors = Some(vec!["micro_atx".to_owned()]);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(
            result(&report, 4, CASE_FORM_FACTOR).severity,
            Severity::Error
        );
    }

    #[test]
    fn la_gpu_debe_caber_en_el_gabinete() {
        let mut parts = parts();
        if let Some(gpu) = parts.gpu.as_mut() {
            gpu.length_mm = Some(450);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(result(&report, 5, GPU_LENGTH).severity, Severity::Error);
        assert_eq!(report.measurements.gpu_clearance_mm, Some(-50));
    }

    #[test]
    fn el_cooler_de_aire_debe_caber_en_el_gabinete() {
        let mut parts = parts();
        if let Some(cooler) = parts.cooler.as_mut() {
            cooler.air_height_mm = Some(180);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(
            result(&report, 6, COOLER_CLEARANCE).severity,
            Severity::Error
        );
    }

    #[test]
    fn el_radiador_debe_estar_admitido_por_el_gabinete() {
        let mut parts = parts();
        if let Some(cooler) = parts.cooler.as_mut() {
            cooler.cooler_type = Some("liquid".to_owned());
            cooler.air_height_mm = None;
            cooler.radiator_size_mm = Some(280);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(
            result(&report, 6, COOLER_CLEARANCE).severity,
            Severity::Error
        );
    }

    #[test]
    fn el_cooler_debe_admitir_el_socket() {
        let mut parts = parts();
        if let Some(cooler) = parts.cooler.as_mut() {
            cooler.supported_sockets = Some(vec!["lga1700".to_owned()]);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(result(&report, 7, COOLER_SOCKET).severity, Severity::Error);
    }

    #[test]
    fn la_fuente_no_puede_quedar_debajo_del_consumo() {
        let mut parts = parts();
        if let Some(psu) = parts.psu.as_mut() {
            psu.wattage_w = Some(300);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(result(&report, 8, PSU_POWER).severity, Severity::Error);
        assert_eq!(report.measurements.psu_margin_w, Some(-115));
    }

    #[test]
    fn un_margen_menor_al_veinte_por_ciento_es_advertencia() {
        let mut parts = parts();
        if let Some(psu) = parts.psu.as_mut() {
            // 415 W de consumo + 20 % exigen 498 W; 450 W queda por debajo.
            psu.wattage_w = Some(450);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::CompatibleConAdvertencias);
        assert_eq!(
            result(&report, 8, PSU_POWER).severity,
            Severity::Advertencia
        );
        assert_eq!(report.measurements.psu_margin_w, Some(35));
    }

    #[test]
    fn el_margen_exacto_del_veinte_por_ciento_es_suficiente() {
        let mut parts = parts();
        if let Some(psu) = parts.psu.as_mut() {
            // 415 W × 1,20 = 498 W exactos.
            psu.wattage_w = Some(498);
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Compatible);
        assert_eq!(
            result(&report, 8, PSU_POWER).severity,
            Severity::Informacion
        );
    }

    #[test]
    fn la_fuente_debe_tener_los_conectores_de_la_gpu() {
        let mut connectors = connectors();
        connectors.insert(6, vec![("6_pin_pcie".to_owned(), 1)]);

        let report = evaluate(&parts(), &connectors, &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        let connectors_result = result(&report, 9, PSU_CONNECTORS);
        assert_eq!(connectors_result.severity, Severity::Error);
        assert!(connectors_result.message.contains("8_pin_pcie"));
    }

    #[test]
    fn sin_conectores_declarados_no_se_puede_verificar() {
        let mut connectors = connectors();
        connectors.remove(&6);

        let report = evaluate(&parts(), &connectors, &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompleta);
        assert_eq!(
            result(&report, 9, PSU_CONNECTORS).severity,
            Severity::NoVerificable
        );
    }

    #[test]
    fn las_unidades_no_superan_ranuras_y_puertos() {
        let mut parts = parts();
        parts.storage.push(storage_nvme(10, 1));
        if let Some(last) = parts.storage.last_mut() {
            last.quantity = 5;
        }
        if let Some(sata) = parts.storage.get_mut(1) {
            sata.quantity = 5;
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        assert_eq!(result(&report, 10, M2_SLOTS).severity, Severity::Error);
        assert_eq!(result(&report, 10, SATA_PORTS).severity, Severity::Error);
    }

    #[test]
    fn sin_gpu_y_sin_graficos_integrados_no_hay_imagen() {
        let mut parts = parts();
        parts.gpu = None;
        if let Some(cpu) = parts.cpu.as_mut() {
            cpu.integrated_graphics = Some("false".to_owned());
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompatible);
        let graphics = result(&report, 11, INTEGRATED_GRAPHICS);
        assert_eq!(graphics.severity, Severity::Error);
        assert!(graphics.message.contains("no habrá imagen"));
    }

    #[test]
    fn sin_gpu_con_graficos_integrados_es_compatible() {
        let mut parts = parts();
        parts.gpu = None;
        if let Some(cpu) = parts.cpu.as_mut() {
            cpu.integrated_graphics = Some("true".to_owned());
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Compatible);
        assert_eq!(
            result(&report, 11, INTEGRATED_GRAPHICS).severity,
            Severity::Informacion
        );
    }

    #[test]
    fn sin_dato_de_graficos_integrados_no_es_compatible() {
        let mut parts = parts();
        parts.gpu = None;
        if let Some(cpu) = parts.cpu.as_mut() {
            cpu.integrated_graphics = None;
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompleta);
        let graphics = result(&report, 11, INTEGRATED_GRAPHICS);
        assert_eq!(graphics.severity, Severity::NoVerificable);
        assert!(
            graphics
                .missing_data
                .iter()
                .any(|dato| dato.contains("integrados"))
        );
    }

    #[test]
    fn un_dato_faltante_deja_la_regla_no_verificable_y_el_estado_incompleto() {
        let mut parts = parts();
        if let Some(case) = parts.case.as_mut() {
            case.max_gpu_length_mm = None;
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompleta);
        let length = result(&report, 5, GPU_LENGTH);
        assert_eq!(length.severity, Severity::NoVerificable);
        assert!(
            length
                .missing_data
                .iter()
                .any(|dato| dato.contains("longitud máxima de la GPU"))
        );
        assert_eq!(report.measurements.gpu_clearance_mm, None);
    }

    #[test]
    fn una_configuracion_parcial_es_incompleta() {
        let mut parts = parts();
        parts.motherboard = None;
        parts.memory = None;
        parts.gpu = None;
        parts.case = None;
        parts.psu = None;
        parts.cooler = None;
        parts.storage.clear();

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompleta);
    }

    #[test]
    fn los_modulos_sin_dato_no_se_inventan() {
        let mut parts = parts();
        if let Some(memory) = parts.memory.as_mut() {
            memory.module_count = None;
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompleta);
        let modules = result(&report, 3, MEMORY_MODULES);
        assert_eq!(modules.severity, Severity::NoVerificable);
        assert!(
            modules
                .missing_data
                .iter()
                .any(|dato| dato.contains("módulos"))
        );
    }

    #[test]
    fn un_consumo_de_gpu_faltante_no_se_trata_como_cero() {
        let mut parts = parts();
        if let Some(gpu) = parts.gpu.as_mut() {
            gpu.power_consumption_w = None;
        }

        let report = evaluate(&parts, &connectors(), &Medians::default());

        assert_eq!(report.status, OverallStatus::Incompleta);
        let power = result(&report, 8, PSU_POWER);
        assert_eq!(power.severity, Severity::NoVerificable);
        assert!(
            power
                .missing_data
                .iter()
                .any(|dato| dato.contains("consumo de la GPU"))
        );
        assert_eq!(report.measurements.psu_margin_w, None);
    }

    #[test]
    fn los_tipos_de_memoria_y_socket_no_distinguen_mayusculas() {
        let report = evaluate(&parts(), &connectors(), &Medians::default());
        assert_eq!(
            result(&report, 1, CPU_SOCKET).severity,
            Severity::Informacion
        );
    }

    #[test]
    fn los_pares_canonicos_no_se_repiten_y_cubren_las_reglas() {
        let mut seen = std::collections::BTreeSet::new();
        for &(rule, code) in CANONICAL_CODES {
            assert!((1..=11).contains(&rule), "regla fuera de rango: {rule}");
            assert!(seen.insert((rule, code)), "par repetido: {rule}/{code}");
        }

        assert!(is_canonical_code(5, GPU_LENGTH));
        assert!(!is_canonical_code(5, "ana_perez"));
        assert!(
            !is_canonical_code(5, PSU_POWER),
            "un código válido con otra regla no es canónico"
        );
    }

    #[test]
    fn los_resultados_del_validador_usan_pares_canonicos() {
        let report = evaluate(&parts(), &connectors(), &Medians::default());
        for result in &report.results {
            assert!(
                is_canonical_code(result.rule, &result.code),
                "par no canónico publicado: {}/{}",
                result.rule,
                result.code
            );
        }
    }
}
