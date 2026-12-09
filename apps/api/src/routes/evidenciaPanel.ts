import { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authPanel } from "../lib/authSesion.js";
import { presignedURL, objectExist } from "../lib/storage.js";

export async function evidenciaPanelRoutes(app: FastifyInstance) {
    app.get('/api/evidencia/url/:idGrabacion', { preHandler: authPanel('ADMIN', 'COORDINADOR') }, async (req, reply) => {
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

        const idGrabNum = parseInt(idGrabacion, 10);
        if (isNaN(idGrabNum)) {
            return reply.status(400).send({ error: 'ID de grabacion invalido' });
        }

        try {
            //2. buscar grabacion en db para obtener ruta (ruta_video)
            const grabacion = await prisma.grabacion.findUnique({
                where: { ID_Grabacion: idGrabNum },
            });

            if (!grabacion) {
                return reply.status(404).send({
                    error: 'Grabacion no encontrada'
                });
            }

            //3. verificar si el arch realmente existe en rust/minIO
            const existe = await objectExist(grabacion.Ruta_Video);
            if (!existe) {
                return reply.status(404).send({ error: 'El archivo no existe en el almacenamiento' });
            }

            //4. Generar la URL firmada (valida por 5 min = 300 seg)
            const urlFirmada = await presignedURL(grabacion.Ruta_Video, 300);

            //5. registrar la auditoria de acceso obligatoria 21.719
            const ipCliente = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
            const userAgent = req.headers['user-agent'] || null;

            await prisma.auditoriaAcceso.create({
                data: {
                    ID_Usuario: req.usuario!.ID_Usuario,
                    ID_Grabacion: idGrabNum,
                    Accion: accion,
                    IP: ipCliente,
                    User_Agent: userAgent,
                },
            });

            //6. Retornar la URL firmada al panel
            return reply.send({
                url: urlFirmada,
                expiraEnSegundos: 300,
            });
        } catch (err) {
            app.log.error(err);
            return reply.status(500).send({ error: 'Error interno al generar URL de evidencia' });
        }
    });
}