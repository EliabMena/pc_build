import csv
from pathlib import Path

import pytest

from pc_builder_data.nombres import (
    NameRecord,
    PCPART_CATEGORIES,
    analyze,
    build_index,
    build_reference,
    load_alias_table,
    load_all_records,
    load_pcpart_rows,
    match_name,
    normalize_cpu,
    normalize_gpu,
    write_outputs,
)

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session")
def table():
    return load_alias_table(ROOT)


@pytest.fixture(scope="session")
def analysis():
    return analyze(ROOT)


@pytest.fixture(scope="session")
def gpu_index(table):
    groups, _ = load_all_records(ROOT, table)
    index, _ = build_index(
        "gpu", [record for record in groups["pcpart"] if record.kind == "gpu"], table
    )
    return index


def by_name(analysis) -> dict[tuple[str, str], object]:
    return {
        (match.record.source, match.record.raw): match
        for match in analysis.mappings
    }


def test_variantes_gpu_son_una_sola_identidad(table) -> None:
    expected = "NVIDIA GeForce RTX 4070"
    for raw in (
        "GeForce RTX 4070",
        "RTX4070",
        "NVIDIA RTX 4070",
        "ASUS RTX 4070",
    ):
        normalized = normalize_gpu(raw, table)
        assert normalized.identity == expected, raw
        assert normalized.vendor == "NVIDIA", raw


def test_marca_ensambladora_se_separa_del_chip(table) -> None:
    asus = normalize_gpu("ASUS RTX 4070", table)
    assert asus.board_partner == "ASUS"
    assert asus.vendor == "NVIDIA"
    assert asus.identity == "NVIDIA GeForce RTX 4070"

    msi = normalize_gpu("MSI GeForce RTX 3060 Ventus 2X 12G", table)
    assert msi.board_partner == "MSI"
    assert msi.vendor == "NVIDIA"

    club = normalize_gpu("Club 3D Radeon RX 6700 XT", table)
    assert club.board_partner == "Club 3D"
    assert club.vendor == "AMD"
    assert club.identity == "AMD Radeon RX 6700 XT"


def test_nombres_sucios_se_limpian(table) -> None:
    assert normalize_gpu("T400  2GB", table).identity == "NVIDIA T400 2GB"
    assert normalize_gpu("T400  2GB", table).cleaned == "T400 2GB"

    reference = normalize_gpu("AMD \u200e100-438373", table)
    assert "\u200e" not in reference.cleaned

    superscript = normalize_gpu("HIS IceQ X\u00b2 OC", table)
    assert superscript.cleaned == "HIS IceQ X2 OC"
    assert superscript.board_partner == "HIS"

    quoted = normalize_gpu("Club 3D '14", table)
    assert quoted.board_partner == "Club 3D"


def test_alias_cpu_y_ruido_de_benchmark(table) -> None:
    cases = {
        "13th Gen Intel Core i7-13700K": "Intel Core i7-13700K",
        "Intel Core i5-10400F CPU @ 2.90GHz": "Intel Core i5-10400F",
        "AMD Ryzen Threadripper 3970X 32-Core Processor": (
            "AMD Threadripper 3970X"
        ),
        "AMD FX(tm)-8120 Eight-Core Processor": "AMD FX-8120",
        "AMD Ryzen 5 5600 6-Core Processor": "AMD Ryzen 5 5600",
    }
    for raw, expected in cases.items():
        assert normalize_cpu(raw, table).identity == expected, raw


def test_variantes_moviles_no_se_fusionan(analysis) -> None:
    mapping = by_name(analysis)
    assert mapping[("fps-gpucheck", "NVIDIA GeForce GTX 980M")].identity is None
    assert mapping[("fps-gpucheck", "NVIDIA GeForce GTX 980")].identity is not None
    assert mapping[("perf-blender", "AMD Ryzen 5 5600H")].identity is None
    assert mapping[("perf-blender", "AMD Ryzen 5 5600 6-Core Processor")].identity


def test_emparejamiento_difuso_solo_para_erratas(table, gpu_index) -> None:
    typo = match_name(
        NameRecord("prueba", "gpu", "NVIDIA GeForc RTX 4070", 1),
        gpu_index,
        table,
    )
    assert typo.method == "fuzzy"
    assert typo.identity == "NVIDIA GeForce RTX 4070"

    distinta = match_name(
        NameRecord("prueba", "gpu", "NVIDIA GeForce RTX 4090 Ti", 1),
        gpu_index,
        table,
    )
    assert distinta.identity is None
    assert distinta.reason == "model_mismatch"


def test_porcentaje_por_fuente(analysis) -> None:
    sources = {source["id"]: source for source in analysis.report["sources"]}
    assert set(sources) == {"pcpart", "fps-openml", "fps-gpucheck", "perf-blender"}
    assert sources["pcpart"]["totals"]["match_pct_records"] == 100.0
    assert sources["fps-openml"]["entities"]["gpu"]["match_pct_records"] == 77.78
    assert sources["fps-openml"]["entities"]["cpu"]["match_pct_records"] == 100.0
    assert sources["fps-gpucheck"]["totals"]["matched_records"] == 112
    assert sources["perf-blender"]["entities"]["cpu"]["match_pct_records"] == 39.07
    for source in sources.values():
        assert source["totals"]["records"] >= source["totals"]["matched_records"]
        assert 0.0 <= source["totals"]["match_pct_distinct"] <= 100.0


def test_no_se_descarta_ningun_nombre(analysis) -> None:
    report = analysis.report
    assert len(analysis.mappings) == sum(
        source["totals"]["distinct_variants"] for source in report["sources"]
    )
    assert len(analysis.mappings) == report["summary"]["distinct_variants"]
    assert len(analysis.unmatched) == report["summary"]["manual_review"]
    assert all(match.record.raw.strip() for match in analysis.mappings)
    assert all(
        match.identity is None and match.reason for match in analysis.unmatched
    )
    assert report["reference"]["reference_failures"] == 0
    assert report["reference"]["gpu_failures"] == []


def test_ocho_categorias_de_referencia(analysis) -> None:
    rows = load_pcpart_rows(ROOT)
    categories = {
        category["id"]: category
        for category in analysis.report["reference"]["categories"]
    }
    expected_ids = {
        "cpu",
        "video_card",
        "motherboard",
        "memory",
        "case",
        "power_supply",
        "cpu_cooler",
        "storage",
    }
    assert set(categories) == expected_ids
    for spec in PCPART_CATEGORIES:
        category = categories[spec.category_id]
        assert category["rows_total"] == len(rows[spec.kind]), spec.kind
        assert category["records_total"] == category["rows_total"]
        assert category["identity_coverage_pct"] == 100.0
        assert category["manual_review_records"] == 0
        reference_rows = sum(
            match.record.occurrences
            for match in analysis.mappings
            if match.record.source == "pcpart" and match.record.kind == spec.kind
        )
        assert reference_rows == category["rows_total"], spec.kind


def test_variantes_de_categoria_no_se_fusionan(table) -> None:
    records = [
        NameRecord(
            "pcpart",
            "storage",
            "Samsung 990 Pro",
            1,
            attributes=(("capacity", "1000"), ("type", "SSD")),
        ),
        NameRecord(
            "pcpart",
            "storage",
            "Samsung 990 Pro",
            1,
            attributes=(("capacity", "2000"), ("type", "SSD")),
        ),
    ]
    index, matches, stats = build_reference("storage", records, table)
    assert len(index.by_key) == 2
    assert len({match.identity for match in matches}) == 2
    assert all("capacity=" in (match.identity or "") for match in matches)
    assert stats["variant_names_split"] == 1
    assert stats["rows_total"] == 2
    assert stats["manual_review_records"] == 0


def test_mismo_nombre_en_dos_categorias_no_se_mezcla(table) -> None:
    memory = NameRecord(
        "pcpart", "memory", "Corsair Vengeance 32 GB", 1,
        attributes=(("speed", "[5, 6000]"),),
    )
    storage = NameRecord(
        "pcpart", "storage", "Corsair Vengeance 32 GB", 1,
        attributes=(("capacity", "2000"),),
    )
    memory_index, memory_matches, _ = build_reference("memory", [memory], table)
    storage_index, storage_matches, _ = build_reference("storage", [storage], table)
    assert memory_index.kind == "memory"
    assert storage_index.kind == "storage"
    assert memory_index.keys != storage_index.keys
    assert memory_matches[0].normalized_key != storage_matches[0].normalized_key
    assert memory_matches[0].record.kind == "memory"
    assert storage_matches[0].record.kind == "storage"


def test_nombre_sin_identidad_va_a_revision_manual(table) -> None:
    record = NameRecord("pcpart", "storage", "", 1)
    _, matches, stats = build_reference("storage", [record], table)
    assert len(matches) == 1
    assert matches[0].identity is None
    assert matches[0].reason == "missing_name"
    assert stats["manual_review_records"] == 1
    assert stats["failures"] == [{"name": "", "reason": "missing_name"}]


def test_referencia_y_medicion_separadas(analysis) -> None:
    sources = {source["id"]: source for source in analysis.report["sources"]}
    assert sources["pcpart"]["role"] == "reference"
    for source_id in ("fps-openml", "fps-gpucheck", "perf-blender"):
        assert sources[source_id]["role"] == "measurement"

    matching = analysis.report["matching"]
    assert matching["role"] == "measurement"
    assert matching["measured_kinds"] == ["gpu", "cpu"]
    assert set(matching["not_measured_kinds"]) == {
        "motherboard",
        "memory",
        "case",
        "power_supply",
        "cpu_cooler",
        "storage",
    }
    assert {source["id"] for source in matching["sources"]} == {
        "fps-openml",
        "fps-gpucheck",
        "perf-blender",
    }


def test_categorias_fuera_de_alcance_explicitas(analysis) -> None:
    out_of_scope = analysis.report["out_of_scope"]
    categories = {category["id"] for category in out_of_scope["categories"]}
    assert {
        "external-hard-drive",
        "case-fan",
        "fan-controller",
        "keyboard",
        "monitor",
        "os",
    } <= categories
    assert "internal-hard-drive" not in categories
    assert {source["id"] for source in out_of_scope["sources"]} == {
        "specs-tpu",
        "steam-req",
    }
    reference_ids = {
        category["id"] for category in analysis.report["reference"]["categories"]
    }
    assert reference_ids == {
        "cpu",
        "video_card",
        "motherboard",
        "memory",
        "case",
        "power_supply",
        "cpu_cooler",
        "storage",
    }

    all_pcpart_files = {
        path.stem
        for path in (ROOT / "congelado" / "pcpart" / "data" / "json").glob("*.json")
    }
    included_files = {
        spec.source_file.removesuffix(".json") for spec in PCPART_CATEGORIES
    }
    assert categories == all_pcpart_files - included_files


def test_categorias_nuevas_separan_variantes(analysis) -> None:
    categories = {
        category["id"]: category
        for category in analysis.report["reference"]["categories"]
    }
    for category_id in (
        "motherboard",
        "memory",
        "case",
        "power_supply",
        "cpu_cooler",
        "storage",
    ):
        category = categories[category_id]
        assert category["variant_names_split"] > 0, category_id
        assert category["identities"] > 0, category_id
        assert category["distinct_variants"] >= category["identities"]


def test_lista_de_no_emparejados_disponible(analysis, tmp_path) -> None:
    write_outputs(analysis, tmp_path)
    alias_path = tmp_path / "informes" / "1.3-alias.csv"
    unmatched_path = tmp_path / "informes" / "1.3-no-emparejados.csv"
    report_path = tmp_path / "informes" / "1.3-normalizacion.json"
    assert alias_path.is_file()
    assert unmatched_path.is_file()
    assert report_path.is_file()

    with alias_path.open(encoding="utf-8") as handle:
        mappings = list(csv.DictReader(handle))
    assert len(mappings) == len(analysis.mappings)
    with unmatched_path.open(encoding="utf-8") as handle:
        unmatched = list(csv.DictReader(handle))
    assert len(unmatched) == len(analysis.unmatched)
    assert all(
        row["identity"]
        for row in mappings
        if row["method"] in {"reference", "exact", "fuzzy"}
    )
    assert all(row["reason"] for row in unmatched)
    assert all(row["raw_name"] for row in unmatched)


def test_licencias_y_atribucion(analysis) -> None:
    sources = {source["id"]: source for source in analysis.report["sources"]}
    assert sources["fps-openml"]["license"] == "CC BY"
    assert sources["fps-openml"]["citation"]
    assert "citar al autor" in sources["fps-openml"]["license_obligations"]
    assert "CC BY" in sources["fps-openml"]["attribution"]

    assert sources["fps-gpucheck"]["approved_for_load"] is False
    assert sources["fps-gpucheck"]["license_observed"] == "CC0: Public Domain"

    assert "PCPartPicker" in sources["pcpart"]["attribution"]
    assert sources["perf-blender"]["license"] == "CC0"


def test_marcas_ensambladoras_y_colisiones(analysis) -> None:
    partners = analysis.report["board_partners"]
    assert partners["rows"] == 6636
    assert partners["unknown"] == 0
    assert partners["detected"] + partners["reference_card"] == partners["rows"]

    collisions = analysis.report["reference"]["collisions"]["cpu"]
    assert any(
        collision["identity"] == "Intel Core i7-10700K"
        for collision in collisions
    )


def test_variantes_de_memoria_no_se_unen_al_modelo_base(analysis) -> None:
    mapping = by_name(analysis)
    for raw in (
        "NVIDIA GeForce GTX 1060 6 GB GDDR5X",
        "NVIDIA GeForce GTX 1070 GDDR5X",
        "NVIDIA GeForce GTX 1080 11Gbps",
    ):
        match = mapping[("fps-openml", raw)]
        assert match.identity is None, raw
        assert match.reason == "model_mismatch", raw

    assert mapping[("fps-gpucheck", "NVIDIA GeForce GTX 1070")].identity
    assert mapping[("fps-gpucheck", "NVIDIA GeForce GTX 1080")].identity


def test_configuracion_2x_no_se_une_a_una_cpu_unica(analysis, table) -> None:
    mapping = by_name(analysis)
    dual = mapping[
        ("perf-blender", "2X Intel Xeon CPU E5-2620 v3 @ 2.40GHz")
    ]
    assert dual.identity is None
    assert dual.reason == "multi_socket"
    assert "multi_socket" in dual.flags

    normalized = normalize_cpu(
        "2X Intel Xeon CPU E5-2620 v3 @ 2.40GHz", table
    )
    assert normalized.identity == "Intel Xeon E5-2620 v3"
    assert "multi_socket" in normalized.flags

    single = normalize_cpu("Intel Xeon CPU E5-2620 v3 @ 2.40GHz", table)
    assert single.identity == "Intel Xeon E5-2620 v3"
    assert "multi_socket" not in single.flags


def test_titan_x_ambiguo_va_a_revision_manual(analysis, gpu_index, table) -> None:
    mapping = by_name(analysis)
    assert mapping[("fps-gpucheck", "NVIDIA GeForce GTX TITAN X")].identity == (
        "NVIDIA GeForce GTX Titan X"
    )
    assert mapping[("fps-gpucheck", "NVIDIA TITAN Xp")].identity == (
        "NVIDIA Titan Xp"
    )

    bare = match_name(
        NameRecord("prueba", "gpu", "NVIDIA TITAN X", 1), gpu_index, table
    )
    assert bare.identity is None
    assert bare.method == "ambiguous"
    assert bare.reason == "ambiguous_variant"


def test_coma_no_corta_variantes_discriminantes(table) -> None:
    eight = normalize_gpu("NVIDIA GeForce RTX 3060, 8GB", table)
    twelve = normalize_gpu("NVIDIA GeForce RTX 3060, 12GB", table)
    assert eight.identity == "NVIDIA GeForce RTX 3060 8GB"
    assert twelve.identity == "NVIDIA GeForce RTX 3060 12GB"

    cores = normalize_cpu(
        "AMD A9-9425 RADEON R5, 5 COMPUTE CORES 2C+3G", table
    )
    assert "COMPUTE" not in (cores.identity or "").upper()
