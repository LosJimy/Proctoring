import { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";

export async function panelSesionesRoutes(app: FastifyInstance) {
    /*
    GET /api/panel/pruebas/:idPrueba/sesiones
    Lista las Sesion_Examen de una Prueba.
    */
    app.get('/api/panel/pruebas/:idPrueba/sesiones', async (req, reply) => {
        try {
            await req.jwtVerify();
        } catch {
            return reply.status(401).send({ error: 'No auth' });
        }
        // TODO: restringir a rol ADMIN (pendiente)

        const { idPrueba } = req.params as { idPrueba: string };
        const idPruebaNum = parseInt(idPrueba, 10);
        if (isNaN(idPruebaNum)) {
            return reply.status(400).send({ error: 'ID de prueba invalido' });
        }

        try {
            const prueba = await prisma.prueba.findUnique({
                where: { ID_Prueba: idPruebaNum },
                select: { ID_Prueba: true, Nombre_Prueba: true },
            });
            if (!prueba) {
                return reply.status(404).send({ error: 'Prueba no encontrada' });
            }

            const sesiones = await prisma.sesion_Examen.findMany({
                where: { ID_Prueba: idPruebaNum },
                orderBy: { ID_Sesion: 'desc' },
                select: {
                    ID_Sesion: true,
                    ID_Estudiante: true,
                    Estado: true,
                    Hora_Inicio: true,
                    Hora_Fin: true,
                    Duracion_Real: true,
                    Puntaje_Total: true,
                    Nivel_Riesgo: true,
                    estudiante: { select: { Nombre: true } },
                    _count: {
                        select: { incidentes: true, grabaciones: true, latidos: true },
                    },
                },
            });

            return reply.send({ prueba, sesiones });
        } catch (err) {
            app.log.error(err);
            return reply.status(500).send({ error: 'Error interno al listar sesiones' });
        }
    });

    /*
    GET /api/panel/sesiones/:idSesion
    Detalle: Incidente y Grabacion de una Sesion_Examen.
    No expone Ruta_Video ni Hash_Sha256: el clip se pide por
    /api/evidencia/url/:idGrabacion (que registra AuditoriaAcceso).
    */
    app.get('/api/panel/sesiones/:idSesion', async (req, reply) => {
        try {
            await req.jwtVerify();
        } catch {
            return reply.status(401).send({ error: 'No auth' });
        }
        // TODO: restringir a rol ADMIN (pendiente)

        const { idSesion } = req.params as { idSesion: string };
        const idSesionNum = parseInt(idSesion, 10);
        if (isNaN(idSesionNum)) {
            return reply.status(400).send({ error: 'ID de sesion invalido' });
        }

        try {
            const sesion = await prisma.sesion_Examen.findUnique({
                where: { ID_Sesion: idSesionNum },
                select: {
                    ID_Sesion: true,
                    ID_Prueba: true,
                    ID_Estudiante: true,
                    Estado: true,
                    Hora_Inicio: true,
                    Hora_Fin: true,
                    Duracion_Real: true,
                    Puntaje_Total: true,
                    Nivel_Riesgo: true,
                    estudiante: { select: { Nombre: true } },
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

            if (!sesion) {
                return reply.status(404).send({ error: 'Sesion no encontrada' });
            }

            return reply.send(sesion);
        } catch (err) {
            app.log.error(err);
            return reply.status(500).send({ error: 'Error interno al obtener la sesion' });
        }
    });
}