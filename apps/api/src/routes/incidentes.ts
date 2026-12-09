import { FastifyInstance } from "fastify";
import { z } from "zod";
import { authSesion } from "../lib/authSesion.js";
import { registrarIncidente } from "../lib/incidentes.js";
import { prisma } from "../lib/prisma.js";

export async function incidentesRoutes(app: FastifyInstance) {
    /*
    FASE 5: POST /api/sesiones/incidente
    Unica ruta REST de incidentes. Usa registrarIncidente,
    la misma funcion del WebSocket. El puntaje del cliente se ignora.
    */
    app.post('/api/sesiones/incidente', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        const schema = z.object({
            idCategoria: z.coerce.number().int().positive(),
            idEventoCliente: z.string().uuid(),
            inicio: z.coerce.number().int().positive(),
            duracion: z.coerce.number().min(0).default(0),
            probabilidad: z.coerce.number().min(0).max(1).default(1),
            descripcion: z.string().optional(),
            metadata: z.record(z.unknown()).optional(),
            // puntajeIncidente se acepta pero se ignora (compatibilidad).
            puntajeIncidente: z.unknown().optional(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'Datos de incidente invalidos.',
            });
        }

        if (sesion.Estado !== 'INICIADA' && sesion.Estado !== 'DEGRADADA') {
            return reply.status(409).send({
                error: 'SESION_NO_INICIADA',
                mensaje: 'La sesion no esta iniciada.',
            });
        }

        try {
            const resultado = await registrarIncidente(
                { ID_Sesion: sesion.ID_Sesion, ID_Prueba: sesion.ID_Prueba },
                {
                    clave: parsed.data.idEventoCliente,
                    categoria: parsed.data.idCategoria,
                    inicio: parsed.data.inicio,
                    duracion: parsed.data.duracion,
                    probabilidad: parsed.data.probabilidad,
                    metadata: {
                        ...(parsed.data.metadata ?? {}),
                        descripcion: parsed.data.descripcion,
                    },
                }
            );

            if (!resultado.ok) {
                const status = resultado.codigo === 'CATEGORIA_NO_ACTIVA' ? 422 : 400;
                return reply.status(status).send({
                    error: resultado.codigo ?? 'ERROR_INTERNO',
                    mensaje: 'No se pudo registrar el incidente.',
                });
            }

            return reply.status(resultado.duplicado ? 200 : 201).send({
                ok: true,
                duplicado: resultado.duplicado,
                ID_Incidente: resultado.ID_Incidente,
            });
        } catch (err) {
            app.log.error(err);
            return reply.status(500).send({
                error: 'ERROR_INTERNO',
                mensaje: 'Error al registrar el incidente.',
            });
        }
    });

    /*
    GET /api/sesiones/:idSesion/incidentes
    Fase 0: el token solo da acceso a SU sesion.
    En Fase 7 pasa a panel/servicio.
    */
    app.get('/api/sesiones/:idSesion/incidentes', { preHandler: authSesion }, async (req, reply) => {
        const schema = z.object({
            idSesion: z.string().transform((val) => parseInt(val, 10)),
        });

        const parsed = schema.safeParse(req.params);
        if (!parsed.success || !Number.isInteger(parsed.data.idSesion)) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'ID de sesion invalido.',
            });
        }

        const idSesion = parsed.data.idSesion;

        if (idSesion !== req.sesion!.ID_Sesion) {
            return reply.status(403).send({
                error: 'ACCESO_DENEGADO',
                mensaje: 'No puedes consultar incidentes de otra sesion.',
            });
        }

        const incidentes = await prisma.incidente.findMany({
            where: { ID_Sesion: idSesion },
            include: { categoria: true },
            orderBy: { Tiempo: 'asc' },
        });

        return reply.status(200).send(incidentes);
    });
}
