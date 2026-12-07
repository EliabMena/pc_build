//! Consumo estimado y fuente recomendada (spec 2.5).

use crate::catalog::Category;

use super::model::{ConsumptionPart, ConsumptionStatus, MissingConsumption, PowerConsumption};
use super::rules::Parts;

/// Margen de seguridad de la fuente: 20 % sobre el consumo estimado.
pub(crate) const SAFETY_MARGIN_PERCENT: i64 = 20;
/// Margen de la potencia sugerida: 50 % sobre el consumo estimado.
pub(crate) const SUGGESTED_MARGIN_PERCENT: i64 = 50;

/// Consumo fijo de la placa madre, en W.
const MOTHERBOARD_W: i64 = 50;
/// Consumo por módulo de RAM, en W.
const MEMORY_MODULE_W: i64 = 5;
/// Consumo por unidad de almacenamiento, en W.
const STORAGE_UNIT_W: i64 = 5;
/// Consumo de un cooler de aire, en W.
const AIR_COOLER_W: i64 = 5;
/// Consumo de un cooler líquido, en W.
const LIQUID_COOLER_W: i64 = 15;

/// Margen extra por cada pieza sin dato, en puntos porcentuales.
const MISSING_MARGIN_PERCENT: i64 = 10;
/// Tope del margen extra por piezas sin dato.
const MAX_MISSING_MARGIN_PERCENT: i64 = 30;
/// Las potencias se redondean hacia arriba a este múltiplo, en W.
const ROUNDING_STEP_W: i64 = 50;

/// Medianas reales de consumo del catálogo, calculadas en PostgreSQL.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Medians {
    /// Mediana del TDP de los CPU, en W.
    pub(crate) cpu_w: Option<i64>,
    /// Mediana del consumo de las GPU, en W.
    pub(crate) gpu_w: Option<i64>,
    /// Mediana de módulos por kit de memoria.
    pub(crate) memory_modules: Option<i64>,
    /// Mediana del consumo de los coolers conocidos, en W.
    pub(crate) cooler_w: Option<i64>,
}

/// Calcula el consumo y la fuente recomendada.
///
/// Supuestos documentados de la fórmula:
/// - Solo aportan las piezas elegidas; una categoría ausente suma 0 W.
/// - Una CPU o GPU ausente suma 0 W en esa categoría, pero deja el resultado
///   como incompleto.
/// - Una CPU o GPU elegida sin consumo usa la mediana de su categoría.
/// - El margen extra por pieza sin dato se aplica al consumo base (10 puntos
///   porcentuales por pieza, tope 30) antes de los márgenes de 20 % y 50 %.
pub(crate) fn estimate(parts: &Parts, medians: &Medians) -> PowerConsumption {
    let mut accumulator = Accumulator::default();

    if let Some(motherboard) = parts.motherboard.as_ref() {
        accumulator.add(
            Category::Motherboard,
            motherboard.id,
            &motherboard.name,
            Some(MOTHERBOARD_W),
            None,
            "consumo de la placa",
        );
    }

    if let Some(cpu) = parts.cpu.as_ref() {
        accumulator.add(
            Category::Cpu,
            cpu.id,
            &cpu.name,
            cpu.tdp_w.map(i64::from),
            medians.cpu_w,
            "consumo (TDP) del CPU",
        );
    } else {
        accumulator
            .notes
            .push("Sin CPU elegido: el consumo no incluye CPU.".to_owned());
    }

    if let Some(gpu) = parts.gpu.as_ref() {
        accumulator.add(
            Category::Gpu,
            gpu.id,
            &gpu.name,
            gpu.power_consumption_w.map(i64::from),
            medians.gpu_w,
            "consumo de la GPU",
        );
    } else {
        accumulator
            .notes
            .push("Sin GPU elegida: el consumo de GPU es 0 W.".to_owned());
    }

    if let Some(memory) = parts.memory.as_ref() {
        let measured = memory
            .module_count
            .map(|modules| memory_w(i64::from(modules), memory.quantity));
        let median = medians
            .memory_modules
            .map(|modules| memory_w(modules, memory.quantity));
        accumulator.add(
            Category::Memory,
            memory.id,
            &memory.name,
            measured,
            median,
            "módulos del kit de memoria",
        );
    }

    if let Some(cooler) = parts.cooler.as_ref() {
        accumulator.add(
            Category::Cooler,
            cooler.id,
            &cooler.name,
            cooler_type_w(cooler.cooler_type.as_deref()),
            medians.cooler_w,
            "tipo de cooler",
        );
    }

    for storage in &parts.storage {
        accumulator.add(
            Category::Storage,
            storage.id,
            &storage.name,
            Some(storage_w(i64::from(storage.quantity))),
            None,
            "consumo de la unidad de almacenamiento",
        );
    }

    let missing_count = i64::try_from(accumulator.missing.len()).unwrap_or(i64::MAX);
    let uncertainty = (missing_count * MISSING_MARGIN_PERCENT).min(MAX_MISSING_MARGIN_PERCENT);
    let estimated = !accumulator.missing.is_empty() || parts.cpu.is_none() || parts.gpu.is_none();

    if accumulator.unverifiable || accumulator.total == 0 {
        if accumulator.total == 0 {
            accumulator.notes.push(
                "No hay piezas con consumo conocido: el consumo no es verificable.".to_owned(),
            );
        }
        return PowerConsumption {
            status: ConsumptionStatus::NoVerificable,
            base_w: None,
            uncertainty_margin_percent: clamp_percent(uncertainty),
            safety_margin_percent: clamp_percent(SAFETY_MARGIN_PERCENT),
            suggested_margin_percent: clamp_percent(SUGGESTED_MARGIN_PERCENT),
            minimum_w: None,
            suggested_w: None,
            estimated: true,
            parts: accumulator.parts,
            missing: accumulator.missing,
            notes: accumulator.notes,
        };
    }

    let base_w = accumulator.total;
    let minimum_w = rounded_power(base_w, uncertainty, 100 + SAFETY_MARGIN_PERCENT);
    let suggested_w = rounded_power(base_w, uncertainty, 100 + SUGGESTED_MARGIN_PERCENT);
    let status = if estimated {
        ConsumptionStatus::Incompleto
    } else {
        ConsumptionStatus::Completo
    };

    PowerConsumption {
        status,
        base_w: Some(clamp_watts(base_w)),
        uncertainty_margin_percent: clamp_percent(uncertainty),
        safety_margin_percent: clamp_percent(SAFETY_MARGIN_PERCENT),
        suggested_margin_percent: clamp_percent(SUGGESTED_MARGIN_PERCENT),
        minimum_w: Some(clamp_watts(minimum_w)),
        suggested_w: Some(clamp_watts(suggested_w)),
        estimated,
        parts: accumulator.parts,
        missing: accumulator.missing,
        notes: accumulator.notes,
    }
}

/// Consumo exacto para la regla 8 del validador; `Err` lista los datos que faltan.
///
/// La regla 8 no usa medianas: un dato faltante la deja no verificable, como
/// exige el criterio del spec 2.4. Una GPU ausente suma 0 W.
pub(crate) fn exact(parts: &Parts) -> Result<i64, Vec<&'static str>> {
    let mut missing = Vec::new();
    let mut total = 0;

    match parts.cpu.as_ref() {
        Some(cpu) => match cpu.tdp_w {
            Some(tdp) => total += i64::from(tdp),
            None => missing.push("consumo (TDP) del CPU"),
        },
        None => missing.push("consumo del CPU"),
    }

    if let Some(gpu) = parts.gpu.as_ref() {
        match gpu.power_consumption_w {
            Some(power) => total += i64::from(power),
            None => missing.push("consumo de la GPU"),
        }
    }

    if parts.motherboard.is_some() {
        total += MOTHERBOARD_W;
    }

    if let Some(memory) = parts.memory.as_ref() {
        match memory.module_count {
            Some(modules) => total += memory_w(i64::from(modules), memory.quantity),
            None => missing.push("módulos del kit de memoria"),
        }
    }

    total += STORAGE_UNIT_W
        * parts
            .storage
            .iter()
            .map(|storage| i64::from(storage.quantity))
            .sum::<i64>();

    if let Some(cooler) = parts.cooler.as_ref() {
        match cooler_type_w(cooler.cooler_type.as_deref()) {
            Some(watts) => total += watts,
            None => missing.push("tipo de cooler"),
        }
    }

    if missing.is_empty() {
        Ok(total)
    } else {
        Err(missing)
    }
}

/// Mediana del consumo de los coolers a partir de cuántos hay de cada tipo.
pub(crate) fn median_cooler_w(air: i64, liquid: i64) -> Option<i64> {
    let total = air + liquid;
    if total <= 0 {
        return None;
    }
    let at = |index: i64| {
        if index < air {
            AIR_COOLER_W
        } else {
            LIQUID_COOLER_W
        }
    };
    if total % 2 == 1 {
        Some(at(total / 2))
    } else {
        Some((at(total / 2 - 1) + at(total / 2)) / 2)
    }
}

/// Acumula aportes, medianas usadas y avisos mientras se recorre la configuración.
#[derive(Default)]
struct Accumulator {
    total: i64,
    parts: Vec<ConsumptionPart>,
    missing: Vec<MissingConsumption>,
    notes: Vec<String>,
    unverifiable: bool,
}

impl Accumulator {
    fn add(
        &mut self,
        category: Category,
        component_id: i64,
        name: &str,
        measured: Option<i64>,
        median: Option<i64>,
        reason: &str,
    ) {
        let (value, estimated) = match (measured, median) {
            (Some(watts), _) => (Some(watts), false),
            (None, Some(watts)) => (Some(watts), true),
            (None, None) => (None, false),
        };
        if value.is_none() {
            self.unverifiable = true;
        }
        if measured.is_none() {
            self.missing.push(MissingConsumption {
                category,
                component_id,
                name: name.to_owned(),
                reason: reason.to_owned(),
                estimated_w: value.map(clamp_watts),
            });
        }
        self.parts.push(ConsumptionPart {
            category,
            component_id,
            name: name.to_owned(),
            consumption_w: value.map(clamp_watts),
            estimated,
        });
        if let Some(watts) = value {
            self.total += watts;
        }
    }
}

fn memory_w(modules: i64, quantity: i16) -> i64 {
    MEMORY_MODULE_W * modules * i64::from(quantity)
}

fn storage_w(units: i64) -> i64 {
    STORAGE_UNIT_W * units
}

fn cooler_type_w(kind: Option<&str>) -> Option<i64> {
    match kind {
        Some("air") => Some(AIR_COOLER_W),
        Some("liquid") => Some(LIQUID_COOLER_W),
        _ => None,
    }
}

/// Potencia redondeada hacia arriba al múltiplo de 50 W mayor o igual.
fn rounded_power(base_w: i64, uncertainty_percent: i64, margin_percent: i64) -> i64 {
    let numerator = base_w * (100 + uncertainty_percent) * margin_percent;
    let denominator = 100 * 100 * ROUNDING_STEP_W;
    (numerator + denominator - 1) / denominator * ROUNDING_STEP_W
}

fn clamp_watts(watts: i64) -> i32 {
    watts.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

fn clamp_percent(percent: i64) -> u8 {
    u8::try_from(percent.clamp(0, i64::from(u8::MAX))).unwrap_or(u8::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compatibility::rules::{Cooler, Cpu, Gpu, Memory, Motherboard, Psu, Storage};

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
            supported_sockets: Some(vec!["am5".to_owned()]),
        }
    }

    fn storage(id: i64, quantity: i16) -> Storage {
        Storage {
            id,
            name: format!("SSD {id}"),
            quantity,
            interface: Some("nvme".to_owned()),
            form_factor: Some("m2".to_owned()),
        }
    }

    fn parts() -> Parts {
        Parts {
            cpu: Some(cpu()),
            motherboard: Some(motherboard()),
            memory: Some(memory()),
            gpu: Some(gpu()),
            psu: Some(psu()),
            cooler: Some(cooler()),
            storage: vec![storage(8, 2), storage(9, 2)],
            ..Parts::default()
        }
    }

    fn medians() -> Medians {
        Medians {
            cpu_w: Some(120),
            gpu_w: Some(200),
            memory_modules: Some(2),
            cooler_w: Some(5),
        }
    }

    #[test]
    fn el_consumo_completo_suma_todas_las_piezas_y_redondea() {
        let power = estimate(&parts(), &medians());

        assert_eq!(power.status, ConsumptionStatus::Completo);
        assert_eq!(power.base_w, Some(415));
        assert_eq!(power.minimum_w, Some(500));
        assert_eq!(power.suggested_w, Some(650));
        assert_eq!(power.uncertainty_margin_percent, 0);
        assert_eq!(power.safety_margin_percent, 20);
        assert_eq!(power.suggested_margin_percent, 50);
        assert!(!power.estimated);
        assert!(power.missing.is_empty());
        assert_eq!(power.parts.len(), 7);
    }

    #[test]
    fn sin_gpu_el_consumo_es_cero_y_queda_incompleto() {
        let mut parts = parts();
        parts.gpu = None;

        let power = estimate(&parts, &medians());

        assert_eq!(power.status, ConsumptionStatus::Incompleto);
        assert!(power.estimated);
        assert_eq!(power.base_w, Some(215));
        assert_eq!(power.minimum_w, Some(300));
        assert_eq!(power.suggested_w, Some(350));
        assert!(
            power.notes.iter().any(|note| note.contains("GPU")),
            "debe avisar que no hay GPU: {:?}",
            power.notes
        );
    }

    #[test]
    fn una_pieza_sin_dato_usa_la_mediana_y_suma_diez_por_ciento() {
        let mut parts = parts();
        if let Some(cpu) = parts.cpu.as_mut() {
            cpu.tdp_w = None;
        }
        let medians = Medians {
            cpu_w: Some(100),
            ..medians()
        };

        let power = estimate(&parts, &medians);

        assert_eq!(power.status, ConsumptionStatus::Incompleto);
        assert_eq!(power.base_w, Some(395));
        assert_eq!(power.uncertainty_margin_percent, 10);
        assert_eq!(power.minimum_w, Some(550));
        assert_eq!(power.suggested_w, Some(700));
        let missing = &power.missing[0];
        assert_eq!(missing.category, Category::Cpu);
        assert_eq!(missing.estimated_w, Some(100));
    }

    #[test]
    fn cuatro_piezas_sin_dato_topean_el_margen_en_treinta() {
        let mut parts = parts();
        if let Some(cpu) = parts.cpu.as_mut() {
            cpu.tdp_w = None;
        }
        if let Some(gpu) = parts.gpu.as_mut() {
            gpu.power_consumption_w = None;
        }
        if let Some(memory) = parts.memory.as_mut() {
            memory.module_count = None;
        }
        if let Some(cooler) = parts.cooler.as_mut() {
            cooler.cooler_type = None;
        }
        let medians = Medians {
            cpu_w: Some(100),
            gpu_w: Some(150),
            memory_modules: Some(2),
            cooler_w: Some(10),
        };

        let power = estimate(&parts, &medians);

        assert_eq!(power.status, ConsumptionStatus::Incompleto);
        assert_eq!(power.base_w, Some(350));
        assert_eq!(power.uncertainty_margin_percent, 30);
        assert_eq!(power.minimum_w, Some(550));
        assert_eq!(power.suggested_w, Some(700));
        assert_eq!(power.missing.len(), 4);
    }

    #[test]
    fn sin_mediana_el_consumo_no_es_verificable() {
        let mut parts = parts();
        if let Some(cpu) = parts.cpu.as_mut() {
            cpu.tdp_w = None;
        }

        let power = estimate(&parts, &Medians::default());

        assert_eq!(power.status, ConsumptionStatus::NoVerificable);
        assert!(power.estimated);
        assert_eq!(power.base_w, None);
        assert_eq!(power.minimum_w, None);
        assert_eq!(power.suggested_w, None);
        assert_eq!(power.missing[0].estimated_w, None);
    }

    #[test]
    fn sin_cpu_se_calcula_lo_disponible() {
        let mut parts = parts();
        parts.cpu = None;

        let power = estimate(&parts, &medians());

        assert_eq!(power.status, ConsumptionStatus::Incompleto);
        assert_eq!(power.base_w, Some(295));
        assert_eq!(power.minimum_w, Some(400));
        assert_eq!(power.suggested_w, Some(450));
        assert!(power.notes.iter().any(|note| note.contains("CPU")));
    }

    #[test]
    fn el_redondeo_sube_a_multiplos_de_cincuenta() {
        let parts = Parts {
            cpu: Some(Cpu {
                tdp_w: Some(100),
                ..cpu()
            }),
            ..Parts::default()
        };

        let power = estimate(&parts, &Medians::default());

        assert_eq!(power.base_w, Some(100));
        assert_eq!(power.minimum_w, Some(150));
        assert_eq!(power.suggested_w, Some(150));
    }

    #[test]
    fn el_mismo_consumo_es_reproducible() {
        let first = estimate(&parts(), &medians());
        let second = estimate(&parts(), &medians());

        assert_eq!(first, second);
    }

    #[test]
    fn la_regla_8_usa_el_consumo_completo() {
        assert_eq!(exact(&parts()), Ok(415));
    }

    #[test]
    fn una_gpu_sin_consumo_no_se_calcula_como_cero_en_la_regla_8() {
        let mut parts = parts();
        if let Some(gpu) = parts.gpu.as_mut() {
            gpu.power_consumption_w = None;
        }

        let Err(missing) = exact(&parts) else {
            panic!("un consumo de GPU faltante no puede ser exacto");
        };

        assert!(missing.contains(&"consumo de la GPU"));
    }

    #[test]
    fn la_mediana_de_coolers_interpola_dos_tipos() {
        assert_eq!(median_cooler_w(0, 0), None);
        assert_eq!(median_cooler_w(3, 1), Some(5));
        assert_eq!(median_cooler_w(2, 2), Some(10));
        assert_eq!(median_cooler_w(1, 3), Some(15));
    }
}
