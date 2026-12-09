import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authServicio } from "../lib/authServicio.js";
import { verificarPreflightServicio } from "../lib/preflight.js";
import { resumenSesion } from "../lib/puntaje.js";
import { cerrarSocketsSesion } from "./wsSesion.js";

export async function servicioRoutes(app: FastifyInstance) {
    /*
    FASE 7: POST /api/servicio/preflight-verificar
    Moodle pregunta si la sesion tiene consentimiento y preflight.
    */
    app.post('/api/servicio/preflight-verificar', { preHandler: authServicio() }, async (req, reply) => {
        const schema = z.object({
            moodleuserid: z.coerce.number().int().positive(),
            cmid: z.coerce.number().int().positive(),
            idsesion: z.coerce.number().int().positive(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'Datos invalidos.',
            });
        }

        const { moodleuserid, cmid, idsesion } = parsed.data;
        const resultado = await verificarPreflightServicio(moodleuserid, cmid, idsesion);

        if (!resultado.ok) {
            return reply.status(resultado.status).send({
                error: resultado.error,
                mensaje: resultado.detalle ?? 'La sesion no cumple los requisitos.',
            });
        }

        return { ok: true };
    });

    /*
    FASE 7: POST /api/servicio/intento-cerrar
    Moodle ordena el cierre real de la sesion enlazada al intento.
    Idempotente: si ya esta FINALIZADA, responde 200.
    */
    app.post('/api/servicio/intento-cerrar', { preHandler: authServicio() }, async (req, reply) => {
        const schema = z.object({
            moodleuserid: z.coerce.number().int().positive(),
            cmid: z.coerce.number().int().positive(),
            attempt: z.coerce.number().int().positive(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'Datos invalidos.',
            });
        }

        const { moodleuserid, cmid, attempt } = parsed.data;

        const sesion = await prisma.sesion_Examen.findFirst({
            where: {
                Moodle_User_Id: moodleuserid,
                Moodle_Cmid: cmid,
                Moodle_Attempt_Id: attempt,
            },
            orderBy: { ID_Sesion: 'desc' },
        });

        if (!sesion) {
            return reply.status(404).send({
                error: 'SESION_NO_ENCONTRADA',
                mensaje: 'No hay sesion enlazada a ese intento.',
            });
        }

        if (sesion.Estado === 'FINALIZADA') {
            return { ok: true, Estado: 'FINALIZADA' };
        }

        const horaFin = new Date();
        const duracionReal = sesion.Hora_Inicio
            ? Math.round((horaFin.getTime() - new Date(sesion.Hora_Inicio).getTime()) / 60000)
            : 0;

        const resumen = await resumenSesion(sesion.ID_Sesion, sesion.ID_Prueba);

        await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesion.ID_Sesion },
            data: {
                Estado: 'FINALIZADA',
                Hora_Fin: horaFin,
                Duracion_Real: duracionReal,
                Puntaje_Total: resumen.total,
                Nivel_Riesgo: resumen.nivel,
            },
        });

        cerrarSocketsSesion(sesion.ID_Sesion);

        return { ok: true, Estado: 'FINALIZADA' };
    });
}
