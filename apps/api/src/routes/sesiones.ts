import type { FastifyInstance } from "fastify";
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from "../lib/prisma.js";
import {
    EstudianteIdentificado,
    ProveedorLocal,
    obtenerProveedor,
} from "../lib/proveedorToken.js";
import { authSesion } from "../lib/authSesion.js";
import { cerrarSocketsSesion } from "./wsSesion.js";
import { resumenSesion } from "../lib/puntaje.js";

const MARGEN_SEG = Number(process.env.ICRF_TOKEN_MARGEN_SEG || 60);
const PREFLIGHT_TTL_MIN = Number(process.env.ICRF_PREFLIGHT_TTL_MIN || 30);
const TIEMPO_MAX_DEFECTO_MIN = Number(process.env.ICRF_TIEMPO_MAX_DEFECTO_MIN || 180);
const HEARTBEAT_SEG = Number(process.env.ICRF_HEARTBEAT_SEG || 30);
const CLIP_SEG = Number(process.env.ICRF_CLIP_SEG || 5);

function modoProveedor(): string {
    return (
        process.env.TOKEN_PROVEEDOR?.trim() ||
        process.env.TOKEN_PROVEEDER?.trim() ||
        'local'
    );
}

function fechaDesdeEpoch(seg: number | null | undefined): Date | null {
    if (typeof seg !== 'number' || !Number.isFinite(seg) || seg <= 0) return null;
    return new Date(seg * 1000);
}

async function chunksSiguientes(idSesion: number) {
    const grabaciones = await prisma.grabacion.findMany({
        where: { ID_Sesion: idSesion },
        select: { Tipo_Stream: true, Indice_Chunk: true },
    });

    const maximos: Record<'CAMARA' | 'PANTALLA', number> = { CAMARA: -1, PANTALLA: -1 };
    for (const g of grabaciones) {
        const clave = g.Tipo_Stream as 'CAMARA' | 'PANTALLA';
        if (g.Indice_Chunk > maximos[clave]) {
            maximos[clave] = g.Indice_Chunk;
        }
    }

    return {
        CAMARA: maximos.CAMARA + 1,
        PANTALLA: maximos.PANTALLA + 1,
    };
}

async function respuestaAcceso(
    sesion: any,
    prueba: any,
    estudiante: EstudianteIdentificado,
    reanudada: boolean
) {
    const categorias = await prisma.categoria_Incidente.findMany({
        where: { Nombre_Categoria: { in: JSON.parse(prueba.Categorias_Activas) } },
        select: { ID_Categoria: true, Nombre_Categoria: true },
    });

    return {
        ID_Sesion: sesion.ID_Sesion,
        Token_Acceso: sesion.Token_Acceso,
        Token_Expira: sesion.Token_Expira,
        Hora_Limite: sesion.Hora_Limite,
        Estado: sesion.Estado,
        reanudada,
        estudiante: { nombre: estudiante.Nombre },
        prueba: {
            nombre: prueba.Nombre_Prueba,
            duracion_min: prueba.Duracion_Min,
            asignatura: prueba.asignatura.Nombre_Asignatura,
            streams: JSON.parse(prueba.Streams_Para_Grabar),
            categorias: categorias.map((c: any) => ({
                id: c.ID_Categoria,
                nombre: c.Nombre_Categoria,
            })),
        },
        consentimiento: {
            aceptado: Boolean(sesion.Consentimiento_Fecha),
            fecha: sesion.Consentimiento_Fecha,
        },
        preflight_ok: Boolean(sesion.Preflight_OK_En),
        dispositivos: sesion.Dispositivos ? JSON.parse(sesion.Dispositivos) : null,
        chunks_siguientes: await chunksSiguientes(sesion.ID_Sesion),
        config: {
            heartbeat_seg: HEARTBEAT_SEG,
            clip_seg: CLIP_SEG,
        },
    };
}

export async function sesionesRoutes(app: FastifyInstance) {
    /*
    FASE 2 + FASE 3: POST /api/sesiones/acceso
    - Token firmado por Moodle (HS256) en modo moodle/mixto.
    - Cuerpo antiguo {token, ID_Prueba} en modo local/mixto.
    - Reanudacion con rotacion de Token_Acceso.
    - Hora_Limite y Token_Expira segun contrato E.
    */
    app.post('/api/sesiones/acceso', async (req, reply) => {
        const schema = z.object({
            token: z.string().min(1),
            ID_Prueba: z.number().int().positive().optional(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'Datos invalidos.',
            });
        }

        const { token, ID_Prueba } = parsed.data;
        const esJwt = token.split('.').length === 3;
        const modo = modoProveedor();

        let estudiante: EstudianteIdentificado;
        let prueba: any;
        let reanudada = false;

        try {
            if (esJwt) {
                estudiante = await obtenerProveedor().verificar(token);

                const vinculo = await prisma.prueba_Cuestionario.findUnique({
                    where: { Moodle_Cmid: estudiante.cmid! },
                    include: {
                        prueba: { include: { asignatura: true } },
                    },
                });

                if (!vinculo || !vinculo.Activo) {
                    return reply.status(404).send({
                        error: 'CUESTIONARIO_NO_VINCULADO',
                        mensaje: 'El cuestionario no esta vinculado a una prueba.',
                    });
                }

                prueba = vinculo.prueba;
                if (!prueba.Activa) {
                    return reply.status(404).send({
                        error: 'PRUEBA_NO_ACTIVA',
                        mensaje: 'La prueba no esta activa.',
                    });
                }
            } else {
                if (modo === 'moodle') {
                    return reply.status(401).send({
                        error: 'TOKEN_INVALIDO',
                        mensaje: 'En modo moodle solo se acepta el token firmado.',
                    });
                }
                if (!ID_Prueba) {
                    return reply.status(400).send({
                        error: 'DATOS_INVALIDOS',
                        mensaje: 'Falta ID_Prueba para el modo local.',
                    });
                }

                estudiante = await new ProveedorLocal().verificar(token);
                prueba = await prisma.prueba.findUnique({
                    where: { ID_Prueba },
                    include: { asignatura: true },
                });
                if (!prueba || !prueba.Activa) {
                    return reply.status(404).send({
                        error: 'PRUEBA_NO_ACTIVA',
                        mensaje: 'La prueba no esta activa.',
                    });
                }
            }

            const inscripcion = await prisma.estudiante_Asignatura.findUnique({
                where: {
                    ID_Estudiante_ID_Asignatura: {
                        ID_Estudiante: estudiante.ID_Estudiante,
                        ID_Asignatura: prueba.ID_Asignatura,
                    },
                },
            });
            if (!inscripcion) {
                return reply.status(403).send({
                    error: 'NO_INSCRITO',
                    mensaje: 'No estas inscrito en la asignatura.',
                });
            }

            if (esJwt) {
                const cmid = estudiante.cmid!;
                const attempt = estudiante.attempt;

                const existentes = await prisma.sesion_Examen.findMany({
                    where: {
                        ID_Estudiante: estudiante.ID_Estudiante,
                        ID_Prueba: prueba.ID_Prueba,
                        Moodle_Cmid: cmid,
                        Estado: { in: ['PENDING', 'INICIADA', 'DEGRADADA'] },
                        OR: [
                            { Moodle_Attempt_Id: null },
                            { Moodle_Attempt_Id: attempt ?? undefined },
                        ],
                    },
                    orderBy: { ID_Sesion: 'desc' },
                });

                const sesion =
                    (attempt != null
                        ? existentes.find((s) => s.Moodle_Attempt_Id === attempt)
                        : undefined) ?? existentes[0] ?? null;

                if (sesion) {
                    let horaLimite: Date | null = sesion.Hora_Limite;
                    let horaLimiteOrigen = sesion.Hora_Limite_Origen;

                    if (estudiante.fase === 'intento') {
                        const limClaim = fechaDesdeEpoch(estudiante.lim);
                        if (limClaim) {
                            horaLimite = limClaim;
                            horaLimiteOrigen = estudiante.limsrc ?? 'default';
                        } else if (!horaLimite) {
                            const tsFecha = fechaDesdeEpoch(estudiante.ts);
                            horaLimite = new Date(
                                (tsFecha?.getTime() ?? Date.now()) +
                                    TIEMPO_MAX_DEFECTO_MIN * 60 * 1000
                            );
                            horaLimiteOrigen = 'default_backend';
                        }

                        if (horaLimite && new Date() > horaLimite) {
                            return reply.status(403).send({
                                error: 'INTENTO_EXPIRADO',
                                mensaje: 'El intento ya expiro.',
                            });
                        }
                    }

                    const tokenAcceso = crypto.randomBytes(32).toString('hex');
                    const tokenExpira = estudiante.fase === 'preflight'
                        ? new Date(Date.now() + PREFLIGHT_TTL_MIN * 60 * 1000)
                        : new Date(
                              (horaLimite?.getTime() ?? Date.now()) + MARGEN_SEG * 1000
                          );

                    const actualizada = await prisma.sesion_Examen.update({
                        where: { ID_Sesion: sesion.ID_Sesion },
                        data: {
                            Token_Acceso: tokenAcceso,
                            Token_Expira: tokenExpira,
                            Hora_Limite: horaLimite,
                            Hora_Limite_Origen: horaLimiteOrigen,
                            Moodle_Attempt_Id:
                                sesion.Moodle_Attempt_Id ?? attempt,
                            Estado:
                                sesion.Estado === 'DEGRADADA'
                                    ? 'INICIADA'
                                    : sesion.Estado,
                        },
                    });

                    reanudada = true;
                    return reply.status(200).send(
                        await respuestaAcceso(actualizada, prueba, estudiante, reanudada)
                    );
                }

                if (estudiante.fase === 'intento') {
                    const cerrada = await prisma.sesion_Examen.findFirst({
                        where: {
                            ID_Estudiante: estudiante.ID_Estudiante,
                            ID_Prueba: prueba.ID_Prueba,
                            Moodle_Cmid: cmid,
                            Moodle_Attempt_Id: attempt,
                            Estado: { in: ['FINALIZADA', 'ABANDONADA'] },
                        },
                    });
                    if (cerrada) {
                        return reply.status(409).send({
                            error: 'SESION_FINALIZADA',
                            mensaje: 'El intento ya fue cerrado.',
                        });
                    }
                    return reply.status(409).send({
                        error: 'PREFLIGHT_REQUERIDO',
                        mensaje: 'Debes completar la prueba previa antes de iniciar.',
                    });
                }

                const tokenAcceso = crypto.randomBytes(32).toString('hex');
                const sesionNueva = await prisma.sesion_Examen.create({
                    data: {
                        Token_Acceso: tokenAcceso,
                        Token_Expira: new Date(
                            Date.now() + PREFLIGHT_TTL_MIN * 60 * 1000
                        ),
                        Estado: 'PENDING',
                        IP: req.ip,
                        User_Agent: req.headers['user-agent'] || null,
                        ID_Prueba: prueba.ID_Prueba,
                        ID_Estudiante: estudiante.ID_Estudiante,
                        Moodle_User_Id: estudiante.moodleUserId,
                        Moodle_Cmid: cmid,
                        Hora_Limite: null,
                        Hora_Limite_Origen: null,
                    },
                });

                return reply.status(201).send(
                    await respuestaAcceso(sesionNueva, prueba, estudiante, false)
                );
            }

            // Modo local/mixto con cuerpo antiguo.
            const sesionActiva = await prisma.sesion_Examen.findFirst({
                where: {
                    ID_Estudiante: estudiante.ID_Estudiante,
                    ID_Prueba: prueba.ID_Prueba,
                    Estado: { in: ['PENDING', 'INICIADA', 'DEGRADADA'] },
                },
                orderBy: { ID_Sesion: 'desc' },
            });

            if (sesionActiva) {
                const tokenAcceso = crypto.randomBytes(32).toString('hex');
                const actualizada = await prisma.sesion_Examen.update({
                    where: { ID_Sesion: sesionActiva.ID_Sesion },
                    data: {
                        Token_Acceso: tokenAcceso,
                        Token_Expira: new Date(
                            Date.now() + TIEMPO_MAX_DEFECTO_MIN * 60 * 1000
                        ),
                        Hora_Limite: sesionActiva.Hora_Limite,
                        Hora_Limite_Origen:
                            sesionActiva.Hora_Limite_Origen ?? 'default',
                        Estado:
                            sesionActiva.Estado === 'DEGRADADA'
                                ? 'INICIADA'
                                : sesionActiva.Estado,
                    },
                });
                reanudada = true;
                return reply.status(200).send(
                    await respuestaAcceso(actualizada, prueba, estudiante, reanudada)
                );
            }

            const tokenAcceso = crypto.randomBytes(32).toString('hex');
            const sesionNueva = await prisma.sesion_Examen.create({
                data: {
                    Token_Acceso: tokenAcceso,
                    Token_Expira: new Date(
                        Date.now() + TIEMPO_MAX_DEFECTO_MIN * 60 * 1000
                    ),
                    Estado: 'PENDING',
                    IP: req.ip,
                    User_Agent: req.headers['user-agent'] || null,
                    ID_Prueba: prueba.ID_Prueba,
                    ID_Estudiante: estudiante.ID_Estudiante,
                    Moodle_User_Id: estudiante.moodleUserId,
                    Hora_Limite: null,
                    Hora_Limite_Origen: 'default',
                },
            });

            return reply.status(201).send(
                await respuestaAcceso(sesionNueva, prueba, estudiante, false)
            );
        } catch (err) {
            const mensaje = err instanceof Error ? err.message : 'ERROR_DESCONOCIDO';
            if (mensaje === 'TOKEN_INVALIDO') {
                return reply.status(401).send({
                    error: 'TOKEN_INVALIDO',
                    mensaje: 'Token invalido.',
                });
            }
            if (mensaje === 'TOKEN_EXPIRADO') {
                return reply.status(401).send({
                    error: 'TOKEN_EXPIRADO',
                    mensaje: 'El token firmado expiro.',
                });
            }
            if (mensaje === 'ESTUDIANTE_NO_REGISTRADO') {
                return reply.status(403).send({
                    error: 'ESTUDIANTE_NO_REGISTRADO',
                    mensaje: 'El estudiante no esta registrado.',
                });
            }
            app.log.error({ err }, 'acceso: error');
            return reply.status(500).send({
                error: 'ERROR_INTERNO',
                mensaje: 'Error verificando el acceso.',
            });
        }
    });

    /*
    FASE 3: consentimiento por sesion.
    */
    app.post('/api/sesiones/consentimiento', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        const schema = z.object({
            aceptado: z.boolean(),
            textohash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'Datos invalidos.',
            });
        }

        const { aceptado, textohash } = parsed.data;

        if (aceptado && !textohash) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'Falta textohash.',
            });
        }

        if (!aceptado) {
            return reply.status(403).send({
                error: 'CONSENTIMIENTO_RECHAZADO',
                mensaje: 'No puedes iniciar el examen sin consentir.',
            });
        }

        const actualizada = await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesion.ID_Sesion },
            data: {
                Consentimiento_Fecha: new Date(),
                Consentimiento_Texto_Hash: textohash ?? null,
            },
        });

        // Compatibilidad con el campo antiguo del estudiante.
        await prisma.estudiante.update({
            where: { ID_Estudiante: sesion.ID_Estudiante },
            data: {
                Consentimiento: true,
                Consentimiento_Fecha: new Date(),
            },
        });

        return {
            Consentimiento: true,
            fecha: actualizada.Consentimiento_Fecha,
        };
    });

    /*
    FASE 3: prueba previa.
    */
    app.post('/api/sesiones/preflight', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        if (!sesion.Consentimiento_Fecha) {
            return reply.status(403).send({
                error: 'CONSENTIMIENTO_REQUERIDO',
                mensaje: 'Debes aceptar el consentimiento primero.',
            });
        }

        const schema = z.object({
            dispositivos: z.object({
                camaras: z.array(z.object({
                    id: z.string(),
                    etiqueta: z.string(),
                })).default([]),
                microfonos: z.array(z.object({
                    id: z.string(),
                    etiqueta: z.string(),
                })).default([]),
                elegida: z.object({
                    camaraid: z.string().optional(),
                    microfonoid: z.string().optional(),
                }).default({}),
                pantalla: z.object({
                    displaysurface: z.string(),
                    extendida: z.boolean(),
                }),
                rostrook: z.boolean(),
                audiook: z.boolean(),
            }),
        });

        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return reply.status(400).send({
                error: 'DATOS_INVALIDOS',
                mensaje: 'Datos invalidos.',
            });
        }

        const d = parsed.data.dispositivos;
        const incompleto =
            d.pantalla.displaysurface !== 'monitor' ||
            d.pantalla.extendida === true ||
            d.rostrook === false ||
            d.audiook === false;

        if (incompleto) {
            return reply.status(422).send({
                error: 'PREFLIGHT_INCOMPLETO',
                mensaje: 'La prueba previa no cumple los requisitos.',
            });
        }

        await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesion.ID_Sesion },
            data: {
                Dispositivos: JSON.stringify(d),
                Preflight_OK_En: new Date(),
            },
        });

        return { ok: true };
    });

    /*
    FASE 3: iniciar con consentimiento y preflight exigidos en el servidor.
    */
    app.post('/api/sesiones/iniciar', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        if (sesion.Estado === 'FINALIZADA') {
            return reply.status(409).send({
                error: 'SESION_FINALIZADA',
                mensaje: 'La sesion ya fue finalizada.',
            });
        }

        if (!sesion.Consentimiento_Fecha) {
            return reply.status(403).send({
                error: 'CONSENTIMIENTO_REQUERIDO',
                mensaje: 'Debes aceptar el consentimiento primero.',
            });
        }

        if (sesion.Moodle_Cmid && !sesion.Preflight_OK_En) {
            return reply.status(409).send({
                error: 'PREFLIGHT_REQUERIDO',
                mensaje: 'Debes completar la prueba previa primero.',
            });
        }

        if (sesion.Estado === 'INICIADA') {
            return reply.status(200).send({
                ID_Sesion: sesion.ID_Sesion,
                Estado: sesion.Estado,
                inicio: sesion.Hora_Inicio,
                Hora_Limite: sesion.Hora_Limite,
            });
        }

        const actualizada = await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesion.ID_Sesion },
            data: {
                Estado: 'INICIADA',
                Hora_Inicio: new Date(),
                Ultimo_Heartbeat: new Date(),
            },
        });

        return {
            ID_Sesion: actualizada.ID_Sesion,
            Estado: actualizada.Estado,
            inicio: actualizada.Hora_Inicio,
            Hora_Limite: actualizada.Hora_Limite,
        };
    });

    /*
    FASE 3: heartbeat actualiza Ultimo_Heartbeat.
    */
    app.post('/api/sesiones/heartbeat', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        if (sesion.Estado === 'FINALIZADA') {
            return reply.status(409).send({
                error: 'SESION_FINALIZADA',
                mensaje: 'La sesion ya fue finalizada.',
            });
        }

        await prisma.heartbeat.create({
            data: {
                ID_Sesion: sesion.ID_Sesion,
                IP: req.ip,
            },
        });

        const actualizada = await prisma.sesion_Examen.update({
            where: { ID_Sesion: sesion.ID_Sesion },
            data: {
                Ultimo_Heartbeat: new Date(),
                Estado: sesion.Estado === 'DEGRADADA' ? 'INICIADA' : sesion.Estado,
            },
        });

        return {
            ok: true,
            Estado: actualizada.Estado,
            Hora_Limite: actualizada.Hora_Limite,
        };
    });

    /*
    FASE 3: finalizar con respuesta reducida.
    */
    app.post('/api/sesiones/finalizar', { preHandler: authSesion }, async (req, reply) => {
        const sesion = req.sesion!;

        if (sesion.Estado === 'FINALIZADA') {
            return reply.status(409).send({
                error: 'SESION_FINALIZADA',
                mensaje: 'La sesion ya fue finalizada.',
            });
        }

        const horaFin = new Date();
        const duracionReal = sesion.Hora_Inicio
            ? Math.round((horaFin.getTime() - new Date(sesion.Hora_Inicio).getTime()) / 60000)
            : 0;

        const resumen = await resumenSesion(sesion.ID_Sesion, sesion.ID_Prueba);

        const actualizada = await prisma.sesion_Examen.update({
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

        return {
            ID_Sesion: actualizada.ID_Sesion,
            Estado: actualizada.Estado,
            Duracion_Real: actualizada.Duracion_Real,
        };
    });
}
