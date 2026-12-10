from pc_builder_data.compatibilidad_familias import proponer_sockets

import os
from pathlib import Path

import pytest


def test_solo_propone_valor_con_una_regla_y_dato_faltante() -> None:
    piezas = [
        {"id": 1, "name": "Familia A 100", "socket": None},
        {"id": 2, "name": "Familia A 200", "socket": "existente"},
        {"id": 3, "name": "Familia B 100", "socket": None},
    ]
    reglas = [{"id": "r1", "pattern": r"Familia A \d+", "socket": "prueba", "source": "fuente de prueba"}]
    assert proponer_sockets(piezas, reglas) == [
        {"component_id": 1, "socket": "prueba", "rule_id": "r1", "source": "fuente de prueba"}
    ]


def test_coincidencias_multiples_son_ambiguas() -> None:
    piezas = [{"id": 1, "name": "Familia A 100", "socket": None}]
    reglas = [
        {"id": "r1", "pattern": "Familia A 100", "socket": "uno", "source": "prueba"},
        {"id": "r2", "pattern": "Familia A .*", "socket": "dos", "source": "prueba"},
    ]
    assert proponer_sockets(piezas, reglas) == []


@pytest.fixture
def conexion_aislada():
    import psycopg

    url = os.environ.get("FAMILY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("sin FAMILY_TEST_DATABASE_URL")
    with psycopg.connect(url) as conn:
        with conn.cursor() as cur:
            cur.execute("CREATE TEMP TABLE cpu_specs (component_id BIGINT PRIMARY KEY, socket TEXT)")
            cur.execute("SET LOCAL search_path TO pg_temp")
            migration = Path(__file__).resolve().parents[2] / "api/migrations/0006_socket_enrichment.up.sql"
            cur.execute(migration.read_text(encoding="utf-8"))
            cur.execute("INSERT INTO cpu_specs VALUES (1, NULL), (2, 'original'), (3, NULL)")
        yield conn
        conn.rollback()


def test_aplicar_y_revertir_sin_sobrescribir_cambios(conexion_aislada):
    from pc_builder_data.compatibilidad_familias import aplicar_sockets, revertir_sockets

    conn = conexion_aislada
    propuestas = [
        {"component_id": 1, "socket": "s1", "rule_id": "r1", "source": "prueba"},
        {"component_id": 2, "socket": "s2", "rule_id": "r2", "source": "prueba"},
        {"component_id": 3, "socket": "s3", "rule_id": "r3", "source": "prueba"},
    ]
    assert aplicar_sockets(conn, propuestas) == 2
    assert aplicar_sockets(conn, propuestas) == 0
    with conn.cursor() as cur:
        cur.execute("SELECT component_id, rule_id, source FROM socket_enrichment ORDER BY component_id")
        assert cur.fetchall() == [(1, "r1", "prueba"), (3, "r3", "prueba")]
        cur.execute("UPDATE cpu_specs SET socket = 'manual' WHERE component_id = 3")
    assert revertir_sockets(conn) == 1
    with conn.cursor() as cur:
        cur.execute("SELECT component_id, socket FROM cpu_specs ORDER BY component_id")
        assert cur.fetchall() == [(1, None), (2, "original"), (3, "manual")]
        cur.execute("SELECT component_id FROM socket_enrichment")
        assert cur.fetchall() == [(3,)]


def test_error_en_un_lote_revierte_todos_los_cambios(conexion_aislada):
    from pc_builder_data.compatibilidad_familias import aplicar_sockets

    propuestas = [
        {"component_id": 1, "socket": "s1", "rule_id": "r1", "source": "prueba"},
        {"component_id": 3, "socket": "s3", "rule_id": "r3", "source": ""},
    ]
    with pytest.raises(Exception):
        aplicar_sockets(conexion_aislada, propuestas)
    with conexion_aislada.cursor() as cur:
        cur.execute("SELECT count(*) FROM cpu_specs WHERE socket IS NOT NULL AND component_id IN (1, 3)")
        assert cur.fetchone() == (0,)
        cur.execute("SELECT count(*) FROM socket_enrichment")
        assert cur.fetchone() == (0,)
