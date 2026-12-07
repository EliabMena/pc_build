import dataclasses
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


def pcpart_aprobado_para(fingerprint: str) -> fuentes.SourceDef:
    """Define pcpart con la autorización explícita ligada a una huella."""

    return dataclasses.replace(
        fuentes.get_source("pcpart"),
        approval=fuentes.Approval(
            fingerprint=fingerprint,
            state="aprobada_academico",
            authorization=fuentes.PCPART_AUTHORIZATION,
            cita_informe=fuentes.PCPART_CITATION,
        ),
    )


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

    # Una copia con huella distinta a la aprobada no se autoriza sola.
    assert record["state"] == "congelada"
    assert record["approved_for_load"] is False
    assert "authorization" not in record
    assert "cita_informe" not in record
    assert record["license_verification"] == "partial"
    assert record["license"] == "MIT (código); datos sin_verificar"
    assert record["commit"] == fuentes.PCPART_COMMIT
    assert record["hash_scope"] == "tree"
    assert "no comercial" in " ".join(record["license_obligations"])
    assert "PCPartPicker" in record["license_detail"]
    assert "mayo de 2024" in record["notes"]
    assert (tmp_path / "congelado" / "pcpart" / "data" / "json" / "cpu.json").is_file()
    assert all(call[0] in {"init", "remote", "fetch", "checkout", "rev-parse"} for call in calls)
    assert not any("npm" in call or "scrape" in call for call in calls)


def test_pcpart_reejecutado_conserva_aprobacion_y_cita(tmp_path: Path) -> None:
    source = fuentes.get_source("pcpart")
    target = tmp_path / "congelado" / "pcpart"
    (target / "data").mkdir(parents=True)
    (target / "data" / "cpu.json").write_text("[]", encoding="utf-8")
    digest = fuentes.sha256_tree(target)
    aprobado = pcpart_aprobado_para(digest)

    def prohibido_git(args, cwd) -> str:
        raise AssertionError(f"No debía ejecutar git: {args}")

    first = fuentes.acquire_source(
        aprobado, tmp_path, git_runner=prohibido_git, now=now_fijo
    )
    assert first["state"] == "aprobada_academico"
    assert first["approved_for_load"] is True
    assert first["authorization"] == fuentes.PCPART_AUTHORIZATION
    assert first["cita_informe"] == fuentes.PCPART_CITATION
    # La autorización académica no convierte los términos en licencia verificada.
    assert first["license_verification"] == "partial"
    registrar([first], tmp_path)

    # Reejecutar con la definición sin huella aprobada conserva la decisión
    # previa porque la copia verificada sigue siendo la misma.
    segundo = fuentes.acquire_source(
        source, tmp_path, git_runner=prohibido_git, now=now_fijo
    )

    assert segundo["state"] == "aprobada_academico"
    assert segundo["approved_for_load"] is True
    assert segundo["cita_informe"] == fuentes.PCPART_CITATION
    assert segundo["authorization"] == fuentes.PCPART_AUTHORIZATION
    assert segundo["hash"] == first["hash"] == digest
    assert segundo["hash"] == fuentes.sha256_tree(target)
    assert segundo["license_verification"] == "partial"


def test_pcpart_actualizacion_distinta_no_hereda_aprobacion(tmp_path: Path) -> None:
    target = tmp_path / "congelado" / "pcpart"
    (target / "data").mkdir(parents=True)
    (target / "data" / "cpu.json").write_text("[]", encoding="utf-8")
    aprobado = pcpart_aprobado_para(fuentes.sha256_tree(target))

    def prohibido_git(args, cwd) -> str:
        raise AssertionError(f"No debía ejecutar git: {args}")

    first = fuentes.acquire_source(
        aprobado, tmp_path, git_runner=prohibido_git, now=now_fijo
    )
    assert first["approved_for_load"] is True
    registrar([first], tmp_path)
    contenido_anterior = (target / "data" / "cpu.json").read_bytes()

    def fake_git(args, cwd):
        repo = Path(cwd)
        if args[0] == "fetch":
            (repo / "data" / "json").mkdir(parents=True)
            (repo / "data" / "json" / "cpu.json").write_text(
                '[{"id": "nuevo"}]', encoding="utf-8"
            )
            return ""
        if args[0] == "rev-parse":
            return fuentes.PCPART_COMMIT + "\n"
        return ""

    segundo = fuentes.acquire_source(
        aprobado, tmp_path, git_runner=fake_git, now=now_fijo, update=True
    )

    assert segundo["state"] == "congelada"
    assert segundo["approved_for_load"] is False
    assert "authorization" not in segundo
    assert "cita_informe" not in segundo
    assert segundo["license_verification"] == "partial"
    assert segundo["hash"] != first["hash"]
    assert segundo["path"] != first["path"]
    assert (target / "data" / "cpu.json").read_bytes() == contenido_anterior
    assert (target / "2026-12-06" / "data" / "json" / "cpu.json").is_file()


def test_fps_openml_documenta_fuentes_internas(tmp_path: Path) -> None:
    source = fuentes.get_source("fps-openml")
    fetch, calls = fake_fetch_for(openml_payloads())

    record = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)

    target = tmp_path / "congelado" / "fps-openml"
    assert record["state"] == "congelada"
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
    assert record["state"] == "congelada"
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

    assert record["state"] == "pendiente_manual"
    assert record["hash"] is None
    assert record["license"] == "CC0 (declarada en Kaggle); términos sin verificar"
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

    assert record["state"] == "congelada"
    assert record["hash"] == fuentes.sha256_tree(target)
    assert record["hash_scope"] == "tree"
    assert record["license"] == "CC0 (declarada en Kaggle); términos sin verificar"
    assert record["license_observed"] == "CC0: Public Domain"
    assert record["approved_for_load"] is False
    assert calls == []


def test_specs_tpu_esta_bloqueada_y_no_se_toca(tmp_path: Path) -> None:
    source = fuentes.get_source("specs-tpu")
    fetch, calls = fake_fetch_for({})

    record = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)

    assert source.mode == "blocked"
    assert record["state"] == "bloqueada"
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
    assert blocked["state"] == "bloqueada"
    assert blocked["hash"] is None
    assert blocked["reason"]


def registrar(records, tmp_path: Path) -> None:
    fuentes.write_fuentes_json(
        tmp_path / "fuentes.json", records, generated_at="2026-12-06T04:00:00Z"
    )


def test_reejecutar_solo_verifica_hashes_sin_red(tmp_path: Path) -> None:
    source = fuentes.get_source("fps-openml")
    fetch, _ = fake_fetch_for(openml_payloads())
    first = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)
    registrar([first], tmp_path)

    target = tmp_path / "congelado" / "fps-openml" / "dataset_44992.pq"
    antes_hash = fuentes.sha256_file(target)
    antes_mtime = target.stat().st_mtime_ns

    def fetch_prohibido(url: str, destination: Path) -> None:
        raise AssertionError(f"No debía descargar: {url}")

    segundo = fuentes.acquire_source(
        source, tmp_path, fetch=fetch_prohibido, now=now_fijo
    )

    assert segundo["state"] == "congelada"
    assert segundo["hash"] == first["hash"] == antes_hash
    assert segundo["registered_at"] == first["registered_at"]
    assert segundo["downloaded_at"] == first["downloaded_at"]
    assert target.stat().st_mtime_ns == antes_mtime


def test_actualizacion_explicita_conserva_la_copia_anterior(tmp_path: Path) -> None:
    source = fuentes.get_source("perf-blender")
    primero = json.dumps({"columns": ["a"], "rows": [[1]]}).encode("utf-8")
    segundo_payload = json.dumps({"columns": ["a"], "rows": [[2]]}).encode("utf-8")
    fetch, _ = fake_fetch_for({source.source_url: primero})
    first = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)
    registrar([first], tmp_path)

    target = tmp_path / "congelado" / "perf-blender"
    anterior = target / "benchmarks-query.json"
    contenido_anterior = anterior.read_bytes()

    fetch, _ = fake_fetch_for({source.source_url: segundo_payload})
    second = fuentes.acquire_source(
        source, tmp_path, fetch=fetch, now=now_fijo, update=True
    )

    fechada = target / "2026-12-06" / "benchmarks-query.json"
    assert fechada.is_file()
    assert anterior.is_file()
    assert anterior.read_bytes() == contenido_anterior
    assert second["path"] == "congelado/perf-blender/2026-12-06"
    assert second["hash"] == fuentes.sha256_file(fechada)
    assert second["hash"] != first["hash"]
    assert second["state"] == "congelada"


def test_perf_blender_no_se_redescarga_si_falta_la_copia(tmp_path: Path) -> None:
    source = fuentes.get_source("perf-blender")
    payload = json.dumps({"columns": [], "rows": []}).encode("utf-8")
    fetch, _ = fake_fetch_for({source.source_url: payload})
    first = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)
    registrar([first], tmp_path)

    fuentes.remove_tree(tmp_path / "congelado" / "perf-blender")

    def fetch_prohibido(url: str, destination: Path) -> None:
        raise AssertionError(f"No debía descargar: {url}")

    segundo = fuentes.acquire_source(
        source, tmp_path, fetch=fetch_prohibido, now=now_fijo
    )

    assert segundo["state"] == "error"
    assert "única recuperable" in segundo["reason"]
    assert not (tmp_path / "congelado" / "perf-blender").exists()


def test_perf_blender_perdido_solo_se_actualiza_con_flag(tmp_path: Path) -> None:
    source = fuentes.get_source("perf-blender")
    primero = json.dumps({"columns": ["a"], "rows": [[1]]}).encode("utf-8")
    fetch, _ = fake_fetch_for({source.source_url: primero})
    first = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)
    registrar([first], tmp_path)
    fuentes.remove_tree(tmp_path / "congelado" / "perf-blender")

    def fetch_prohibido(url: str, destination: Path) -> None:
        raise AssertionError(f"No debía descargar sin --update: {url}")

    sin_flag = fuentes.acquire_source(
        source, tmp_path, fetch=fetch_prohibido, now=now_fijo
    )
    assert sin_flag["state"] == "error"
    assert sin_flag["hash"] == first["hash"]
    assert "única recuperable" in sin_flag["reason"]
    assert second_survives(first, sin_flag)
    assert not (tmp_path / "congelado" / "perf-blender").exists()

    segundo = json.dumps({"columns": ["a"], "rows": [[2]]}).encode("utf-8")
    fetch, _ = fake_fetch_for({source.source_url: segundo})
    con_flag = fuentes.acquire_source(
        source, tmp_path, fetch=fetch, now=now_fijo, update=True
    )

    fechada = tmp_path / "congelado" / "perf-blender" / "2026-12-06"
    assert con_flag["state"] == "congelada"
    assert con_flag["path"] == "congelado/perf-blender/2026-12-06"
    assert fechada.is_dir()
    assert con_flag["hash"] == fuentes.sha256_file(
        fechada / "benchmarks-query.json"
    )
    assert con_flag["hash"] != first["hash"]


def test_fps_gpucheck_update_sin_copia_previa_rechaza_el_hash(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    (target / "gpus.json").write_text('{"gpus": []}', encoding="utf-8")

    first = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
    )
    registrar([first], tmp_path)
    (target / "gpus.json").write_text('{"gpus": ["nuevo"]}', encoding="utf-8")
    antes = snapshot_files(tmp_path)

    def reader_prohibido(url: str) -> str:
        raise AssertionError(f"No debía leer la página: {url}")

    segundo = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=reader_prohibido,
        now=now_fijo,
        update=True,
    )

    assert segundo["state"] == "error"
    assert segundo["hash"] == first["hash"]
    assert second_survives(first, segundo)
    assert "no se conserva" in segundo["reason"]
    assert "no se aceptó el hash nuevo" in segundo["reason"]
    assert snapshot_files(tmp_path) == antes
    assert not list(target.glob("2026-*"))


def test_fps_gpucheck_update_con_copia_previa_y_nueva_fechada(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    anterior = target / "gpus.json"
    anterior.write_text('{"gpus": []}', encoding="utf-8")

    first = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
    )
    registrar([first], tmp_path)
    contenido_anterior = anterior.read_bytes()

    nueva = target / "2026-12-05"
    nueva.mkdir()
    (nueva / "gpus.json").write_text('{"gpus": ["nuevo"]}', encoding="utf-8")

    segundo = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
        update=True,
    )

    assert segundo["state"] == "congelada"
    assert segundo["path"] == "congelado/fps-gpucheck/2026-12-05"
    assert segundo["hash"] == fuentes.sha256_tree(nueva)
    assert segundo["hash"] != first["hash"]
    assert anterior.read_bytes() == contenido_anterior

    registrar([segundo], tmp_path)
    tercero = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
    )
    assert tercero["state"] == "congelada"
    assert tercero["hash"] == segundo["hash"]
    assert tercero["path"] == segundo["path"]


def test_fps_gpucheck_update_exige_una_sola_copia_nueva_fechada(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    (target / "gpus.json").write_text('{"gpus": []}', encoding="utf-8")
    first = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
    )
    registrar([first], tmp_path)

    for name in ("2026-12-05", "2026-12-06"):
        dated = target / name
        dated.mkdir()
        (dated / "gpus.json").write_text(f'{{"gpus": ["{name}"]}}', encoding="utf-8")

    segundo = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
        update=True,
    )

    assert segundo["state"] == "error"
    assert segundo["hash"] == first["hash"]
    assert second_survives(first, segundo)
    assert "más de una copia nueva fechada" in segundo["reason"]


def test_fps_gpucheck_segunda_actualizacion_ignora_copias_viejas(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    (target / "gpus.json").write_text('{"gpus": []}', encoding="utf-8")
    first = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
    )
    registrar([first], tmp_path)

    primera = target / "2026-12-05"
    primera.mkdir()
    (primera / "gpus.json").write_text('{"gpus": ["primera"]}', encoding="utf-8")
    segundo = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
        update=True,
    )
    assert segundo["state"] == "congelada"
    assert segundo["path"] == "congelado/fps-gpucheck/2026-12-05"
    registrar([segundo], tmp_path)

    vieja = target / "2026-12-04"
    vieja.mkdir()
    (vieja / "gpus.json").write_text('{"gpus": ["vieja"]}', encoding="utf-8")
    tercera = target / "2026-12-07"
    tercera.mkdir()
    (tercera / "gpus.json").write_text('{"gpus": ["tercera"]}', encoding="utf-8")
    tercero = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin licencia</html>",
        now=now_fijo,
        update=True,
    )

    assert tercero["state"] == "congelada"
    assert tercero["path"] == "congelado/fps-gpucheck/2026-12-07"
    assert (target / "2026-12-05" / "gpus.json").is_file()
    assert (target / "2026-12-04" / "gpus.json").is_file()
    assert (target / "gpus.json").is_file()


def test_copia_alterada_se_detecta_sin_descargar(tmp_path: Path) -> None:
    source = fuentes.get_source("perf-blender")
    payload = json.dumps({"columns": [], "rows": []}).encode("utf-8")
    fetch, _ = fake_fetch_for({source.source_url: payload})
    first = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)
    registrar([first], tmp_path)

    target = tmp_path / "congelado" / "perf-blender" / "benchmarks-query.json"
    target.write_text('{"columns": [], "rows": [], "alterado": true}', encoding="utf-8")

    def fetch_prohibido(url: str, destination: Path) -> None:
        raise AssertionError(f"No debía descargar: {url}")

    segundo = fuentes.acquire_source(
        source, tmp_path, fetch=fetch_prohibido, now=now_fijo
    )

    assert segundo["state"] == "error"
    assert segundo["hash"] == first["hash"]
    assert segundo["downloaded_at"] == first["downloaded_at"]
    assert segundo["path"] == first["path"]
    assert segundo["reason"] == (
        "El hash de la copia congelada no coincide con fuentes.json; "
        "no se descargó ni modificó. Use --update para reemplazarla."
    )
    assert second_survives(first, segundo)
    assert target.read_text(encoding="utf-8") == (
        '{"columns": [], "rows": [], "alterado": true}'
    )


def second_survives(first: dict, second: dict) -> bool:
    """True si el error conserva todo el registro salvo estado y motivo."""

    return {
        key: value for key, value in first.items() if key not in {"state", "reason"}
    } == {
        key: value for key, value in second.items() if key not in {"state", "reason"}
    }


def test_fps_gpucheck_relee_sin_red_y_conserva_licencia_observada(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    (target / "gpus.json").write_text('{"gpus": []}', encoding="utf-8")

    first = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: (
            '<script>{"license":{"@type":"CreativeWork",'
            '"name":"CC0: Public Domain"}}</script>'
        ),
        now=now_fijo,
    )
    registrar([first], tmp_path)

    def reader_prohibido(url: str) -> str:
        raise AssertionError(f"No debía leer la página: {url}")

    segundo = fuentes.acquire_source(
        source, tmp_path, license_reader=reader_prohibido, now=now_fijo
    )

    assert segundo["state"] == "congelada"
    assert segundo["hash"] == first["hash"]
    assert segundo["license"] == "CC0 (declarada en Kaggle); términos sin verificar"
    assert segundo["license_observed"] == "CC0: Public Domain"
    assert segundo["approved_for_load"] is False


def snapshot_files(root: Path) -> dict[str, tuple[int, bytes]]:
    """Instantánea de contenido y mtime de todos los archivos del árbol."""

    return {
        path.relative_to(root).as_posix(): (
            path.stat().st_mtime_ns,
            path.read_bytes(),
        )
        for path in root.rglob("*")
        if path.is_file()
    }


def preparar_todas_las_fuentes(tmp_path: Path) -> list[dict]:
    """Deja copias válidas y fuentes.json para una reejecución sin cambios."""

    congelado = tmp_path / "congelado"
    (congelado / "pcpart" / "data").mkdir(parents=True)
    (congelado / "pcpart" / "data" / "cpu.json").write_text("[]", encoding="utf-8")
    (congelado / "fps-openml").mkdir(parents=True)
    (congelado / "fps-openml" / "dataset_44992.pq").write_bytes(b"PAR1")
    (congelado / "perf-blender").mkdir(parents=True)
    (congelado / "perf-blender" / "benchmarks-query.json").write_text(
        json.dumps({"columns": [], "rows": []}), encoding="utf-8"
    )
    (congelado / "fps-gpucheck").mkdir(parents=True)
    (congelado / "fps-gpucheck" / "gpus.json").write_text(
        '{"gpus": []}', encoding="utf-8"
    )

    def prohibido_fetch(url: str, destination: Path) -> None:
        raise AssertionError(f"No debía descargar: {url}")

    def prohibido_git(args, cwd) -> str:
        raise AssertionError(f"No debía ejecutar git: {args}")

    records = [
        fuentes.acquire_source(
            source,
            tmp_path,
            fetch=prohibido_fetch,
            git_runner=prohibido_git,
            license_reader=lambda url: (
                '<script>{"license":{"@type":"CreativeWork",'
                '"name":"CC0: Public Domain"}}</script>'
            ),
            now=now_fijo,
        )
        for source in fuentes.SOURCES
    ]
    registrar(records, tmp_path)
    return records


def acquire_all_sin_red(real):
    """Envuelve acquire_all para fallar si intenta usar la red o git."""

    def wrapper(*args, **kwargs):
        def prohibido_fetch(url: str, destination: Path) -> None:
            raise AssertionError(f"No debía descargar: {url}")

        def prohibido_git(args, cwd) -> str:
            raise AssertionError(f"No debía ejecutar git: {args}")

        def prohibido_reader(url: str) -> str:
            raise AssertionError(f"No debía leer la página: {url}")

        kwargs["fetch"] = prohibido_fetch
        kwargs["git_runner"] = prohibido_git
        kwargs["license_reader"] = prohibido_reader
        return real(*args, **kwargs)

    return wrapper


def test_fps_gpucheck_hash_alterado_conserva_registro_sin_red(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    (target / "gpus.json").write_text('{"gpus": []}', encoding="utf-8")

    first = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: (
            '<script>{"license":{"@type":"CreativeWork",'
            '"name":"CC0: Public Domain"}}</script>'
        ),
        now=now_fijo,
    )
    registrar([first], tmp_path)
    (target / "gpus.json").write_text('{"gpus": ["alterado"]}', encoding="utf-8")
    antes = snapshot_files(tmp_path)

    def prohibido_fetch(url: str, destination: Path) -> None:
        raise AssertionError(f"No debía descargar: {url}")

    def prohibido_reader(url: str) -> str:
        raise AssertionError(f"No debía leer la página: {url}")

    segundo = fuentes.acquire_source(
        source,
        tmp_path,
        fetch=prohibido_fetch,
        license_reader=prohibido_reader,
        now=now_fijo,
    )

    assert segundo["state"] == "error"
    assert segundo["hash"] == first["hash"]
    assert segundo["license_observed"] == "CC0: Public Domain"
    assert second_survives(first, segundo)
    assert "no se modificó el archivo" in segundo["reason"]
    assert snapshot_files(tmp_path) == antes


def test_main_no_reescribe_ni_hace_red_si_no_hay_cambios(
    tmp_path: Path, monkeypatch
) -> None:
    preparar_todas_las_fuentes(tmp_path)
    monkeypatch.setattr(
        fuentes, "acquire_all", acquire_all_sin_red(fuentes.acquire_all)
    )
    antes = snapshot_files(tmp_path)

    assert fuentes.main(["--root", str(tmp_path)]) == 0

    assert snapshot_files(tmp_path) == antes


def test_main_conserva_aprobacion_y_cita_de_pcpart(
    tmp_path: Path, monkeypatch
) -> None:
    preparar_todas_las_fuentes(tmp_path)
    # El registro guardado es la autorización explícita de esa huella.
    fuentes_path = tmp_path / "fuentes.json"
    payload = json.loads(fuentes_path.read_text(encoding="utf-8"))
    pcpart = next(
        record for record in payload["sources"] if record["id"] == "pcpart"
    )
    pcpart.update(
        state="aprobada_academico",
        approved_for_load=True,
        authorization=fuentes.PCPART_AUTHORIZATION,
        cita_informe=fuentes.PCPART_CITATION,
    )
    fuentes.write_fuentes_json(
        fuentes_path, payload["sources"], generated_at=payload["generated_at"]
    )
    monkeypatch.setattr(
        fuentes, "acquire_all", acquire_all_sin_red(fuentes.acquire_all)
    )
    antes = snapshot_files(tmp_path)

    assert fuentes.main(["--root", str(tmp_path)]) == 0

    payload = json.loads(fuentes_path.read_text(encoding="utf-8"))
    pcpart = next(
        record for record in payload["sources"] if record["id"] == "pcpart"
    )
    assert pcpart["state"] == "aprobada_academico"
    assert pcpart["approved_for_load"] is True
    assert pcpart["authorization"] == fuentes.PCPART_AUTHORIZATION
    assert pcpart["cita_informe"] == fuentes.PCPART_CITATION
    assert snapshot_files(tmp_path) == antes


def test_main_no_altera_fuentes_json_ni_copias_con_hash_discrepante(
    tmp_path: Path, monkeypatch
) -> None:
    preparar_todas_las_fuentes(tmp_path)
    alterado = (
        tmp_path
        / "congelado"
        / "perf-blender"
        / "benchmarks-query.json"
    )
    alterado.write_text('{"columns": [], "rows": [[9]]}', encoding="utf-8")
    monkeypatch.setattr(
        fuentes, "acquire_all", acquire_all_sin_red(fuentes.acquire_all)
    )
    antes = snapshot_files(tmp_path)

    assert fuentes.main(["--root", str(tmp_path)]) == 1

    assert snapshot_files(tmp_path) == antes


def test_actualizacion_fps_openml_guarda_carpeta_fechada(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-openml")
    base = openml_payloads()
    fetch, _ = fake_fetch_for(base)
    first = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)
    registrar([first], tmp_path)

    target = tmp_path / "congelado" / "fps-openml"
    anterior = target / "dataset_44992.pq"
    contenido_anterior = anterior.read_bytes()

    nuevos = dict(base)
    nuevos[source.source_url] = b"PAR1-nueva-version"
    fetch, _ = fake_fetch_for(nuevos)
    second = fuentes.acquire_source(
        source, tmp_path, fetch=fetch, now=now_fijo, update=True
    )

    fechada = target / "2026-12-06" / "dataset_44992.pq"
    assert fechada.is_file()
    assert anterior.read_bytes() == contenido_anterior
    assert second["path"] == "congelado/fps-openml/2026-12-06"
    assert second["hash"] == fuentes.sha256_file(fechada)
    assert second["hash"] != first["hash"]
    assert second["state"] == "congelada"


def test_descarga_distinta_conserva_hash_esperado_y_no_instala(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-openml")
    base = openml_payloads()
    fetch, _ = fake_fetch_for(base)
    first = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)
    registrar([first], tmp_path)
    fuentes.remove_tree(tmp_path / "congelado" / "fps-openml")

    nuevos = dict(base)
    nuevos[source.source_url] = b"PAR1-contenido-distinto"
    fetch, _ = fake_fetch_for(nuevos)
    segundo = fuentes.acquire_source(source, tmp_path, fetch=fetch, now=now_fijo)

    assert segundo["state"] == "error"
    assert segundo["hash"] == first["hash"]
    assert "no se instaló ni modificó ninguna copia" in segundo["reason"]
    assert second_survives(first, segundo)
    assert not (tmp_path / "congelado" / "fps-openml").exists()
    assert not list((tmp_path / "congelado").glob(".fps-openml-*"))


def test_fps_gpucheck_sin_licencia_observada_no_repite_la_red(
    tmp_path: Path,
) -> None:
    source = fuentes.get_source("fps-gpucheck")
    target = tmp_path / "congelado" / "fps-gpucheck"
    target.mkdir(parents=True)
    (target / "gpus.json").write_text('{"gpus": []}', encoding="utf-8")

    first = fuentes.acquire_source(
        source,
        tmp_path,
        license_reader=lambda url: "<html>sin metadatos de licencia</html>",
        now=now_fijo,
    )
    registrar([first], tmp_path)
    assert first["license_observed"] is None

    def reader_prohibido(url: str) -> str:
        raise AssertionError(f"No debía leer la página: {url}")

    segundo = fuentes.acquire_source(
        source, tmp_path, license_reader=reader_prohibido, now=now_fijo
    )

    assert segundo["state"] == "congelada"
    assert segundo["hash"] == first["hash"]
    assert segundo["license_observed"] is None


def test_regenerar_fuentes_conserva_registros_de_otros_specs() -> None:
    previous = {
        "pcpart": {"id": "pcpart", "state": "congelada"},
        "steam-req": {"id": "steam-req", "hash": "abc"},
    }
    records = [{"id": "pcpart", "state": "aprobada_academico"}]
    preserved = fuentes._preserve_external_records(previous, records)
    assert [record["id"] for record in preserved] == ["pcpart", "steam-req"]
    assert preserved[1]["hash"] == "abc"
