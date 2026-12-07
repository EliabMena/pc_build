"""Pruebas de la lista de juegos y los requisitos de Steam (spec 1.6)."""

from __future__ import annotations

import copy
import json
import urllib.error
from pathlib import Path
from typing import Any

import pytest

from pc_builder_data import juegos
from pc_builder_data.juegos import (
    ProposalError,
    ProposalNotApproved,
    _confirm_response,
    _requirements_from_response,
    build_proposal,
    download_requirements,
    fetch_with_retry,
    is_approved,
    load_proposal,
    normalize_name,
    authorized_games,
    source_snapshot,
    steam_search,
    validate_proposal,
)

ROOT = Path(__file__).resolve().parents[1]


def appdetails(
    app_id: int,
    *,
    name: str | None = None,
    app_type: str = "game",
    requirements: bool = True,
    success: bool = True,
) -> bytes:
    data: dict[str, Any] = {
        "name": name or f"Juego {app_id - 1000}",
        "type": app_type,
    }
    if requirements:
        data["pc_requirements"] = {
            "minimum": "<strong>Mínimo</strong>",
            "recommended": "<strong>Recomendado</strong>",
        }
    payload = {str(app_id): {"success": success, "data": data}}
    return json.dumps(payload).encode("utf-8")


def proposal(games: int = 30, *, approved: bool = False) -> dict[str, Any]:
    entries = [
        {
            "name": f"Juego {index}",
            "steam_name": f"Juego {index}",
            "steam_app_id": 1000 + index,
            "app_id_confirmed": True,
            "app_id_source": f"https://store.steampowered.com/app/{1000 + index}/",
            "benchmark_names": {"fps-openml": ["juego"]},
        }
        for index in range(games)
    ]
    return {
        "schema": "1.6",
        "status": "aprobada" if approved else "propuesta_pendiente_aprobacion",
        "approval": {
            "games_approved": approved,
            "approved_by": "usuario" if approved else None,
            "approved_at": "2026-12-07" if approved else None,
            "steam_terms_accepted": approved,
            "authorized_games": authorized_games(entries) if approved else [],
        },
        "games": entries,
    }


def write_proposal(root: Path, payload: dict[str, Any]) -> None:
    (root / "juegos.json").write_text(
        json.dumps(payload, ensure_ascii=False), encoding="utf-8"
    )


def write_fuentes(root: Path, sources: dict[str, dict[str, Any]]) -> None:
    (root / "fuentes.json").write_text(
        json.dumps(
            {
                "sources": [
                    {"id": source_id, **source}
                    for source_id, source in sources.items()
                ]
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def write_default_fuentes(root: Path) -> None:
    write_fuentes(
        root,
        {
            "fps-openml": {
                "license": "CC BY",
                "license_verification": "verified",
                "license_obligations": ["citar al autor"],
                "approved_for_load": True,
                "state": "congelada",
            },
            "fps-gpucheck": {
                "license": "CC0 (declarada en Kaggle); términos sin verificar",
                "license_verification": "unverified",
                "license_obligations": ["uso solo académico, no comercial"],
                "approved_for_load": True,
                "state": "aprobada_academico",
                "license_observed": "CC0: Public Domain",
            },
        },
    )


def test_normaliza_marcas_de_steam() -> None:
    assert normalize_name("Apex Legends™") == "apex legends"
    assert normalize_name("Far Cry® New Dawn") == "far cry new dawn"
    assert normalize_name("Tom Clancy's Rainbow Six Siege") == (
        "tom clancy s rainbow six siege"
    )


def test_busqueda_prefiere_el_juego_y_no_el_dlc() -> None:
    payload = {
        "items": [
            {"type": "app", "id": 99, "name": "Battlefield 1 ™ Shortcut Kit"},
            {"type": "app", "id": 123, "name": "Battlefield™ 1"},
        ]
    }

    def fetch(_url: str) -> bytes:
        return json.dumps(payload).encode("utf-8")

    match = steam_search("Battlefield 1", fetch=fetch)
    assert match is not None
    assert match["steam_app_id"] == 123
    assert match["app_id_confirmed"] is True


def test_busqueda_descarta_nombres_poco_confiables() -> None:
    payload = {"items": [{"type": "app", "id": 5, "name": "Otra cosa"}]}

    def fetch(_url: str) -> bytes:
        return json.dumps(payload).encode("utf-8")

    assert steam_search("Juego inexistente", fetch=fetch) is None


def test_lista_valida_exige_treinta_juegos_y_appid() -> None:
    points = {"fps-openml": {"juego": 10}, "fps-gpucheck": {}}
    validate_proposal(proposal(30), points)
    with pytest.raises(ProposalError, match="entre 30 y 60"):
        validate_proposal(proposal(29), points)
    with pytest.raises(ProposalError, match="entre 30 y 60"):
        validate_proposal(proposal(61), points)
    broken = proposal(30)
    broken["games"][0]["steam_app_id"] = broken["games"][1]["steam_app_id"]
    with pytest.raises(ProposalError, match="repetido"):
        validate_proposal(broken, points)


def test_sin_aprobacion_no_se_descarga_nada(tmp_path: Path, monkeypatch: Any) -> None:
    write_proposal(tmp_path, proposal(30))
    called: list[str] = []

    def fetch(url: str) -> bytes:
        called.append(url)
        return appdetails(1)

    with pytest.raises(ProposalNotApproved, match="no está aprobada"):
        download_requirements(tmp_path, fetch=fetch)
    assert called == []


def test_sin_aceptar_terminos_de_steam_no_se_descarga(
    tmp_path: Path, monkeypatch: Any
) -> None:
    payload = proposal(30, approved=True)
    payload["approval"]["steam_terms_accepted"] = False
    write_proposal(tmp_path, payload)
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 10}, "fps-gpucheck": {}},
    )
    with pytest.raises(ProposalNotApproved, match="términos de Steam"):
        download_requirements(tmp_path)


def test_descarga_congela_respuestas_y_registra_fuente(
    tmp_path: Path, monkeypatch: Any
) -> None:
    write_proposal(tmp_path, proposal(30, approved=True))
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 10}, "fps-gpucheck": {}},
    )
    calls: list[str] = []
    pauses: list[float] = []

    def fetch(url: str) -> bytes:
        calls.append(url)
        app_id = int(url.split("appids=")[1].split("&")[0])
        return appdetails(app_id)

    result = download_requirements(
        tmp_path, fetch=fetch, sleep=pauses.append, clock=lambda: 0.0
    )
    assert len(result["downloaded"]) == 30
    assert len(calls) == 30
    assert len(pauses) == 29
    assert all(pause == pytest.approx(2.0) for pause in pauses)

    directory = tmp_path / "congelado" / "steam-req"
    files = sorted(directory.glob("*.json"))
    assert len(files) == 30
    registered = json.loads((tmp_path / "fuentes.json").read_text(encoding="utf-8"))
    source = next(
        item for item in registered["sources"] if item["id"] == "steam-req"
    )
    assert source["approved_for_load"] is True
    assert source["hash_scope"] == "tree"
    assert len(source["hash"]) == 64

    calls.clear()
    pauses.clear()
    second = download_requirements(
        tmp_path, fetch=fetch, sleep=pauses.append, clock=lambda: 0.0
    )
    assert second["downloaded"] == []
    assert len(second["preserved"]) == 30
    assert calls == []
    assert pauses == []


def test_requisitos_se_extraen_sin_inventar() -> None:
    requirements = _requirements_from_response(123, appdetails(123))
    assert requirements["minimum"] == "<strong>Mínimo</strong>"
    assert requirements["recommended"] == "<strong>Recomendado</strong>"
    assert requirements["app_id"] == 123
    with pytest.raises(ProposalError, match="sin datos"):
        _requirements_from_response(9, json.dumps({"9": {"success": False}}).encode())


def test_429_pausa_y_reintenta() -> None:
    attempts: list[int] = []
    pauses: list[float] = []

    def fetch(url: str) -> bytes:
        attempts.append(1)
        if len(attempts) == 1:
            raise urllib.error.HTTPError(
                url, 429, "Too Many Requests", {"Retry-After": "7"}, None
            )
        return b"ok"

    body = fetch_with_retry(
        "https://example.test", fetch=fetch, sleep=pauses.append
    )
    assert body == b"ok"
    assert pauses == [7.0]
    assert len(attempts) == 2


def test_propuesta_recalcula_puntos_sin_red(tmp_path: Path, monkeypatch: Any) -> None:
    write_fuentes(
        tmp_path,
        {
            "fps-openml": {
                "license": "CC BY",
                "license_verification": "verified",
                "license_obligations": ["citar al autor"],
                "approved_for_load": True,
                "state": "congelada",
            },
            "fps-gpucheck": {
                "license": "Licencia declarada de prueba",
                "license_verification": "unverified",
                "license_obligations": ["uso solo académico, no comercial"],
                "approved_for_load": True,
                "state": "aprobada_academico",
                "license_observed": "CC0: Public Domain",
            },
        },
    )
    write_proposal(
        tmp_path,
        {
            "schema": "1.6",
            "status": "propuesta_pendiente_aprobacion",
            "games": [
                {
                    "name": "Juego A",
                    "steam_name": "Juego A",
                    "steam_app_id": 10,
                    "app_id_confirmed": True,
                    "app_id_source": "https://store.steampowered.com/app/10/",
                    "benchmark_names": {"fps-openml": ["juego"]},
                }
            ],
        },
    )
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 42}, "fps-gpucheck": {}},
    )
    payload = build_proposal(tmp_path, search=None, limit=45)
    assert payload["status"] == "propuesta_pendiente_aprobacion"
    assert payload["games"][0]["data_points"] == 42
    assert payload["approval"]["games_approved"] is False
    assert payload["sources"]["fps-gpucheck"] == {
        "license": "Licencia declarada de prueba",
        "license_verification": "unverified",
        "license_obligations": ["uso solo académico, no comercial"],
        "approved_for_load": True,
        "state": "aprobada_academico",
        "license_observed": "CC0: Public Domain",
        "license_observed_url": None,
        "authorization": None,
        "cita_informe": None,
    }
    assert "sin_verificar" not in json.dumps(payload["sources"], ensure_ascii=False)


def test_sources_de_juegos_copian_fuentes_json() -> None:
    proposal = load_proposal(ROOT)
    assert proposal["sources"] == source_snapshot(ROOT)
    assert is_approved(proposal) is True
    assert len(proposal["approval"]["authorized_games"]) == 43
    gpucheck = proposal["sources"]["fps-gpucheck"]
    assert gpucheck["approved_for_load"] is True
    assert gpucheck["state"] == "aprobada_academico"
    assert "CC0" in gpucheck["license"]
    assert gpucheck["license_verification"] == "unverified"
    assert "académico" in " ".join(gpucheck["license_obligations"])
    assert gpucheck["cita_informe"].startswith("Dataset de Kaggle")


def test_lista_identica_conserva_aprobacion(
    tmp_path: Path, monkeypatch: Any
) -> None:
    write_default_fuentes(tmp_path)
    write_proposal(tmp_path, proposal(30, approved=True))
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 10}, "fps-gpucheck": {}},
    )
    payload = build_proposal(tmp_path, search=None)
    assert payload["status"] == "aprobada"
    assert payload["approval"]["games_approved"] is True
    assert len(payload["approval"]["authorized_games"]) == 30


def test_agregar_juego_invalida_aprobacion(
    tmp_path: Path, monkeypatch: Any
) -> None:
    write_default_fuentes(tmp_path)
    write_proposal(tmp_path, proposal(30, approved=True))
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 10, "nuevo": 5}, "fps-gpucheck": {}},
    )

    def search(term: str) -> dict[str, Any] | None:
        if term != "nuevo":
            return None
        return {
            "steam_app_id": 9999,
            "steam_name": "Juego Nuevo",
            "app_id_confirmed": True,
            "app_id_score": 1.0,
            "app_id_source": "https://store.steampowered.com/app/9999/",
        }

    payload = build_proposal(tmp_path, search=search)
    assert payload["status"] == "propuesta_pendiente_aprobacion"
    assert payload["approval"]["games_approved"] is False
    assert 9999 in [game["steam_app_id"] for game in payload["games"]]


def test_sustituir_appid_invalida_aprobacion(
    tmp_path: Path, monkeypatch: Any
) -> None:
    write_default_fuentes(tmp_path)
    approved = proposal(1, approved=True)
    changed = copy.deepcopy(approved)
    changed["games"][0]["steam_app_id"] = 2000
    write_proposal(tmp_path, changed)
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 10}, "fps-gpucheck": {}},
    )
    payload = build_proposal(tmp_path, search=None)
    assert payload["status"] == "propuesta_pendiente_aprobacion"
    assert payload["approval"]["games_approved"] is False


def test_quitar_juego_conserva_aprobacion_y_estrecha_autorizacion(
    tmp_path: Path, monkeypatch: Any
) -> None:
    write_default_fuentes(tmp_path)
    full = proposal(30, approved=True)
    trimmed = copy.deepcopy(full)
    trimmed["games"] = trimmed["games"][:-1]
    write_proposal(tmp_path, trimmed)
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 10}, "fps-gpucheck": {}},
    )
    payload = build_proposal(tmp_path, search=None)
    assert payload["status"] == "aprobada"
    assert len(payload["games"]) == 29
    assert len(payload["approval"]["authorized_games"]) == 29


def test_lista_editada_no_se_descarga(tmp_path: Path) -> None:
    payload = proposal(30, approved=True)
    payload["games"].append(
        {
            "name": "Juego no autorizado",
            "steam_name": "Juego no autorizado",
            "steam_app_id": 9999,
            "app_id_confirmed": True,
            "app_id_source": "https://store.steampowered.com/app/9999/",
            "benchmark_names": {"fps-openml": ["juego"]},
        }
    )
    write_proposal(tmp_path, payload)
    assert is_approved(payload) is False
    called: list[str] = []

    def fetch(url: str) -> bytes:
        called.append(url)
        return b""

    with pytest.raises(ProposalNotApproved, match="no está aprobada"):
        download_requirements(tmp_path, fetch=fetch)
    assert called == []


def test_confirmacion_rechaza_dlc_nombre_incorrecto_y_sin_requisitos() -> None:
    entry = {"name": "Juego 0", "steam_name": "Juego 0"}
    with pytest.raises(ProposalError, match="no es un juego"):
        _confirm_response(1000, appdetails(1000, app_type="dlc"), entry)
    with pytest.raises(ProposalError, match="no coincide"):
        _confirm_response(1000, appdetails(1000, name="Otro"), entry)
    with pytest.raises(ProposalError, match="no publica requisitos"):
        _confirm_response(1000, appdetails(1000, requirements=False), entry)


def test_juego_que_falla_se_quita_de_la_lista(
    tmp_path: Path, monkeypatch: Any
) -> None:
    write_proposal(tmp_path, proposal(31, approved=True))
    monkeypatch.setattr(
        juegos,
        "game_points",
        lambda _root: {"fps-openml": {"juego": 10}, "fps-gpucheck": {}},
    )

    def fetch(url: str) -> bytes:
        app_id = int(url.split("appids=")[1].split("&")[0])
        return appdetails(app_id, success=app_id != 1001)

    result = download_requirements(
        tmp_path, fetch=fetch, sleep=lambda _s: None, clock=lambda: 0.0
    )
    assert [item["steam_app_id"] for item in result["removed"]] == [1001]
    assert len(result["downloaded"]) == 30
    payload = json.loads((tmp_path / "juegos.json").read_text(encoding="utf-8"))
    remaining = [game["steam_app_id"] for game in payload["games"]]
    assert 1001 not in remaining
    assert len(remaining) == 30
    assert len(payload["approval"]["authorized_games"]) == 30
