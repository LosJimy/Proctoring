import type { FastifyInstance } from "fastify";
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from "../lib/prisma.js";
import { EstudianteIdentificado, obtenerProveedor } from "../lib/proveedorToken.js";
import { authSesion } from "../lib/authSesion.js";
import { cerrarSocketsSesion } from "./wsSesion.js";
import { resumenSesion } from "../lib/puntaje.js";
import { obtenerOCrearPruebaCmid } from "../lib/cmid.js";
import { esRutValido, formatearRut } from "../lib/rut.js";

export async function sesionesRoutes(app: FastifyInstance) {
    /*
    ==============================
    POST /api/sesiones/acceso
    estudiante entra con token moodle
    ==============================
    */
    app.post('/api/sesiones/acceso', async (req, reply) => {
        const schema = z.object({
            nombre: z.string().trim().min(2).max(120).optional(),
            rut: z.string().trim().min(7).max(15).optional(),
            token: z.string().min(1),
            ID_Prueba: z.number().int().positive().optional(),
            cmid: z.union([z.string().min(1), z.number().int().positive()]).optional(),
            ID_Asignatura: z.number().int().positive().optional(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success || (!parsed.data.cmid && !parsed.data.ID_Prueba)) {
            return reply.status(400).send({ error: 'Datos invalidos' });
        }

        const { token, ID_Prueba, cmid, ID_Asignatura, nombre, rut } = parsed.data;

        //1. Verificar identeidad del estudiante;
        let estudiante: EstudianteIdentificado;
        try {
            estudiante = await obtenerProveedor().verificar(token);
        } catch (err) {
            const mensaje = err instanceof Error ? err.message : 'ERROR_DESCONOCIDO';
            if (mensaje === 'TOKEN_INVALIDO') {
                return reply.status(401).send({ error: 'TOKEN_INVALIDO' });
            }
            return reply.status(500).send({ error: 'ERRor verificando token' });
        }
        
        const nombreCandidato = (nombre ?? estudiante.Nombre ?? '').trim().replace(/\s+/g, '');
        if(nombreCandidato.length < 2){
            return reply.status(400).send({ error: 'Nombre invalido'});
        }

        const datosEstudiante = estudiante as { RUT?: string | null; rut?: string | null};
        const rutEntrada = rut ?? datosEstudiante.RUT ?? datosEstudiante.rut ?? null;
        let rutFormateado: string | null = null;

        if (rutEntrada !== null && rutEntrada.trim() !== ''){
            if(!esRutValido(rutEntrada)){
                return reply.status(400).send({error: 'RUT invalido'});
            }
            rutFormateado = formatearRut(rutEntrada);
        }


        const estudianteActualizado = await prisma.estudiante.update({
            where: {ID_Estudiante: estudiante.ID_Estudiante},
            data: {
                Nombre: nombreCandidato,
                RUT: rutFormateado,
            },
        });

        // 2. Resolver prueba por cmid o ID_Prueba de respaldo
        const pruebaBase = cmid !== undefined
            ? await obtenerOCrearPruebaCmid({
                cmid: String(cmid).trim(),
                idAsignatura: ID_Asignatura,
            })
            : await prisma.prueba.findUnique({
                where: { ID_Prueba: ID_Prueba!},
                include: {asignatura: true},
            });

        if (!pruebaBase || !pruebaBase.Activa) {
            return reply.status(404).send({ error: 'Prueba no encontrada'});
        }

        //2. Verificar que la prueba existe y est[a activa]
        const prueba = await prisma.prueba.findUnique({
            where: { ID_Prueba: pruebaBase.ID_Prueba },
            include: { asignatura: true },
        });
        if (!prueba || !prueba.Activa) {
            return reply.status(404).send({ error: 'Prueba no encontrada' });
        }

        //3. Revisar que el alumno est[a en la asignatura]
        const inscripcion = await prisma.estudiante_Asignatura.findUnique({
            where: {
                ID_Estudiante_ID_Asignatura: {
                    ID_Estudiante: estudiante.ID_Estudiante,
                    ID_Asignatura: prueba.ID_Asignatura,
                },
            },
        });

        if (!inscripcion) {
            return reply.status(403).send({ error: 'No esta inscrito en la asignatura' });
        }

        //4. verificar que no haya sesi[on activa]
        const sesionActiva = await prisma.sesion_Examen.findFirst({
            where: {
                ID_Estudiante: estudiante.ID_Estudiante,
                ID_Prueba: prueba.ID_Prueba,
                Estado: { in: ['PENDING', 'INICIADA'] },
            },
        });
        if (sesionActiva) {
            return reply.status(409).send({
                error: 'Ya hay una sesion activa para esta prueba',
                ID_Sesion: sesionActiva.ID_Sesion,
            });
        }

        //5. Crear la sesi[on]
        const ahora = new Date();
        const inicioPermitido = new Date(prueba.Fecha);
        inicioPermitido.setMinutes(inicioPermitido.getMinutes() - 30);

        const finPermitido = new Date(prueba.Fecha);
        finPermitido.setMinutes(finPermitido.getMinutes() + prueba.Duracion_Min + 10);

        if (ahora < inicioPermitido) {
            return reply.status(403).send({
                error: 'El examen aun no comienza',
                abre: inicioPermitido.toISOString(),
            });
        }

        if (ahora > finPermitido) {
            return reply.status(403).send({ error: "El examen ya termino" });
        }

        const tokenAcceso = crypto.randomBytes(32).toString('hex');

        const sesion = await prisma.sesion_Examen.create({
            data: {
                Token_Acceso: tokenAcceso,
                Token_Expira: new Date(Date.now() + 1000 * 86400),
                Estado: 'PENDING',
                IP: req.ip,
                User_Agent: req.headers['user-agent'] || null,
                ID_Prueba: prueba.ID_Prueba,
                ID_Estudiante: estudiante.ID_Estudiante,
            },
        });

        //6. Marcar el consentimiento si ya lo hab[ia aceptado antes]
        const consentimientoPrevio = estudiante.Consentimiento ? { aceptado: true, fecha: estudiante.Consentimiento_Fecha } : null;
        const categorias = await prisma.categoria_Incidente.findMany({
            where: { Nombre_Categoria: { in: JSON.parse(prueba.Categorias_Activas) } },
            select: { ID_Categoria: true, Nombre_Categoria: true },
        });
        return reply.status(201).send({
            ID_Sesion: sesion.ID_Sesion,
            Token_Acceso: sesion.Token_Acceso,
            estudiante: {
                nombre: estudianteActualizado.Nombre,
                id: estudianteActualizado.ID_Estudiante,
                rut: estudianteActualizado.RUT,
            },
            prueba: {
                nombre: prueba.Nombre_Prueba,
                duracion_min: prueba.Duracion_Min,
                asignatura: prueba.asignatura.Nombre_Asignatura,
                streams: JSON.parse(prueba.Streams_Para_Grabar),
                categorias: categorias.map((c) => ({
                    id: c.ID_Categoria,
                    nombre: c.Nombre_Categoria,
                })),
            },
            consentimiento_previo: consentimientoPrevio,
        });
    });

    /*
     * POST /api/sesiones/iniciar
     * Pending => preflight => Iniciada
     */
    app.post('/api/sesiones/iniciar', { preHandler: authSesion }, async (req, reply) => {
        const sesionAuth = req.sesion!;

        if (sesionAuth.Estado === 'INICIADA') {
            return reply.status(409).send({ error: 'La sesion ya fue iniciada' });
        }

        if (sesionAuth.Estado === 'FINALIZADA') {
            return reply.status(409).send({ error: 'La sesion ya fue finalizada' });
        }

        const sesionActual = await prisma.sesion_Examen.findUnique({
            where: { ID_Sesion: sesionAuth.ID_Sesion },
            select: {
                ID_Sesion: true,
                Estado: true,
                Preflight_Ok: true,
                Preflight_En: true,
                Preflight_Detalle: true,
                ID_Prueba: true,
            },
        });

        if (!sesionActual) {
            return reply.status(404).send({ error: 'Sesion no encontrada' });
        }

        if (sesionActual.Estado === 'INICIADA') {
            return reply.status(409).send({ error: 'La sesion ya fue iniciada' });
        }

        if (sesionActual.Estado === 'FINALIZADA') {
            return reply.status(409).send({ error: 'La sesion ya fue finalizada' });
        }

        const requirePreflight = process.env.REQUIRE_PREFLIGHT !== 'false';
        if (requirePreflight) {
            if (!sesionActual.Preflight_Ok || !sesionActual.Preflight_En) {
                return reply.status(428).send({
                    error: 'PREFLIGHT_REQUERIDO',
                    message: 'Debes completar y aprobar el preflight antes de iniciar la sesion',
                });
            }

            const maxEdadMs = 30 * 60 * 1000;
            if (Date.now() - sesionActual.Preflight_En.getTime() > maxEdadMs) {
                return reply.status(428).send({
                    error: 'PREFLIGHT_EXPIRADO',
                    message: 'El chequeo previo caduco; repite el preflight',
                });
            }
        }

        const prueba = await prisma.prueba.findUnique({
            where: { ID_Prueba: sesionActual.ID_Prueba },
        });

        if (requirePreflight && prueba?.Requiere_Proctoring !== false) {
            let detalle: { camaraOk?: boolean; pantallaOk?: boolean; audioOk?: boolean } = {};
            if (sesionActual.Preflight_Detalle) {
                try {
                    detalle = JSON.parse(sesionActual.Preflight_Detalle);
                } catch {
                    return reply.status(428).send({
                        error: 'PREFLIGHT_INVALIDO',
                        message: 'El detalle del preflight no es valido',
                    });
                }
            }

            let streamsRequeridos: string[] = ['CAMARA', 'PANTALLA'];
            try {
                const parsedStreams = JSON.parse(prueba?.Streams_Para_Grabar ?? '["CAMARA","PANTALLA"]');
                if (Array.isArray(parsedStreams)) {
                    streamsRequeridos = parsedStreams;
                }
            } catch {
                // Mantiene fallback seguro si el JSON en DB viene malformado
            }

            if (streamsRequeridos.includes('CAMARA') && detalle.camaraOk !== true) {
                return reply.status(428).send({ error: 'CAMARA_NO_VERIFICADA' });
            }
            if (streamsRequeridos.includes('PANTALLA') && detalle.pantallaOk !== true) {
                return reply.status(428).send({ error: 'PANTALLA_NO_VERIFICADA' });
            }
        }

        const actualizada = await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesionActual.ID_Sesion },
            data: {
                Estado: 'INICIADA',
                Hora_Inicio: new Date(),
            },
        });

        return {
            ID_Sesion: actualizada.ID_Sesion,
            Estado: actualizada.Estado,
            duracion_min: prueba?.Duracion_Min ?? 0,
            inicio: actualizada.Hora_Inicio,
        };
    });


    /*
    * POST /api/sesiones/consentimiento
    */
    app.post('/api/sesiones/consentimiento', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        const schema = z.object({
            aceptado: z.boolean(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({ error: 'Datos invalidos' });
        }

        const { aceptado } = parsed.data;

        await prisma.estudiante.update({
            where: { ID_Estudiante: sesion.ID_Estudiante },
            data: {
                Consentimiento: aceptado,
                Consentimiento_Fecha: new Date(),
            },
        });

        if (!aceptado) {
            return reply.status(403).send({
                error: 'No puedes iniciar el examen sin consentir',
            });
        }

        return { Consentimiento: aceptado };
    });

    /*
    * Post /api/sesiones/heartbeat
    */
    app.post('/api/sesiones/heartbeat', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        if (sesion.Estado === 'FINALIZADA') {
            return reply.status(409).send({ error: "La sesion ya fue finalizada" });
        }

        await prisma.heartbeat.create({
            data: {
                ID_Sesion: sesion.ID_Sesion,
                IP: req.ip,
            },
        });

        return {
            ID_Sesion: sesion.ID_Sesion,
            Estado: sesion.Estado,
            ok: true,
        };
    });

    /*
    * POST /api/sesiones/finalizar
    */
    app.post('/api/sesiones/finalizar', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        if (sesion.Estado === 'FINALIZADA') {
            return reply.status(409).send({ error: 'La sesion ya fue finalizada' });
        }

        const horaFin = new Date();
        const duracionReal = sesion.Hora_Inicio
            ? Math.round((horaFin.getTime() - new Date(sesion.Hora_Inicio).getTime()) / 60000)
            : 0;

        const resumen = await resumenSesion(sesion.ID_Sesion, sesion.ID_Prueba);

        const actualizada = await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesion.ID_Sesion },
            data: {
                Estado: "FINALIZADA",
                Hora_Fin: horaFin,
                Duracion_Real: duracionReal,
                Puntaje_Total: resumen.total,
                Nivel_Riesgo: resumen.nivel,
            },
        });

        cerrarSocketsSesion(sesion.ID_Sesion);

        return {
            ID_Sesion: actualizada.ID_Sesion,
            Estado: actualizada.Estado,
            Duracion_Real: actualizada.Duracion_Real,
            Nivel_Riesgo: actualizada.Nivel_Riesgo,
            Puntaje_Total: actualizada.Puntaje_Total,
        };
    });

    /**
     * POST /api/sesiones/preflight
     */

    app.post('/api/sesiones/preflight', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        if (sesion.Estado === 'FINALIZADA') {
            return reply.status(409).send({ error: 'La sesion ya fue finalizada' });
        }

        const schema = z.object({
            ok: z.boolean().optional(),
            camaraOk: z.boolean().default(false),
            pantallaOk: z.boolean().default(false),
            audioOk: z.boolean().default(false),
            observaciones: z.string().max(500).optional(),
            detalle: z.record(z.string(), z.unknown()).optional(),
        });

        const parsed = schema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return reply.status(400).send({
                error: 'Datos invalidos',
                detalle: parsed.error.flatten().fieldErrors,
            });
        }

        const { ok, camaraOk, pantallaOk, audioOk, observaciones, detalle } = parsed.data;
        const preflightOk = ok ?? (camaraOk && pantallaOk && audioOk);
        const ahora = new Date();

        const detalleJson = JSON.stringify({
            camaraOk,
            pantallaOk,
            audioOk,
            observaciones: observaciones ?? null,
            ...(detalle ? { extra: detalle } : {}),
        });

        const actualizada = await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesion.ID_Sesion },
            data: {
                Preflight_Ok: preflightOk,
                Preflight_En: ahora,
                Preflight_Detalle: detalleJson,
            },
        });

        return {
            ID_Sesion: actualizada.ID_Sesion,
            Preflight_Ok: actualizada.Preflight_Ok,
            Preflight_En: actualizada.Preflight_En,
            Preflight_Detalle: actualizada.Preflight_Detalle,
        };
    });
}