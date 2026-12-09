#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FASE 6: vigilante de estados (DEGRADADA / ABANDONADA).

Uso:
  python aplicar_fase6.py --check
  python aplicar_fase6.py
"""

import argparse
import shutil
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent

ARCHIVOS = {
    "apps/api/src/lib/vigilante.ts": "vigilante",
    "apps/api/src/index.ts": "index",
}

MARCADORES = {
    "vigilante": [],  # archivo nuevo
    "index": ["const jwtSecret", "await app.register(sesionesRoutes)"],
}

CONTENIDOS = {}

def cargar_contenidos():
    base = Path(__file__).resolve().parent
    for clave in ARCHIVOS.values():
        CONTENIDOS[clave] = (base / f"contenido6-{clave}.ts").read_text(encoding="utf-8")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    cargar_contenidos()

    errores = []
    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
        if clave == "vigilante":
            continue  # nuevo
        if not destino.exists():
            errores.append(f"FALTA: {ruta}")
            continue
        actual = destino.read_text(encoding="utf-8")
        for marcador in MARCADORES[clave]:
            if marcador not in actual:
                errores.append(f"MARCADOR NO ENCONTRADO en {ruta}: {marcador}")

    if errores:
        print("ERROR: no se puede aplicar el parche.")
        for e in errores:
            print(" -", e)
        sys.exit(1)

    if args.check:
        print("CHECK OK: marcadores presentes.")
        for ruta, clave in ARCHIVOS.items():
            print(f"  {ruta} -> contenido6-{clave}.ts")
        return

    respaldo = RAIZ / ".respaldo-fase6"
    respaldo.mkdir(exist_ok=True)

    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
        if destino.exists():
            copia = respaldo / Path(ruta).name
            if not copia.exists():
                shutil.copy2(destino, copia)
        destino.write_text(CONTENIDOS[clave], encoding="utf-8")
        print(f"ESCRITO: {ruta}")

    print("\nListo. Ahora ejecuta:")
    print("  pnpm --filter @proctoring/api typecheck")
    print("  pnpm --filter @proctoring/api build")

if __name__ == "__main__":
    main()
