import { prisma } from "./prisma.js";
import { publicarPanel } from "./redis.js";
import { calcularAporte, categoriasActivas, resumenSesion } from "./puntaje.js";

export interface PayloadIncidente {
    clave: string;
    categoria: number;
    inicio: number;
    duracion: number;
    probabilidad: number;
    metadata?: Record<string, unknown>;
}

export interface ResultadoRegistro {
    ok: boolean;
    codigo?: string;
    duplicado?: boolean;
    ID_Incidente?: number;
    aporte?: number;
    puntajeTotal?: number;
    nivel?: string;
    porcentaje?: number;
}

type ResultadoTx =
    | { tipo: 'duplicado'; ID_Incidente: number }
    | { tipo: 'error'; codigo: string }
    | {
        tipo: 'creado';
        ID_Incidente: number;
        aporte: number;
        total: number;
        nivel: string;
        porcentaje: number;
        categoria?: string;
        duracion: number;
        probabilidad: number;
        tiempo: Date;
    };

/*
FASE 5: registro de incidentes transaccional.
- Serializable con reintento acotado ante P2034.
- P2002 (clave unica) se trata como duplicado.
- publicarPanel ocurre DESPUES del commit.
*/
export async function registrarIncidente(
    sesion: { ID_Sesion: number; ID_Prueba: number },
    payload: PayloadIncidente
): Promise<ResultadoRegistro> {
    const MAX_INTENTOS = 3;

    for (let intento = 0; intento < MAX_INTENTOS; intento++) {
        try {
            const resultado = await prisma.$transaction(async (tx) => {
                const existente = await tx.incidente.findUnique({
                    where: {
                        ID_Sesion_Clave_Cliente: {
                            ID_Sesion: sesion.ID_Sesion,
                            Clave_Cliente: payload.clave,
                        },
                    },
                });

                if (existente) {
                    return {
                        tipo: 'duplicado',
                        ID_Incidente: existente.ID_Incidente,
                    } satisfies ResultadoTx;
                }

                const categorias = await categoriasActivas(sesion.ID_Prueba, tx);
                const evaluacion = await calcularAporte(
                    sesion.ID_Sesion,
                    payload.categoria,
                    categorias,
                    tx
                );

                if (!evaluacion.ok) {
                    return {
                        tipo: 'error',
                        codigo: evaluacion.codigo ?? 'CATEGORIA_NO_ACTIVA',
                    } satisfies ResultadoTx;
                }

                const incidente = await tx.incidente.create({
                    data: {
                        Clave_Cliente: payload.clave,
                        Tiempo: new Date(payload.inicio),
                        Duracion: payload.duracion,
                        Probabilidad: payload.probabilidad,
                        Metadatos: payload.metadata
                            ? JSON.stringify(payload.metadata)
                            : null,
                        Puntaje_Incidente: evaluacion.aporte,
                        ID_Categoria: payload.categoria,
                        ID_Sesion: sesion.ID_Sesion,
                    },
                });

                const resumen = await resumenSesion(
                    sesion.ID_Sesion,
                    sesion.ID_Prueba,
                    tx
                );

                await tx.sesion_Examen.update({
                    where: { ID_Sesion: sesion.ID_Sesion },
                    data: {
                        Puntaje_Total: resumen.total,
                        Nivel_Riesgo: resumen.nivel,
                    },
                });

                return {
                    tipo: 'creado',
                    ID_Incidente: incidente.ID_Incidente,
                    aporte: evaluacion.aporte,
                    total: resumen.total,
                    nivel: resumen.nivel,
                    porcentaje: resumen.porcentaje,
                    categoria: evaluacion.categoria?.Nombre_Categoria,
                    duracion: payload.duracion,
                    probabilidad: payload.probabilidad,
                    tiempo: incidente.Tiempo,
                } satisfies ResultadoTx;
            }, {
                isolationLevel: 'Serializable',
            });

            if (resultado.tipo === 'duplicado') {
                return {
                    ok: true,
                    duplicado: true,
                    ID_Incidente: resultado.ID_Incidente,
                    aporte: 0,
                };
            }

            if (resultado.tipo === 'error') {
                return { ok: false, codigo: resultado.codigo };
            }

            // Publicar al panel DESPUES del commit.
            await publicarPanel({
                tipo: 'incidente',
                ID_Sesion: sesion.ID_Sesion,
                ID_Incidente: resultado.ID_Incidente,
                categoria: resultado.categoria,
                duracion: resultado.duracion,
                probabilidad: resultado.probabilidad,
                puntaje: resultado.aporte,
                puntajeTotal: resultado.total,
                riesgo: resultado.nivel,
                porcentaje: resultado.porcentaje,
                tiempo: resultado.tiempo,
            });

            return {
                ok: true,
                duplicado: false,
                ID_Incidente: resultado.ID_Incidente,
                aporte: resultado.aporte,
                puntajeTotal: resultado.total,
                nivel: resultado.nivel,
                porcentaje: resultado.porcentaje,
            };
        } catch (err: any) {
            const codigo = err?.code ?? err?.message;

            if (codigo === 'P2034' && intento < MAX_INTENTOS - 1) {
                await new Promise((r) => setTimeout(r, 50 + Math.floor(Math.random() * 100)));
                continue;
            }

            if (codigo === 'P2002') {
                const existente = await prisma.incidente.findUnique({
                    where: {
                        ID_Sesion_Clave_Cliente: {
                            ID_Sesion: sesion.ID_Sesion,
                            Clave_Cliente: payload.clave,
                        },
                    },
                });
                if (existente) {
                    return {
                        ok: true,
                        duplicado: true,
                        ID_Incidente: existente.ID_Incidente,
                        aporte: 0,
                    };
                }
            }

            throw err;
        }
    }

    return { ok: false, codigo: 'ERROR_INTERNO' };
}
