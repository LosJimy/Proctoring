#!/usr/bin/env python3
"""Aplica los cambios de FASE 0 (NO VERIFICADO en ejecucion real).
Uso:  python3 aplicar_fase0.py <ruta a apps/api/src> [--check]
- Respeta CRLF/LF y la presencia o ausencia de salto de linea final de cada archivo.
- Atomico: si UN reemplazo no coincide exactamente una vez, no escribe NADA e informa cual falla.
- Si ya se aplico antes, los bloques no coinciden y aborta sin escribir (no duplica cambios).
"""
import sys, os
src = sys.argv[1]; check = '--check' in sys.argv

def leer(p):
    b = open(os.path.join(src, p), 'rb').read().decode('utf-8')
    return b.replace('\r\n', '\n'), ('\r\n' in b), b.endswith('\n')

def escribir(p, txt, crlf, eof_nl):
    t = txt.rstrip('\n') + ('\n' if eof_nl else '')
    if crlf: t = t.replace('\n', '\r\n')
    open(os.path.join(src, p), 'wb').write(t.encode('utf-8'))

errores = []
def sub(txt, f, old, new):
    if txt.count(old) != 1:
        errores.append(f"{f}: el bloque a reemplazar aparece {txt.count(old)} veces (esperado 1): {old.strip()[:70]!r}")
        return txt
    return txt.replace(old, new)

cambios = {}

# ---------- index.ts ----------
f = 'index.ts'; t, crlf, nl = leer(f)
t = sub(t, f, "const app = Fastify({ logger: true });\n",
"""// FASE 0: JWT_SECRET es obligatorio; sin valor por defecto.
const jwtSecret = process.env.JWT_SECRET?.trim();
if (!jwtSecret) {
    console.error('FATAL: falta la variable de entorno JWT_SECRET (genera una con: openssl rand -hex 32). Abortando.');
    process.exit(1);
}

const app = Fastify({ logger: true });
""")
t = sub(t, f, "    secret: process.env.JWT_SECRET || 'fallback-secret',", "    secret: jwtSecret,")
cambios[f] = (t, crlf, nl)

# ---------- lib/authSesion.ts ----------
f = 'lib/authSesion.ts'; t, crlf, nl = leer(f)
t = sub(t, f, "import type { Sesion_Examen, Usuario } from '@prisma/client';", "import type { Rol, Sesion_Examen, Usuario } from '@prisma/client';")
t = sub(t, f, "        return reply.status(401).send({ error: 'No autenticado' });",
              "        return reply.status(401).send({ error: 'NO_AUTENTICADO', mensaje: 'No autenticado.' });")
t = sub(t, f, "        return reply.status(401).send({ error: 'Usuario no valido' });\n    }\n\n    req.usuario = usuario;\n}",
"""        return reply.status(401).send({ error: 'USUARIO_INVALIDO', mensaje: 'Usuario no valido o inactivo.' });
    }

    req.usuario = usuario;
}

/*
* FASE 0: preHandler del panel legado. JWT valido + usuario activo + rol permitido.
* 401 sin token/usuario invalido, 403 con rol insuficiente.
*/
export function authPanel(...rolesPermitidos: Rol[]) {
    return async function (
        req: import('fastify').FastifyRequest,
        reply: import('fastify').FastifyReply
    ) {
        await authUsuario(req, reply);
        if (reply.sent) return reply;

        if (!req.usuario || !rolesPermitidos.includes(req.usuario.Rol)) {
            return reply.status(403).send({
                error: 'ROL_INSUFICIENTE',
                mensaje: 'No tienes permisos para acceder a este recurso.',
            });
        }
    };
}""")
cambios[f] = (t, crlf, nl)

# ---------- routes/panelSesiones.ts ----------
f = 'routes/panelSesiones.ts'; t, crlf, nl = leer(f)
t = sub(t, f, 'import { prisma } from "../lib/prisma.js";', 'import { prisma } from "../lib/prisma.js";\nimport { authPanel } from "../lib/authSesion.js";')
blk = """async (req, reply) => {
        try {
            await req.jwtVerify();
        } catch {
            return reply.status(401).send({ error: 'No auth' });
        }
        // TODO: restringir a rol ADMIN (pendiente)
"""
t = sub(t, f, "    app.get('/api/panel/pruebas/:idPrueba/sesiones', " + blk,
              "    app.get('/api/panel/pruebas/:idPrueba/sesiones', { preHandler: authPanel('ADMIN', 'COORDINADOR') }, async (req, reply) => {\n")
t = sub(t, f, "    app.get('/api/panel/sesiones/:idSesion', " + blk,
              "    app.get('/api/panel/sesiones/:idSesion', { preHandler: authPanel('ADMIN', 'COORDINADOR') }, async (req, reply) => {\n")
cambios[f] = (t, crlf, nl)

# ---------- routes/evidenciaPanel.ts ----------
f = 'routes/evidenciaPanel.ts'; t, crlf, nl = leer(f)
t = sub(t, f, 'import { prisma } from "../lib/prisma.js";', 'import { z } from "zod";\nimport { prisma } from "../lib/prisma.js";\nimport { authPanel } from "../lib/authSesion.js";')
t = sub(t, f, """    app.get('/api/evidencia/url/:idGrabacion', async (req, reply) => {
        //1. validar que el usuario este auth
        try {
            await req.jwtVerify();
        } catch {
            return reply.status(401).send({ error: 'No auth' });
        }

        const ususarioJWT = req.user as { sub: number };
        const { idGrabacion } = req.params as { idGrabacion: string };
        const { accion = 'visualizar' } = req.query as { accion?: string };
""", """    app.get('/api/evidencia/url/:idGrabacion', { preHandler: authPanel('ADMIN', 'COORDINADOR') }, async (req, reply) => {
        //1. auth + rol ya validados por authPanel
        const { idGrabacion } = req.params as { idGrabacion: string };

        //FASE 0: accion validada (visualizar | descargar)
        const accionParsed = z.enum(['visualizar', 'descargar']).default('visualizar')
            .safeParse((req.query as { accion?: unknown }).accion);
        if (!accionParsed.success) {
            return reply.status(400).send({
                error: 'ACCION_INVALIDA',
                mensaje: "La accion debe ser 'visualizar' o 'descargar'.",
            });
        }
        const accion = accionParsed.data;
""")
t = sub(t, f, "ID_Usuario: ususarioJWT.sub,", "ID_Usuario: req.usuario!.ID_Usuario,")
cambios[f] = (t, crlf, nl)

# ---------- routes/incidentes.ts ----------
f = 'routes/incidentes.ts'; t, crlf, nl = leer(f)
t = sub(t, f, "        const { idSesion } = parsed.data;\n\n        try {\n            //buscar todos",
"""        const { idSesion } = parsed.data;

        if (!Number.isInteger(idSesion)) {
            return reply.status(400).send({ error: 'DATOS_INVALIDOS', mensaje: 'ID de sesion invalido.' });
        }

        //FASE 0: el token solo da acceso a SU sesion (pasa a panel/servicio en Fase 7)
        if (idSesion !== req.sesion!.ID_Sesion) {
            return reply.status(403).send({
                error: 'ACCESO_DENEGADO',
                mensaje: 'No puedes consultar incidentes de otra sesion.',
            });
        }

        try {
            //buscar todos""")
marca = "    /**\n     * GET /api/sesiones/resumen-incidentes"
if t.count(marca) != 1:
    errores.append(f"{f}: no encuentro (o hay mas de una) la ruta resumen-incidentes")
else:
    t = t[:t.index(marca)].rstrip() + "\n\n    // FASE 0: GET /api/sesiones/resumen-incidentes retirada (el estudiante no ve consolidado).\n}\n"
cambios[f] = (t, crlf, nl)

# ---------- routes/sesiones.ts ----------
f = 'routes/sesiones.ts'; t, crlf, nl = leer(f)
t = sub(t, f, "            Duracion_Real: actualizada.Duracion_Real,\n            Nivel_Riesgo: actualizada.Nivel_Riesgo,\n            Puntaje_Total: actualizada.Puntaje_Total,\n        };",
              "            Duracion_Real: actualizada.Duracion_Real,\n        };")
cambios[f] = (t, crlf, nl)

# ---------- routes/wsSesion.ts ----------
f = 'routes/wsSesion.ts'; t, crlf, nl = leer(f)
t = sub(t, f, "                duplicado: resultado.duplicado,\n                puntaje: resultado.aporte,\n                puntajeTotal: resultado.puntajeTotal,\n                riesgo: resultado.nivel,\n            });",
              "                duplicado: resultado.duplicado,\n                // FASE 0: sin puntaje/total/riesgo hacia el estudiante\n            });")
cambios[f] = (t, crlf, nl)

if errores:
    print("NO SE ESCRIBIO NADA. Reemplazos que no coinciden:")
    for e in errores: print(" -", e)
    sys.exit(1)
for f, (t, crlf, nl) in cambios.items():
    print(('[check] ' if check else '[ok]    ') + f + ('  (CRLF)' if crlf else '  (LF)'))
    if not check: escribir(f, t, crlf, nl)
print("Listo." if not check else "Todos los reemplazos coinciden (sin escribir).")
