#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Arreglo rapido de los 8 errores de TypeScript de la Fase 2+3."""

from pathlib import Path

RAIZ = Path(__file__).resolve().parent

def parche(ruta, busquedas):
    destino = RAIZ / ruta
    texto = destino.read_text(encoding="utf-8")
    for viejo, nuevo in busquedas:
        if viejo not in texto:
            print(f"AVISO: no encontre el fragmento en {ruta}")
            continue
        texto = texto.replace(viejo, nuevo, 1)
    destino.write_text(texto, encoding="utf-8")
    print(f"ARREGLADO: {ruta}")

# 1) proveedorToken.ts: validar partes del JWT y agregar Moodle_User_Id al select
parche("apps/api/src/lib/proveedorToken.ts", [
    (
        "const [headerB64, payloadB64, firmaB64] = partes;",
        "const [headerB64, payloadB64, firmaB64] = partes;\n        if (!headerB64 || !payloadB64 || !firmaB64) {\n            throw new Error('TOKEN_INVALIDO');\n        }"
    ),
    (
        "                    Consentimiento_Fecha: true,\n            },\n        });\n\n        if (!estudiante) {\n            throw new Error('ESTUDIANTE_NO_REGISTRADO');\n        }\n\n        return {\n            ID_Estudiante: estudiante.ID_Estudiante,\n            Nombre: estudiante.Nombre,\n            Token_Moodle: estudiante.Token_Moodle,\n            Consentimiento: estudiante.Consentimiento,\n            Consentimiento_Fecha: estudiante.Consentimiento_Fecha,\n            moodleUserId,",
        "                    Consentimiento_Fecha: true,\n                    Moodle_User_Id: true,\n            },\n        });\n\n        if (!estudiante) {\n            throw new Error('ESTUDIANTE_NO_REGISTRADO');\n        }\n\n        return {\n            ID_Estudiante: estudiante.ID_Estudiante,\n            Nombre: estudiante.Nombre,\n            Token_Moodle: estudiante.Token_Moodle,\n            Consentimiento: estudiante.Consentimiento,\n            Consentimiento_Fecha: estudiante.Consentimiento_Fecha,\n            moodleUserId: estudiante.Moodle_User_Id ?? moodleUserId,"
    ),
    (
        "                Consentimiento_Fecha: true,\n            },\n        });\n\n        if (!estudiante) {\n            throw new Error('TOKEN_INVALIDO');\n        }\n\n        return {\n            ID_Estudiante: estudiante.ID_Estudiante,\n            Nombre: estudiante.Nombre,\n            Token_Moodle: estudiante.Token_Moodle,\n            Consentimiento: estudiante.Consentimiento,\n            Consentimiento_Fecha: estudiante.Consentimiento_Fecha,\n            moodleUserId: estudiante.Moodle_User_Id,",
        "                Consentimiento_Fecha: true,\n                Moodle_User_Id: true,\n            },\n        });\n\n        if (!estudiante) {\n            throw new Error('TOKEN_INVALIDO');\n        }\n\n        return {\n            ID_Estudiante: estudiante.ID_Estudiante,\n            Nombre: estudiante.Nombre,\n            Token_Moodle: estudiante.Token_Moodle,\n            Consentimiento: estudiante.Consentimiento,\n            Consentimiento_Fecha: estudiante.Consentimiento_Fecha,\n            moodleUserId: estudiante.Moodle_User_Id,"
    ),
])

# 2) sesiones.ts: tipar maximos para evitar undefined
parche("apps/api/src/routes/sesiones.ts", [
    (
        "    const maximos: Record<string, number> = { CAMARA: -1, PANTALLA: -1 };",
        "    const maximos: Record<'CAMARA' | 'PANTALLA', number> = { CAMARA: -1, PANTALLA: -1 };"
    ),
    (
        "        if (g.Indice_Chunk > maximos[g.Tipo_Stream]) {\n            maximos[g.Tipo_Stream] = g.Indice_Chunk;\n        }",
        "        const clave = g.Tipo_Stream as 'CAMARA' | 'PANTALLA';\n        if (g.Indice_Chunk > maximos[clave]) {\n            maximos[clave] = g.Indice_Chunk;\n        }"
    ),
])

print("\nListo. Ahora corre:")
print("  pnpm --filter @proctoring/api typecheck")
print("  pnpm --filter @proctoring/api build")

