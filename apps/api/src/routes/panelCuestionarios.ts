import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authServicio } from "../lib/authServicio.js";
import { presignedURL, objectExist } from "../lib/storage.js";

export async function panelCuestionariosRoutes(app: FastifyInstance) {
    /*
    FASE 7: GET /api/panel/cuestionarios/:cmid/sesiones
    Lista las sesiones de la prueba vinculada al cmid.
    */
    app.get('/api/panel/cuestionarios/:cmid/sesiones', { preHandler: authServicio() }, async (req, reply) => {
        const { cmid } = req.params as { cmid: string };
        const cmidNum = parseInt(cmid, 10);
        if (isNaN(cmidNum)) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'cmid invalido.',
            });
        }

        const vinculo = await prisma.prueba_Cuestionario.findUnique({
            where: { Moodle_Cmid: cmidNum },
            include: { prueba: true },
        });

        if (!vinculo) {
            return reply.status(404).send({
                error: 'RECURSO_NO_ENCONTRADO',
                mensaje: 'No hay prueba vinculada a ese cmid.',
            });
        }

        const sesiones = await prisma.sesion_Examen.findMany({
            where: { ID_Prueba: vinculo.ID_Prueba },
            orderBy: { ID_Sesion: 'desc' },
            select: {
                ID_Sesion: true,
                ID_Estudiante: true,
                Moodle_User_Id: true,
                Estado: true,
                Hora_Inicio: true,
                Hora_Fin: true,
                Hora_Limite: true,
                Ultimo_Heartbeat: true,
                Duracion_Real: true,
                Puntaje_Total: true,
                Nivel_Riesgo: true,
                estudiante: { select: { Nombre: true, RUT: true } },
                _count: {
                    select: { incidentes: true, grabaciones: true, latidos: true },
                },
            },
        });

        return {
            cuestionario: {
                cmid: cmidNum,
                ID_Prueba: vinculo.ID_Prueba,
                Nombre_Prueba: vinculo.prueba.Nombre_Prueba,
            },
            sesiones,
        };
    });

    /*
    FASE 7: GET /api/panel/cuestionarios/:cmid/sesiones/:idSesion
    Detalle de una sesion que pertenezca al cmid.
    No expone Ruta_Video ni Hash_Sha256.
    */
    app.get('/api/panel/cuestionarios/:cmid/sesiones/:idSesion', { preHandler: authServicio() }, async (req, reply) => {
        const { cmid, idSesion } = req.params as { cmid: string; idSesion: string };
        const cmidNum = parseInt(cmid, 10);
        const idSesionNum = parseInt(idSesion, 10);

        if (isNaN(cmidNum) || isNaN(idSesionNum)) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'cmid o idSesion invalidos.',
            });
        }

        const sesion = await prisma.sesion_Examen.findUnique({
            where: { ID_Sesion: idSesionNum },
            select: {
                ID_Sesion: true,
                ID_Prueba: true,
                ID_Estudiante: true,
                Moodle_User_Id: true,
                Moodle_Cmid: true,
                Estado: true,
                Hora_Inicio: true,
                Hora_Fin: true,
                Duracion_Real: true,
                Puntaje_Total: true,
                Nivel_Riesgo: true,
                Hora_Limite: true,
                Ultimo_Heartbeat: true,
                Consentimiento_Fecha: true,
                Preflight_OK_En: true,
                Dispositivos: true,
                estudiante: { select: { Nombre: true, RUT: true } },
                incidentes: {
                    orderBy: { Tiempo: 'asc' },
                    select: {
                        ID_Incidente: true,
                        Descripcion: true,
                        Tiempo: true,
                        Duracion: true,
                        Puntaje_Incidente: true,
                        Probabilidad: true,
                        Recibido_En: true,
                        categoria: {
                            select: { ID_Categoria: true, Nombre_Categoria: true },
                        },
                    },
                },
                grabaciones: {
                    orderBy: [{ Tipo_Stream: 'asc' }, { Indice_Chunk: 'asc' }],
                    select: {
                        ID_Grabacion: true,
                        Tipo_Stream: true,
                        Indice_Chunk: true,
                        Timestamp: true,
                    },
                },
            },
        });

        if (!sesion || sesion.Moodle_Cmid !== cmidNum) {
            return reply.status(404).send({
                error: 'RECURSO_NO_ENCONTRADO',
                mensaje: 'La sesion no pertenece a ese cmid.',
            });
        }

        return {
            ...sesion,
            Dispositivos: sesion.Dispositivos ? JSON.parse(sesion.Dispositivos) : null,
        };
    });

    /*
    FASE 7: POST /api/panel/cuestionarios/:cmid/grabaciones/:idGrabacion/url
    URL firmada para visualizar/descargar. Registra auditoria.
    */
    app.post('/api/panel/cuestionarios/:cmid/grabaciones/:idGrabacion/url', { preHandler: authServicio() }, async (req, reply) => {
        const { cmid, idGrabacion } = req.params as { cmid: string; idGrabacion: string };
        const cmidNum = parseInt(cmid, 10);
        const idGrabNum = parseInt(idGrabacion, 10);

        if (isNaN(cmidNum) || isNaN(idGrabNum)) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'cmid o idGrabacion invalidos.',
            });
        }

        const accionParsed = z.enum(['visualizar', 'descargar']).default('visualizar')
            .safeParse((req.body as { accion?: unknown } | null)?.accion);
        if (!accionParsed.success) {
            return reply.status(400).send({
                error: 'ACCION_INVALIDA',
                mensaje: "La accion debe ser 'visualizar' o 'descargar'.",
            });
        }
        const accion = accionParsed.data;

        const grabacion = await prisma.grabacion.findUnique({
            where: { ID_Grabacion: idGrabNum },
            include: { sesion: true },
        });

        if (!grabacion || grabacion.sesion.Moodle_Cmid !== cmidNum) {
            return reply.status(404).send({
                error: 'RECURSO_NO_ENCONTRADO',
                mensaje: 'La grabacion no pertenece a ese cmid.',
            });
        }

        const existe = await objectExist(grabacion.Ruta_Video);
        if (!existe) {
            return reply.status(404).send({
                error: 'RECURSO_NO_ENCONTRADO',
                mensaje: 'El archivo no existe en el almacenamiento.',
            });
        }

        const urlFirmada = await presignedURL(grabacion.Ruta_Video, 300);

        await prisma.auditoriaAcceso.create({
            data: {
                ID_Usuario: null,
                Moodle_User_Id: req.moodleUserId ?? null,
                ID_Grabacion: idGrabNum,
                Accion: accion,
                IP: req.ip || 'unknown',
                User_Agent: req.headers['user-agent'] || null,
            },
        });

        return {
            url: urlFirmada,
            expiraEnSegundos: 300,
        };
    });
}
