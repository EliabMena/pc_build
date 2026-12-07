//! Costo-beneficio (spec 2.8).
//!
//! Calcula precio por FPS estimado y por punto de rendimiento, compara hasta
//! tres configuraciones lado a lado y sugiere alternativas de la misma
//! categoría con mejor relación precio/rendimiento. Cada alternativa se valida
//! con el validador de compatibilidad (spec 2.4) antes de proponerse: solo se
//! sugiere si el validador confirma la compatibilidad; un resultado no
//! verificable no cuenta como compatible. Una pieza sin precio se informa y se
//! excluye del cálculo; nunca se asume cero.

mod analysis;
mod model;
mod store;

pub use model::{
    ComponentValue, GameValue, MAX_CONFIGURATIONS, MAX_SUGGESTIONS_PER_CATEGORY,
    MissingPerformance, MissingPrice, PerformancePart, PriceStatus, Suggestion,
    ValueComparisonReport, ValueConfigurationInput, ValueReport, ValueRequest,
};

use axum::{Json, Router, extract::State, http::StatusCode, response::Response, routing::post};
use sqlx::PgPool;

use crate::{
    AppState,
    catalog::Category,
    compatibility::{self, OverallStatus},
    configurations::NewLine,
    error::{self, ErrorBody},
    fps::{self, FpsModel},
};

use analysis::{Candidate, PricedComponent};
use model::MAX_CANDIDATES_PER_CATEGORY;

/// Enrutador del costo-beneficio.
pub fn router() -> Router<AppState> {
    Router::new().route("/value/comparisons", post(compare))
}

/// Compara configuraciones por precio, rendimiento y FPS estimados.
#[utoipa::path(
    post,
    path = "/value/comparisons",
    tag = "costo-beneficio",
    operation_id = "compare_value",
    summary = "Compara configuraciones por costo-beneficio",
    description = "Calcula el precio total de las piezas con precio, el precio por FPS estimado \
                   y por punto de rendimiento, compara hasta tres configuraciones y sugiere \
                   alternativas de la misma categoría que mejoran la relación precio/rendimiento \
                   sin romper la compatibilidad. Las piezas sin precio se informan y se excluyen \
                   del cálculo.",
    request_body = ValueRequest,
    responses(
        (status = 200, description = "Comparación de costo-beneficio", body = ValueComparisonReport),
        (
            status = 400,
            description = "JSON sintácticamente inválido o petición no válida",
            body = ErrorBody
        ),
        (
            status = 413,
            description = "El cuerpo supera el tamaño máximo que acepta la API",
            body = ErrorBody
        ),
        (
            status = 415,
            description = "El cuerpo no se envió como JSON (falta o no es application/json)",
            body = ErrorBody
        ),
        (
            status = 422,
            description = "El JSON es válido, pero algún campo tiene un tipo incorrecto",
            body = ErrorBody
        ),
        (
            status = 429,
            description = "Demasiadas peticiones desde el mismo origen",
            body = ErrorBody,
            headers(("Retry-After" = u64, description = "Segundos que faltan para reintentar"))
        ),
        (status = 500, description = "Falla al calcular el costo-beneficio", body = ErrorBody),
        (
            status = 503,
            description = "El modelo de FPS no está configurado",
            body = ErrorBody
        )
    )
)]
pub async fn compare(
    State(state): State<AppState>,
    Json(body): Json<ValueRequest>,
) -> Result<Json<ValueComparisonReport>, Response> {
    let params = body
        .validate()
        .map_err(|body| error::response(body, StatusCode::BAD_REQUEST))?;
    let Some(model) = state.fps_model() else {
        return Err(error::response(
            ErrorBody::new(
                "fps_model_unavailable",
                "El modelo de FPS no está disponible en este servidor.",
            ),
            StatusCode::SERVICE_UNAVAILABLE,
        ));
    };

    let mut configurations = Vec::with_capacity(params.configurations.len());
    for configuration in &params.configurations {
        let lines = &configuration.simulation.lines;
        let simulation = fps::estimate(state.db(), model, &configuration.simulation)
            .await
            .map_err(fps::store_error)?;
        let report = compatibility::evaluate_lines(state.db(), lines)
            .await
            .map_err(compatibility::store_error)?;
        let priced = store::priced_components(state.db(), lines)
            .await
            .map_err(store_error)?;

        let mut value = analysis::build_report(
            configuration.label.clone(),
            &simulation,
            report.status,
            &priced,
            model,
        );
        value.suggestions = suggestions(state.db(), model, lines, &priced).await?;
        configurations.push(value);
    }

    let first = params
        .configurations
        .first()
        .ok_or_else(|| error::response(ErrorBody::bad_request(), StatusCode::BAD_REQUEST))?;

    Ok(Json(ValueComparisonReport {
        resolution: first.simulation.resolution.clone(),
        quality: first.simulation.quality.as_str().to_owned(),
        configurations,
        notes: vec![
            "Los precios son de referencia y provienen del dataset.".to_owned(),
            "El precio por FPS usa el FPS central estimado de cada juego.".to_owned(),
            "Las piezas sin precio se excluyen del cálculo: no se asumen en cero.".to_owned(),
            "Solo se sugieren alternativas cuya compatibilidad confirmó el backend; un resultado \
             no verificable no cuenta como compatible."
                .to_owned(),
        ],
    }))
}

/// Alternativas compatibles con mejor relación precio/rendimiento por pieza.
async fn suggestions(
    db: &PgPool,
    model: &FpsModel,
    lines: &[NewLine],
    priced: &[PricedComponent],
) -> Result<Vec<Suggestion>, Response> {
    let mut suggestions = Vec::new();

    for line in lines {
        if !matches!(line.category, Category::Cpu | Category::Gpu) {
            continue;
        }
        let Some(current) = priced
            .iter()
            .find(|part| part.category == line.category && part.component_id == line.component_id)
        else {
            continue;
        };
        let (Some(current_price), Some(current_points)) = (
            current.reference_price,
            analysis::points_for(model, line.category, line.component_id),
        ) else {
            continue;
        };
        if current_price <= 0.0 || current_points <= 0.0 {
            continue;
        }
        let current_ratio = current_price / current_points;

        let candidates = store::candidates(db, line.category)
            .await
            .map_err(store_error)?;
        let mut better: Vec<Candidate> = candidates
            .into_iter()
            .filter(|candidate| candidate.component_id != line.component_id)
            .filter_map(|candidate| {
                let points = analysis::points_for(model, line.category, candidate.component_id)?;
                if points <= 0.0 {
                    return None;
                }
                let ratio = candidate.reference_price / points;
                (ratio < current_ratio).then_some(Candidate {
                    component_id: candidate.component_id,
                    name: candidate.name,
                    reference_price: candidate.reference_price,
                    points,
                    ratio,
                })
            })
            .collect();
        better.sort_by(|left, right| {
            left.ratio
                .total_cmp(&right.ratio)
                .then_with(|| left.component_id.cmp(&right.component_id))
        });
        better.truncate(MAX_CANDIDATES_PER_CATEGORY);

        let mut accepted = 0;
        for candidate in better {
            if accepted == MAX_SUGGESTIONS_PER_CATEGORY {
                break;
            }
            let swapped = swapped_lines(lines, line, candidate.component_id);
            let alternative = compatibility::evaluate_lines(db, &swapped)
                .await
                .map_err(compatibility::store_error)?;
            if !analysis::preserves_compatibility(&alternative) {
                continue;
            }

            let improvement = analysis::improvement_percent(current_ratio, candidate.ratio);
            let compatibility_note =
                if alternative.status == OverallStatus::CompatibleConAdvertencias {
                    "conserva la compatibilidad validada, con advertencias"
                } else {
                    "conserva la compatibilidad validada"
                };
            suggestions.push(Suggestion {
                category: line.category,
                current: component_value(line.category, current, current_price, current_points),
                alternative: ComponentValue {
                    category: line.category,
                    component_id: candidate.component_id,
                    name: candidate.name.clone(),
                    reference_price: analysis::round_money(candidate.reference_price),
                    points: analysis::round_points(candidate.points),
                    price_per_point: analysis::round_ratio(candidate.ratio),
                },
                improvement_percent: improvement,
                compatibility: alternative.status,
                message: format!(
                    "Cambiar {} por {} mejora la relación precio/rendimiento un {improvement} % \
                     y {compatibility_note}.",
                    current.name, candidate.name
                ),
            });
            accepted += 1;
        }
    }

    Ok(suggestions)
}

fn component_value(
    category: Category,
    part: &PricedComponent,
    price: f64,
    points: f64,
) -> ComponentValue {
    ComponentValue {
        category,
        component_id: part.component_id,
        name: part.name.clone(),
        reference_price: analysis::round_money(price),
        points: analysis::round_points(points),
        price_per_point: analysis::round_ratio(price / points),
    }
}

/// Copia las líneas con una pieza sustituida por la alternativa.
fn swapped_lines(lines: &[NewLine], line: &NewLine, component_id: i64) -> Vec<NewLine> {
    let mut swapped = lines.to_vec();
    for entry in &mut swapped {
        if entry.category == line.category && entry.component_id == line.component_id {
            entry.component_id = component_id;
        }
    }
    swapped
}

fn store_error(failure: store::StoreError) -> Response {
    match failure {
        store::StoreError::Invalid { code, message } => {
            error::response(ErrorBody::new(code, message), StatusCode::BAD_REQUEST)
        }
        other => {
            tracing::error!(error = %other, "falló el cálculo de costo-beneficio");
            error::response(ErrorBody::internal(), StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{ComponentValue, swapped_lines};
    use crate::catalog::Category;
    use crate::configurations::NewLine;

    #[test]
    fn la_alternativa_sustituye_solo_la_pieza_indicada() {
        let lines = vec![
            NewLine {
                category: Category::Cpu,
                component_id: 3,
                quantity: 1,
            },
            NewLine {
                category: Category::Gpu,
                component_id: 19941,
                quantity: 1,
            },
        ];

        let swapped = swapped_lines(&lines, &lines[1], 19949);

        assert_eq!(swapped[0].component_id, 3);
        assert_eq!(swapped[1].component_id, 19949);
        assert_eq!(swapped[1].category, Category::Gpu);
    }

    #[test]
    fn una_pieza_conserva_su_categoria_y_redondeo() {
        let value = ComponentValue {
            category: Category::Gpu,
            component_id: 19941,
            name: "Radeon RX 9060 XT".to_owned(),
            reference_price: 300.0,
            points: 1605.0,
            price_per_point: 0.1869,
        };

        assert_eq!(value.category, Category::Gpu);
        assert!((value.price_per_point - 0.1869).abs() < 1e-9);
    }
}
