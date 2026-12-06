import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from pc_builder_data import fuentes


def now_fijo() -> datetime:
    return datetime(2026, 12, 6, 4, 0, 0, tzinfo=timezone.utc)


def fake_fetch_for(payloads: dict[str, bytes]):
    calls: list[str] = []

    def fetch(url: str, destination: Path) -> None:
        calls.append(url)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(payloads[url])

    return fetch, calls


def openml_payloads() -> dict[str, bytes]:
    current = {
        "data_set_description": {
            "id": "44992",
            "name": "fps_benchmark",
            "version": "2",
            "licence": "CC BY",
            "citation": "Peeters, Sven.",
            "description": "Solo filas fps-benchmark.",
        }
    }
    original = {
        "data_set_description": {
            "id": "42737",
            "name": "fps-in-video-games",
            "licence": "CC_BY",
            "citation": "Peeters, Sven.",
            "description": (
                "**Source**: userbenchmark.com, fpsbenchmark.com, "
                "techpowerup.com - June 2020"
            ),
        }
    }
    dataset = fuentes.get_source("fps-openml")
    return {
        dataset.source_url: b"PAR1-parquet-falso",
        fuentes.OPENML_METADATA_44992: json.dumps(current).encode("utf-8"),
        fuentes.OPENML_METADATA_42737: json.dumps(original).encode("utf-8"),
    }


def test_lista_de_fuentes_es_cerrada_y_completa() -> None:
    assert [source.id for source in fuentes.SOURCES] == [
        "pcpart",
        "fps-openml",
        "fps-gpucheck",
        "perf-blender",
        "specs-tpu",
    ]
    assert "steam-req" not in fuentes.SOURCE_BY_ID


def test_pcpart_fija_commit_y_no_ejecuta_scraper(tmp_path: Path) -> None:
    source = fuentes.get_source("pcpart")
    assert source.commit == fuentes.PCPART_COMMIT
    assert len(source.commit) == 40

    calls: list[list[str]] = []

    def fake_git(args, cwd):
        calls.append(list(args))
        repo = Path(cwd)
        if args[0] == "fetch":
            (repo / "data" / "json").mkdir(parents=True)
            (repo / "data" / "json" / "cpu.json").write_text("[]", encoding="utf-8")
            (repo / "LICENSE").write_text("MIT", encoding="utf-8")
            (repo / "README.md").write_text("README", encoding="utf-8")
            (repo / "API.md").write_text("API", encoding="utf-8")
            return ""
        if args[0] == "rev-parse":
            return fuentes.PCPART_COMMIT + "\n"
        return ""

    record = fuentes.acquire_source(
        source, tmp_path, git_runner=fake_git, now=now_fijo
    )

    assert record["state"] == "frozen"
    assert record["commit"] == fuentes.PCPART_COMMIT
    assert record["hash_scope"] == "tree"
    assert (tmp_path / "congelado" / "pcpart" / "data" / "json" / "cpu.json").is_file()
    assert all(call[0] in {"init", "remote", "fetch", "checkout", "rev-parse"} for call in calls)
    assert not any("npm" in call or "scrape" in call for call in calls)


def test_fps_openml_documenta_fuentes_internas(tmp_path: Path) -> None:
    source = fuentes.get_source("fps-openml")
    fetch, calls = fake_fetch_for(openml_payloads())

    record = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)

    target = tmp_path / "congelado" / "fps-openml"
    assert record["state"] == "frozen"
    assert record["hash"] == fuentes.sha256_file(target / "dataset_44992.pq")
    assert record["hash_scope"] == "dataset_44992.pq"
    assert (target / "fuentes_internas.json").is_file()
    internal = json.loads((target / "fuentes_internas.json").read_text(encoding="utf-8"))
    assert internal["original_dataset"]["openml_id"] == 42737
    assert "userbenchmark.com" in internal["original_dataset"]["source"]
    assert len(calls) == 3


def test_perf_blender_descarga_search_data(tmp_path: Path) -> None:
    source = fuentes.get_source("perf-blender")
    payload = json.dumps({"columns": [], "rows": []}).encode("utf-8")
    fetch, _ = fake_fetch_for({source.source_url: payload})

    record = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)

    target = tmp_path / "congelado" / "perf-blender"
    assert record["state"] == "frozen"
    assert record["hash"] == fuentes.sha256_file(target / "benchmarks-query.json")
    assert record["license"] == "CC0"
    assert record["version"] == "Blender 5.3.0"


def test_perf_blender_rechaza_respuesta_inesperada(tmp_path: Path) -> None:
    source = fuentes.get_source("perf-blender")
    fetch, _ = fake_fetch_for({source.source_url: b"<html>no es json</html>"})

    with pytest.raises(json.JSONDecodeError):
        fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)


def test_fps_gpucheck_es_manual_y_no_se_descarga(tmp_path: Path) -> None:
    source = fuentes.get_source("fps-gpucheck")
    fetch, calls = fake_fetch_for({})

    record = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)

    assert record["state"] == "manual_pending"
    assert record["hash"] is None
    assert record["license"] == "sin_verificar"
    assert record["approved_for_load"] is False
    assert calls == []


def test_fps_gpucheck_registra_archivo_manual(tmp_path: Path) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    (target / "gpus.json").write_text('{"gpus": []}', encoding="utf-8")
    fetch, calls = fake_fetch_for({})

    record = fuentes.acquire_source(
        source,
        tmp_path,
        fetch=fetch,
        license_reader=lambda url: (
            '<script>{"license":{"@type":"CreativeWork",'
            '"name":"CC0: Public Domain"}}</script>'
        ),
        now=now_fijo,
    )

    assert record["state"] == "frozen"
    assert record["hash"] == fuentes.sha256_tree(target)
    assert record["hash_scope"] == "tree"
    assert record["license"] == "sin_verificar"
    assert record["license_observed"] == "CC0: Public Domain"
    assert record["approved_for_load"] is False
    assert calls == []


def test_specs_tpu_esta_bloqueada_y_no_se_toca(tmp_path: Path) -> None:
    source = fuentes.get_source("specs-tpu")
    fetch, calls = fake_fetch_for({})

    record = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)

    assert source.mode == "blocked"
    assert record["state"] == "blocked"
    assert record["hash"] is None
    assert record["license"] == "sin_verificar"
    assert record["approved_for_load"] is False
    assert calls == []
    assert not (tmp_path / "congelado" / "specs-tpu").exists()


def test_hash_de_arbol_es_determinista(tmp_path: Path) -> None:
    first = tmp_path / "a"
    second = tmp_path / "b"
    for root in (first, second):
        (root / "sub").mkdir(parents=True)
        (root / "sub" / "x.json").write_text("uno", encoding="utf-8")
        (root / "y.csv").write_text("dos", encoding="utf-8")

    assert fuentes.sha256_tree(first) == fuentes.sha256_tree(second)

    (second / "y.csv").write_text("tres", encoding="utf-8")
    assert fuentes.sha256_tree(first) != fuentes.sha256_tree(second)


def test_fuentes_json_lista_todas_las_fuentes(tmp_path: Path) -> None:
    records = [
        fuentes.describe_source(source, tmp_path, now=now_fijo)
        for source in fuentes.SOURCES
    ]
    payload = fuentes.write_fuentes_json(
        tmp_path / "fuentes.json", records, generated_at="2026-12-06T04:00:00Z"
    )

    assert payload["generated_at"] == "2026-12-06T04:00:00Z"
    assert [record["id"] for record in payload["sources"]] == [
        "pcpart",
        "fps-openml",
        "fps-gpucheck",
        "perf-blender",
        "specs-tpu",
    ]
    for record in payload["sources"]:
        assert {
            "downloaded_at",
            "license",
            "source_url",
            "hash",
            "hash_algorithm",
            "hash_scope",
            "state",
            "commit",
            "version",
        } <= set(record)

    blocked = next(r for r in payload["sources"] if r["id"] == "specs-tpu")
    assert blocked["state"] == "blocked"
    assert blocked["hash"] is None
    assert blocked["reason"]
