#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FASE 2 + FASE 3 combinadas: token firmado por Moodle y reescritura de acceso.

Uso:
  python aplicar_fase23.py --check
  python aplicar_fase23.py

Modo --check: verifica marcadores y no escribe nada.
Modo normal: respalda los archivos originales en .respaldo-fase23/ y escribe.
"""

import argparse
import hashlib
import shutil
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent

ARCHIVOS = {
    "apps/api/src/lib/proveedorToken.ts": "proveedor",
    "apps/api/src/lib/authSesion.ts": "auth",
    "apps/api/src/index.ts": "index",
    "apps/api/src/routes/sesiones.ts": "sesiones",
}

MARCADORES = {
    "proveedor": ["export class ProveedorLocal", "export function obtenerProveedor"],
    "auth": ["export async function authSesion", "export function authPanel"],
    "index": ["const jwtSecret", "await app.register(sesionesRoutes)"],
    "sesiones": ["app.post('/api/sesiones/acceso'", "app.post('/api/sesiones/finalizar'"],
}

CONTENIDOS = {}

def cargar_contenidos():
    base = Path(__file__).resolve().parent
    for clave in ARCHIVOS.values():
        CONTENIDOS[clave] = (base / f"contenido-{clave}.ts").read_text(encoding="utf-8")

def sha256(texto: str) -> str:
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    cargar_contenidos()

    errores = []
    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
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
        print("CHECK OK: todos los marcadores estan presentes.")
        for ruta, clave in ARCHIVOS.items():
            print(f"  {ruta} -> contenido-{clave}.ts ({sha256(CONTENIDOS[clave])[:12]})")
        return

    respaldo = RAIZ / ".respaldo-fase23"
    respaldo.mkdir(exist_ok=True)

    for ruta, clave in ARCHIVOS.items():
        destino = RAIZ / ruta
        copia = respaldo / Path(ruta).name
        if not copia.exists():
            shutil.copy2(destino, copia)
        destino.write_text(CONTENIDOS[clave], encoding="utf-8")
        print(f"ESCRITO: {ruta}")

    env_ejemplo = RAIZ / "apps/api/.env.example"
    if not env_ejemplo.exists():
        env_ejemplo.write_text(
            (Path(__file__).resolve().parent / "contenido-env.example").read_text(encoding="utf-8"),
            encoding="utf-8",
        )
        print("ESCRITO: apps/api/.env.example")

    print("\nListo. Ahora ejecuta:")
    print("  pnpm --filter @proctoring/api db:generate")
    print("  pnpm --filter @proctoring/api typecheck")
    print("  pnpm --filter @proctoring/api build")

if __name__ == "__main__":
    main()
