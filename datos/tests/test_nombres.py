import csv
from pathlib import Path

import pytest

from pc_builder_data.nombres import (
    NameRecord,
    analyze,
    build_index,
    load_alias_table,
    load_all_records,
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
        source["totals"]["distinct_names"] for source in report["sources"]
    )
    assert len(analysis.unmatched) == report["summary"]["manual_review"]
    assert all(match.record.raw.strip() for match in analysis.mappings)
    assert all(
        match.identity is None and match.reason for match in analysis.unmatched
    )
    assert report["reference"]["reference_failures"] == 0
    assert report["reference"]["gpu_failures"] == []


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
