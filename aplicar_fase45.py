#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FASE 4 + FASE 5 combinadas:
- Fase 4: logica de preflight-verificar, chunk con consentimiento/preflight, DEGRADADA.
- Fase 5: incidente REST unico, transaccion serializable, sin puntaje del cliente.

Uso:
  python aplicar_fase45.py --check
  python aplicar_fase45.py
"""

import argparse
import shutil
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent

ARCHIVOS = {
    "apps/api/src/lib/puntaje.ts": "puntaje",
    "apps/api/src/lib/incidentes.ts": "incidentes",
    "apps/api/src/routes/incidentes.ts": "incidentes_route",
    "apps/api/src/routes/evidencia.ts": "evidencia",
    "apps/api/src/lib/preflight.ts": "preflight",
}

MARCADORES = {
    "puntaje": ["export function calcularNivel", "export async function resumenSesion"],
    "incidentes": ["export async function registrarIncidente"],
    "incidentes_route": ["app.post('/api/sesiones/incidente'"],
    "evidencia": ["app.post('/api/evidencia/chunk'"],
    "preflight": ["export async function verificarPreflightServicio"],
}

CONTENIDOS = {}

def cargar_contenidos():
    base = Path(__file__).resolve().parent
    for clave in ARCHIVOS.values():
        CONTENIDOS[clave] = (base / f"contenido45-{clave}.ts").read_text(encoding="utf-8")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    cargar_contenidos()

    errores = []
    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
        if not destino.exists():
            # preflight.ts es nuevo, no necesita existir antes.
            if clave == "preflight":
                continue
            errores.append(f"FALTA: {ruta}")
            continue
        actual = destino.read_text(encoding="utf-8")
        for marcador in MARCADORES[clave]:
            if marcador not in actual:
                errores.append(f"MARCADOR NO ENCONTRADO en {ruta}: {marcador}")

    # wsSesion.ts: verificar que el fragmento a parchear exista.
    ws = RAIZ / "apps/api/src/routes/wsSesion.ts"
    if ws.exists():
        actual = ws.read_text(encoding="utf-8")
        if "sesion.Estado !== 'INICIADA'" not in actual:
            errores.append("MARCADOR NO ENCONTRADO en wsSesion.ts")

    if errores:
        print("ERROR: no se puede aplicar el parche.")
        for e in errores:
            print(" -", e)
        sys.exit(1)

    if args.check:
        print("CHECK OK: todos los marcadores estan presentes.")
        for ruta, clave in ARCHIVOS.items():
            print(f"  {ruta} -> contenido45-{clave}.ts")
        return

    respaldo = RAIZ / ".respaldo-fase45"
    respaldo.mkdir(exist_ok=True)

    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
        if destino.exists():
            copia = respaldo / Path(ruta).name
            if not copia.exists():
                shutil.copy2(destino, copia)
        destino.write_text(CONTENIDOS[clave], encoding="utf-8")
        print(f"ESCRITO: {ruta}")

    # Parche minimo en wsSesion.ts: aceptar DEGRADADA.
    ws = RAIZ / "apps/api/src/routes/wsSesion.ts"
    texto = ws.read_text(encoding="utf-8")
    texto = texto.replace(
        "if (sesion.Estado !== 'INICIADA') {",
        "if (sesion.Estado !== 'INICIADA' && sesion.Estado !== 'DEGRADADA') {",
        1,
    )
    ws.write_text(texto, encoding="utf-8")
    print("ESCRITO: apps/api/src/routes/wsSesion.ts (parche DEGRADADA)")

    print("\nListo. Ahora ejecuta:")
    print("  pnpm --filter @proctoring/api typecheck")
    print("  pnpm --filter @proctoring/api build")

if __name__ == "__main__":
    main()
