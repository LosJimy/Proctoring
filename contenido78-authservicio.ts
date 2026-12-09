import crypto from 'node:crypto';
import type { FastifyRequest, FastifyReply } from 'fastify';

declare module 'fastify' {
    interface FastifyRequest {
        moodleUserId?: number;
    }
}

/*
FASE 7: autenticacion servidor a servidor (PHP de Moodle -> backend).
- Rechaza cualquier peticion con Origin (un navegador nunca debe llegar).
- X-ICRF-Service-Key con timingSafeEqual.
- X-ICRF-Moodle-User-Id numerico obligatorio.
*/
export function authServicio() {
    return async function (req: FastifyRequest, reply: FastifyReply) {
        if (req.headers.origin) {
            return reply.status(401).send({
                error: 'SERVICIO_NO_AUTORIZADO',
                mensaje: 'Esta ruta solo acepta llamadas servidor a servidor.',
            });
        }

        const clave = req.headers['x-icrf-service-key'];
        const esperada = process.env.ICRF_SERVICE_KEY?.trim() || '';

        if (
            typeof clave !== 'string' ||
            !esperada ||
            clave.length !== esperada.length ||
            !crypto.timingSafeEqual(Buffer.from(clave), Buffer.from(esperada))
        ) {
            return reply.status(401).send({
                error: 'SERVICIO_NO_AUTORIZADO',
                mensaje: 'Clave de servicio invalida.',
            });
        }

        const moodleUserId = Number(req.headers['x-icrf-moodle-user-id']);
        if (!Number.isInteger(moodleUserId) || moodleUserId <= 0) {
            return reply.status(401).send({
                error: 'SERVICIO_NO_AUTORIZADO',
                mensaje: 'Falta X-ICRF-Moodle-User-Id valido.',
            });
        }

        req.moodleUserId = moodleUserId;
    };
}
