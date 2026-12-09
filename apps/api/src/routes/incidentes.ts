import { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authSesion } from "../lib/authSesion.js";

export async function incidentesRoutes(app: FastifyInstance) {
    /**
     * POST /api/sesiones/incidente
     * Permite que e lplugin del moodle reporte una alerta o trampa detectada
     */
    app.post('/api/sesiones/incidente', { preHandler: authSesion }, async (req, reply) => {
        const schema = z.object({
            idCategoria: z.number().int().positive(),
            descripcion: z.string().optional(),
            duracion: z.number().optional().default(0),
            puntajeIncidente: z.number().optional().default(1),
            probabilidad: z.number().optional().default(1.0),
            idEventoCliente: z.string().optional(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({ error: 'Datos de incidente invalidos', detalles: parsed.error.format() });
        }

        const { idCategoria, descripcion, duracion, puntajeIncidente, probabilidad, idEventoCliente } = parsed.data;
        const sesion = req.sesion!; //obtenido por authSesion

        try {
            //generar clave unica si el cliente no manda
            const keyUnica = idEventoCliente || `inc_${sesion.ID_Sesion}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

            //Guardar incidente en DB
            const nuevoIncidente = await prisma.incidente.create({
                data: {
                    Clave_Cliente: keyUnica,
                    ID_Sesion: sesion.ID_Sesion,
                    ID_Categoria: idCategoria,
                    Descripcion: descripcion || 'Incidente detectado por navegador',
                    Duracion: duracion,
                    Puntaje_Incidente: puntajeIncidente,
                    Probabilidad: probabilidad,
                    Tiempo: new Date(),
                },
            });

            return reply.status(201).send({
                mensaje: 'Incidente registrado correctamente',
                idIncidente: nuevoIncidente.ID_Incidente,
            });
        } catch (err) {
            app.log.error(err);
            return reply.status(500).send({ error: 'Error al registrar el incidente' })
        }
    });

    /**
     * GET /api/sesiones/:idSesion/incidentes
     * para consultar todos los incidentes registrados de una sesion
     */
    app.get('/api/sesiones/:idSesion/incidentes', { preHandler: authSesion }, async (req, reply) => {
        const schema = z.object({
            idSesion: z.string().transform((val) => parseInt(val, 10)),
        });

        const parsed = schema.safeParse(req.params);
        if (!parsed.success) {
            return reply.status(400).send({ error: 'ID de sesion invalido' });
        }

        const { idSesion } = parsed.data;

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
            //buscar todos los insidentes
            const incidentes = await prisma.incidente.findMany({
                where: { ID_Sesion: idSesion },
                include: {
                    categoria: true, //para traer nombre_categoria
                },
                orderBy: {
                    Tiempo: 'asc', //ordenado del mas antiguo al mas reciente
                },
            });

            return reply.status(200).send(incidentes);
        } catch (err) {
            app.log.error(err);
            return reply.status(500).send({
                error: 'Error al obtener los incidentes de la sesion'
            });
        }
    });

    // FASE 0: GET /api/sesiones/resumen-incidentes retirada (el estudiante no ve consolidado).
}