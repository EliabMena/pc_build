"""Propuestas de socket por familia, sin modificar datos originales."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from typing import Any


def proponer_sockets(
    piezas: Sequence[Mapping[str, Any]], reglas: Sequence[Mapping[str, str]]
) -> list[dict[str, Any]]:
    """Devuelve propuestas trazables solo para coincidencias inequívocas."""
    compiladas = []
    ids: set[str] = set()
    for regla in reglas:
        if any(not regla.get(campo, "").strip() for campo in ("id", "pattern", "socket", "source")):
            raise ValueError("La regla requiere id, patrón, socket y fuente")
        if regla["id"] in ids:
            raise ValueError("Identificador de regla duplicado")
        ids.add(regla["id"])
        compiladas.append((re.compile(regla["pattern"], re.IGNORECASE), regla))

    propuestas = []
    for pieza in piezas:
        if pieza.get("socket") is not None:
            continue
        coincidencias = [regla for patron, regla in compiladas if patron.fullmatch(pieza["name"])]
        if len(coincidencias) == 1:
            regla = coincidencias[0]
            propuestas.append({"component_id": pieza["id"], "socket": regla["socket"],
                               "rule_id": regla["id"], "source": regla["source"]})
    return propuestas


def aplicar_sockets(conn: Any, propuestas: Sequence[Mapping[str, Any]]) -> int:
    """Aplica propuestas atómicamente, solo donde no existe un socket."""
    aplicadas = 0
    with conn.transaction():
        with conn.cursor() as cur:
            for propuesta in propuestas:
                cur.execute(
                    """UPDATE cpu_specs SET socket = %s
                       WHERE component_id = %s AND socket IS NULL
                       AND NOT EXISTS (SELECT 1 FROM socket_enrichment WHERE component_id = %s)
                       RETURNING component_id""",
                    (propuesta["socket"], propuesta["component_id"], propuesta["component_id"]),
                )
                if cur.fetchone() is None:
                    continue
                cur.execute(
                    """INSERT INTO socket_enrichment (component_id, socket, rule_id, source)
                       VALUES (%s, %s, %s, %s)""",
                    (propuesta["component_id"], propuesta["socket"],
                     propuesta["rule_id"], propuesta["source"]),
                )
                aplicadas += 1
    return aplicadas


def revertir_sockets(conn: Any) -> int:
    """Revierte solo sockets que siguen iguales al valor enriquecido."""
    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute(
                """WITH reverted AS (
                    UPDATE cpu_specs AS cpu SET socket = NULL
                    FROM socket_enrichment AS enrichment
                    WHERE cpu.component_id = enrichment.component_id
                      AND cpu.socket = enrichment.socket
                    RETURNING cpu.component_id
                )
                DELETE FROM socket_enrichment AS enrichment
                USING reverted WHERE enrichment.component_id = reverted.component_id"""
            )
            return cur.rowcount
