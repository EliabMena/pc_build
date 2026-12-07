//! Cálculo puro del costo-beneficio (spec 2.8).
//!
//! Recibe las piezas con su precio, el informe del simulador de FPS (spec 2.7)
//! y el modelo precalculado (spec 2.6). No consulta PostgreSQL ni inventa
//! datos: una pieza sin precio o sin puntaje queda fuera del cálculo y se
//! informa aparte. Las relaciones precio/rendimiento solo se publican cuando
//! el numerador y el denominador cubren exactamente las mismas piezas.

use crate::{
    catalog::Category,
    compatibility::{CompatibilityReport, OverallStatus, Severity},
    fps::{FpsModel, SimulationReport},
};

use super::model::{
    GameValue, MissingPerformance, MissingPrice, PerformancePart, PriceStatus, ValueReport,
};

/// Pieza cargada del catálogo con su precio de referencia y su cantidad.
#[derive(Debug, Clone)]
pub(crate) struct PricedComponent {
    pub(crate) category: Category,
    pub(crate) component_id: i64,
    pub(crate) name: String,
    pub(crate) reference_price: Option<f64>,
    pub(crate) quantity: i16,
}

/// Alternativa candidata de la misma categoría.
#[derive(Debug, Clone)]
pub(crate) struct Candidate {
    pub(crate) component_id: i64,
    pub(crate) name: String,
    pub(crate) reference_price: f64,
    pub(crate) points: f64,
    pub(crate) ratio: f64,
}

const MISSING_PRICE_REASON: &str = "La pieza no trae precio de referencia en el dataset.";
const MISSING_PERFORMANCE_REASON: &str =
    "La pieza no tiene puntaje de rendimiento en el modelo de FPS.";

/// Arma el informe de una configuración con los datos ya calculados.
pub(crate) fn build_report(
    label: Option<String>,
    simulation: &SimulationReport,
    compatibility: OverallStatus,
    priced: &[PricedComponent],
    model: &FpsModel,
) -> ValueReport {
    let total = total_price(priced);
    let missing_prices: Vec<MissingPrice> = priced
        .iter()
        .filter(|part| part.reference_price.is_none())
        .map(|part| MissingPrice {
            category: part.category,
            component_id: part.component_id,
            name: part.name.clone(),
            reason: MISSING_PRICE_REASON.to_owned(),
        })
        .collect();
    let price_status = price_status(priced);

    let mut performance = Vec::new();
    let mut missing_performance = Vec::new();
    let mut points = Vec::new();
    let mut scored_price = 0.0;
    let mut scored_price_complete = true;
    for part in priced
        .iter()
        .filter(|part| matches!(part.category, Category::Cpu | Category::Gpu))
    {
        match points_for(model, part.category, part.component_id) {
            Some(value) if value > 0.0 => {
                points.push(value);
                match part.reference_price {
                    Some(price) => scored_price += price * f64::from(part.quantity),
                    None => scored_price_complete = false,
                }
                performance.push(PerformancePart {
                    category: part.category,
                    component_id: part.component_id,
                    name: part.name.clone(),
                    points: round_points(value),
                    reference_price: part.reference_price.map(round_money),
                    price_per_point: part
                        .reference_price
                        .and_then(|price| price_per_point(Some(price), Some(value))),
                });
            }
            _ => missing_performance.push(MissingPerformance {
                category: part.category,
                component_id: part.component_id,
                name: part.name.clone(),
                reason: MISSING_PERFORMANCE_REASON.to_owned(),
            }),
        }
    }
    let total_points = points_sum(&points);
    let performance_points = total_points.map(round_points);
    // Numerador y denominador deben cubrir las mismas piezas: si alguna pieza
    // con puntos no trae precio, el cociente sería menor que el real.
    let price_per_point = if scored_price_complete {
        price_per_point(Some(scored_price), total_points)
    } else {
        None
    };
    // El FPS depende solo de CPU y GPU; el precio debe cubrir esas dos piezas.
    let fps_price = fps_price(priced);

    let games = simulation
        .results
        .iter()
        .map(|result| GameValue {
            game: result.game.clone(),
            status: result.status,
            fps: result.fps,
            confidence: result.confidence,
            label: result.label.clone(),
            price_per_fps: result
                .fps
                .and_then(|fps| price_per_fps(fps_price, Some(fps.point))),
            message: result.message.clone(),
        })
        .collect();

    ValueReport {
        label,
        compatibility,
        total_price: total.map(round_money),
        price_status,
        missing_prices,
        performance_points,
        performance,
        missing_performance,
        price_per_point,
        games,
        suggestions: Vec::new(),
    }
}

/// Precio total de las piezas con precio; `None` si ninguna lo tiene.
///
/// Las piezas sin precio se excluyen: nunca se asumen en cero.
pub(crate) fn total_price(priced: &[PricedComponent]) -> Option<f64> {
    let mut total = 0.0;
    let mut known = false;
    for part in priced {
        if let Some(price) = part.reference_price {
            total += price * f64::from(part.quantity);
            known = true;
        }
    }
    known.then_some(total)
}

/// Precio de CPU y GPU, las piezas que determinan el FPS.
///
/// `None` si falta el precio de alguna de ellas o no hay ninguna: no se puede
/// excluir una pieza del denominador, que es el FPS de toda la configuración.
pub(crate) fn fps_price(priced: &[PricedComponent]) -> Option<f64> {
    let mut total = 0.0;
    let mut known = false;
    for part in priced {
        if !matches!(part.category, Category::Cpu | Category::Gpu) {
            continue;
        }
        let price = part.reference_price?;
        total += price * f64::from(part.quantity);
        known = true;
    }
    known.then_some(total)
}

/// Estado del cálculo según cuántas piezas traen precio.
pub(crate) fn price_status(priced: &[PricedComponent]) -> PriceStatus {
    if priced.is_empty() || priced.iter().all(|part| part.reference_price.is_none()) {
        PriceStatus::SinPrecios
    } else if priced.iter().any(|part| part.reference_price.is_none()) {
        PriceStatus::Parcial
    } else {
        PriceStatus::Completo
    }
}

/// Suma los puntos disponibles; `None` si no hay ninguno.
pub(crate) fn points_sum(points: &[f64]) -> Option<f64> {
    if points.is_empty() {
        None
    } else {
        Some(points.iter().sum())
    }
}

/// Puntaje del componente en el modelo de FPS, por categoría.
pub(crate) fn points_for(model: &FpsModel, category: Category, component_id: i64) -> Option<f64> {
    match category {
        Category::Cpu => model.cpu_score(component_id),
        Category::Gpu => model.gpu_score(component_id),
        _ => None,
    }
}

/// Precio por FPS central; `None` sin precio o sin FPS utilizable.
pub(crate) fn price_per_fps(total: Option<f64>, fps: Option<f64>) -> Option<f64> {
    ratio(total, fps).map(round_money)
}

/// Precio por punto de rendimiento; `None` sin precio o sin puntos.
pub(crate) fn price_per_point(total: Option<f64>, points: Option<f64>) -> Option<f64> {
    ratio(total, points).map(round_ratio)
}

/// Mejora porcentual al pasar de una relación a otra; positiva si baja.
pub(crate) fn improvement_percent(current: f64, alternative: f64) -> f64 {
    round_percent((current - alternative) / current * 100.0)
}

/// Una alternativa solo se sugiere si el validador confirma su compatibilidad.
///
/// Un dato faltante no equivale a compatible: un estado `incompleta` o una
/// regla `no_verificable` descartan la alternativa, aunque el estado original
/// también fuera incompleto.
pub(crate) fn preserves_compatibility(alternative: &CompatibilityReport) -> bool {
    if !matches!(
        alternative.status,
        OverallStatus::Compatible | OverallStatus::CompatibleConAdvertencias
    ) {
        return false;
    }
    !alternative
        .results
        .iter()
        .any(|result| matches!(result.severity, Severity::Error | Severity::NoVerificable))
}

fn ratio(total: Option<f64>, units: Option<f64>) -> Option<f64> {
    let (total, units) = (total?, units?);
    if !total.is_finite() || !units.is_finite() || units <= 0.0 {
        return None;
    }
    Some(total / units)
}

/// Redondea un monto a dos decimales.
pub(crate) fn round_money(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// Redondea puntos de rendimiento a dos decimales.
pub(crate) fn round_points(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// Redondea una relación precio/rendimiento a cuatro decimales.
pub(crate) fn round_ratio(value: f64) -> f64 {
    (value * 10_000.0).round() / 10_000.0
}

/// Redondea un porcentaje a un decimal.
pub(crate) fn round_percent(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

#[cfg(test)]
mod tests {
    use std::{error::Error, path::Path};

    use super::{
        Candidate, PricedComponent, build_report, fps_price, improvement_percent, points_for,
        preserves_compatibility, price_per_fps, price_per_point, price_status, total_price,
    };
    use crate::catalog::Category;
    use crate::compatibility::{
        CompatibilityMeasurements, CompatibilityReport, CompatibilityResult, OverallStatus,
        PowerConsumption, Severity,
    };
    use crate::fps::{
        Confidence, EstimateOrigin, FpsRange, GameEstimate, SimulationReport, SimulationStatus,
        parse as parse_model,
    };
    use crate::value::model::PriceStatus;

    fn model() -> Result<crate::fps::FpsModel, Box<dyn Error>> {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../datos/modelo_fps.json");
        Ok(parse_model(&std::fs::read_to_string(path)?)?)
    }

    fn part(
        category: Category,
        component_id: i64,
        price: Option<f64>,
        quantity: i16,
    ) -> PricedComponent {
        PricedComponent {
            category,
            component_id,
            name: "Pieza".to_owned(),
            reference_price: price,
            quantity,
        }
    }

    fn simulation(point: f64) -> SimulationReport {
        SimulationReport {
            resolution: "1920x1080".to_owned(),
            quality: "medium".to_owned(),
            missing: Vec::new(),
            results: vec![GameEstimate {
                game: "Apex Legends".to_owned(),
                status: SimulationStatus::Ok,
                fps: Some(FpsRange {
                    min: point * 0.9,
                    point,
                    max: point * 1.1,
                }),
                confidence: Some(Confidence::Alta),
                origin: EstimateOrigin::Direct,
                bottleneck: None,
                bottleneck_note: String::new(),
                classification: None,
                label: Some("Estimado".to_owned()),
                message: String::new(),
            }],
            notes: Vec::new(),
        }
    }

    fn report(status: OverallStatus, severity: Option<Severity>) -> CompatibilityReport {
        let results = severity
            .map(|severity| CompatibilityResult {
                rule: 5,
                code: "gpu_length".to_owned(),
                severity,
                components: Vec::new(),
                message: String::new(),
                missing_data: Vec::new(),
            })
            .into_iter()
            .collect();
        CompatibilityReport {
            status,
            results,
            measurements: CompatibilityMeasurements::default(),
            consumption: PowerConsumption::default(),
        }
    }

    fn cerca(actual: Option<f64>, esperado: f64) -> bool {
        actual.is_some_and(|value| (value - esperado).abs() < 0.001)
    }

    #[test]
    fn el_total_excluye_piezas_sin_precio_y_multiplica_cantidad() {
        let parts = vec![
            part(Category::Cpu, 3, Some(200.0), 1),
            part(Category::Storage, 5002, None, 2),
            part(Category::Gpu, 19941, Some(300.0), 1),
        ];

        assert!(cerca(total_price(&parts), 500.0));
    }

    #[test]
    fn sin_ningun_precio_no_hay_total() {
        let parts = vec![part(Category::Storage, 5002, None, 2)];

        assert_eq!(total_price(&parts), None);
    }

    #[test]
    fn el_estado_del_precio_distingue_completo_parcial_y_sin_precios() {
        let completo = vec![part(Category::Cpu, 3, Some(200.0), 1)];
        assert_eq!(price_status(&completo), PriceStatus::Completo);

        let parcial = vec![
            part(Category::Cpu, 3, Some(200.0), 1),
            part(Category::Storage, 5002, None, 1),
        ];
        assert_eq!(price_status(&parcial), PriceStatus::Parcial);

        let sin = vec![part(Category::Storage, 5002, None, 1)];
        assert_eq!(price_status(&sin), PriceStatus::SinPrecios);
        assert_eq!(price_status(&[]), PriceStatus::SinPrecios);
    }

    #[test]
    fn el_precio_por_fps_usa_el_fps_central() {
        assert!(cerca(price_per_fps(Some(600.0), Some(100.0)), 6.0));
        assert_eq!(price_per_fps(Some(600.0), None), None);
        assert_eq!(price_per_fps(None, Some(100.0)), None);
        assert_eq!(price_per_fps(Some(600.0), Some(0.0)), None);
    }

    #[test]
    fn el_precio_por_punto_requiere_puntos_positivos() {
        assert!(cerca(price_per_point(Some(500.0), Some(1821.3)), 0.2745));
        assert_eq!(price_per_point(Some(500.0), None), None);
        assert_eq!(price_per_point(Some(500.0), Some(0.0)), None);
    }

    #[test]
    fn los_puntos_salen_del_modelo_por_categoria() -> Result<(), Box<dyn Error>> {
        let model = model()?;

        assert!(points_for(&model, Category::Cpu, 3).is_some());
        assert!(points_for(&model, Category::Gpu, 19941).is_some());
        assert_eq!(points_for(&model, Category::Gpu, 999_999), None);
        assert_eq!(points_for(&model, Category::Case, 19941), None);
        Ok(())
    }

    #[test]
    fn la_mejora_porcentual_es_positiva_al_bajar_la_relacion() {
        assert!(cerca(Some(improvement_percent(0.5, 0.25)), 50.0));
        assert!(cerca(Some(improvement_percent(4.0, 5.0)), -25.0));
    }

    #[test]
    fn una_alternativa_con_error_no_conserva_la_compatibilidad() {
        let con_error = report(OverallStatus::Incompatible, Some(Severity::Error));
        assert!(!preserves_compatibility(&con_error));

        let con_advertencia = report(
            OverallStatus::CompatibleConAdvertencias,
            Some(Severity::Advertencia),
        );
        assert!(preserves_compatibility(&con_advertencia));
    }

    #[test]
    fn una_alternativa_no_verificable_no_se_sugiere() {
        let no_verificable = report(OverallStatus::Incompleta, Some(Severity::NoVerificable));
        assert!(!preserves_compatibility(&no_verificable));

        let incompleta_por_piezas = report(OverallStatus::Incompleta, None);
        assert!(!preserves_compatibility(&incompleta_por_piezas));

        assert!(preserves_compatibility(&report(
            OverallStatus::Compatible,
            None
        )));
    }

    #[test]
    fn el_informe_arma_precio_por_fps_y_por_punto() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let priced = vec![
            part(Category::Cpu, 3, Some(200.0), 1),
            part(Category::Gpu, 19941, Some(300.0), 1),
            part(Category::Storage, 5002, None, 1),
        ];

        let report = build_report(
            Some("Base".to_owned()),
            &simulation(100.0),
            OverallStatus::Incompleta,
            &priced,
            &model,
        );

        assert_eq!(report.label.as_deref(), Some("Base"));
        assert!(cerca(report.total_price, 500.0));
        assert_eq!(report.price_status, PriceStatus::Parcial);
        assert_eq!(report.missing_prices.len(), 1);
        assert_eq!(report.missing_prices[0].component_id, 5002);
        assert_eq!(report.performance.len(), 2);
        assert_eq!(report.missing_performance.len(), 0);
        assert!(cerca(report.performance_points, 1821.36));
        assert!(cerca(report.price_per_point, 0.2745));
        assert!(cerca(report.games[0].price_per_fps, 5.0));
        assert_eq!(report.games[0].label.as_deref(), Some("Estimado"));
        Ok(())
    }

    #[test]
    fn un_gpu_sin_precio_deja_las_relaciones_nulas() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let priced = vec![
            part(Category::Cpu, 3, Some(200.0), 1),
            part(Category::Gpu, 19941, None, 1),
        ];

        let report = build_report(
            None,
            &simulation(100.0),
            OverallStatus::Compatible,
            &priced,
            &model,
        );

        assert!(cerca(report.total_price, 200.0));
        assert_eq!(report.price_status, PriceStatus::Parcial);
        assert!(cerca(report.performance_points, 1821.36));
        assert_eq!(report.price_per_point, None);
        assert_eq!(report.games[0].price_per_fps, None);
        assert!(report.performance[1].price_per_point.is_none());
        Ok(())
    }

    #[test]
    fn un_cpu_sin_precio_deja_las_relaciones_nulas() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let priced = vec![
            part(Category::Cpu, 3, None, 1),
            part(Category::Gpu, 19941, Some(300.0), 1),
        ];

        let report = build_report(
            None,
            &simulation(100.0),
            OverallStatus::Compatible,
            &priced,
            &model,
        );

        assert!(cerca(report.total_price, 300.0));
        assert!(cerca(report.performance_points, 1821.36));
        assert_eq!(report.price_per_point, None);
        assert_eq!(report.games[0].price_per_fps, None);
        Ok(())
    }

    #[test]
    fn una_gpu_sin_puntaje_no_infla_el_precio_por_punto() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let priced = vec![
            part(Category::Cpu, 3, Some(200.0), 1),
            part(Category::Gpu, 999_999, Some(900.0), 1),
        ];

        let report = build_report(
            None,
            &simulation(100.0),
            OverallStatus::Compatible,
            &priced,
            &model,
        );

        assert_eq!(report.performance.len(), 1);
        assert_eq!(report.missing_performance.len(), 1);
        assert_eq!(report.missing_performance[0].category, Category::Gpu);
        assert!(cerca(report.price_per_point, 0.9246));
        assert!(cerca(report.games[0].price_per_fps, 11.0));
        Ok(())
    }

    #[test]
    fn un_cpu_sin_puntaje_no_infla_el_precio_por_punto() -> Result<(), Box<dyn Error>> {
        let model = model()?;
        let priced = vec![
            part(Category::Cpu, 999_999, Some(900.0), 1),
            part(Category::Gpu, 19941, Some(300.0), 1),
        ];

        let report = build_report(
            None,
            &simulation(100.0),
            OverallStatus::Compatible,
            &priced,
            &model,
        );

        assert_eq!(report.performance.len(), 1);
        assert_eq!(report.missing_performance.len(), 1);
        assert_eq!(report.missing_performance[0].category, Category::Cpu);
        assert!(cerca(report.price_per_point, 0.1869));
        Ok(())
    }

    #[test]
    fn el_precio_del_fps_solo_cubre_cpu_y_gpu() {
        let completo = vec![
            part(Category::Cpu, 3, Some(200.0), 1),
            part(Category::Gpu, 19941, Some(300.0), 1),
            part(Category::Storage, 5002, None, 1),
        ];
        assert!(cerca(fps_price(&completo), 500.0));

        let sin_precio = vec![
            part(Category::Cpu, 3, None, 1),
            part(Category::Gpu, 19941, Some(300.0), 1),
        ];
        assert_eq!(fps_price(&sin_precio), None);

        assert_eq!(
            fps_price(&[part(Category::Storage, 5002, Some(50.0), 1)]),
            None
        );
    }

    #[test]
    fn los_puntos_ordenan_las_alternativas_de_menor_a_mayor_relacion() {
        let mut alternativas = [
            Candidate {
                component_id: 3,
                name: "A".to_owned(),
                reference_price: 300.0,
                points: 100.0,
                ratio: 3.0,
            },
            Candidate {
                component_id: 1,
                name: "B".to_owned(),
                reference_price: 200.0,
                points: 200.0,
                ratio: 1.0,
            },
        ];
        alternativas.sort_by(|left, right| {
            left.ratio
                .total_cmp(&right.ratio)
                .then_with(|| left.component_id.cmp(&right.component_id))
        });

        assert_eq!(alternativas.map(|candidate| candidate.component_id), [1, 3]);
    }
}
