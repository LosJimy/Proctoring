#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FASE 7 + FASE 8 combinadas:
- Fase 7: authServicio, rutas de servicio y panel por cmid, retiro del legado detras de ICRF_PANEL_LEGACY.
- Fase 8: .env.example completo, README y script de integracion.

Uso:
  python aplicar_fase78.py --check
  python aplicar_fase78.py
"""

import argparse
import shutil
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent

ARCHIVOS = {
    "apps/api/src/lib/authServicio.ts": "authservicio",
    "apps/api/src/routes/servicio.ts": "servicio",
    "apps/api/src/routes/panelCuestionarios.ts": "panel",
    "apps/api/src/index.ts": "index",
    "apps/api/.env.example": "env",
    "README.md": "readme",
    "apps/api/scripts/integracion-fase8.mjs": "integracion",
}

MARCADORES = {
    "authservicio": [],
    "servicio": [],
    "panel": [],
    "index": ["const jwtSecret", "await app.register(sesionesRoutes)"],
    "env": [],
    "readme": [],
    "integracion": [],
}

CONTENIDOS = {}

def cargar_contenidos():
    base = Path(__file__).resolve().parent
    for clave in ARCHIVOS.values():
        CONTENIDOS[clave] = (base / f"contenido78-{clave}.ts").read_text(encoding="utf-8")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    cargar_contenidos()

    errores = []
    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
        if clave in ("authservicio", "servicio", "panel", "integracion"):
            continue  # nuevos
        if not destino.exists():
            if clave in ("readme", "integracion"):
                continue  # archivos nuevos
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
            print(f"  {ruta} -> contenido78-{clave}.ts")
        return

    respaldo = RAIZ / ".respaldo-fase78"
    respaldo.mkdir(exist_ok=True)

    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
        if destino.exists():
            copia = respaldo / Path(ruta).name
            if not copia.exists():
                shutil.copy2(destino, copia)
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(CONTENIDOS[clave], encoding="utf-8")
        print(f"ESCRITO: {ruta}")

    print("\nListo. Ahora ejecuta:")
    print("  pnpm --filter @proctoring/api typecheck")
    print("  pnpm --filter @proctoring/api build")

if __name__ == "__main__":
    main()
