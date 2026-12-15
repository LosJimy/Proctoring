import { prisma } from '../lib/prisma.js';

export async function obtenerOCrearPruebaCmid(params:{
    cmid: string | number;
    nombrePrueba?: string;
    fecha?: Date;
    duracionMin?: number;
    idAsignatura?: number;
}) {
    const cmidNormalizado = String(params.cmid).trim();
    if(!cmidNormalizado){
        throw new Error('El cmmid es obligatorio');
    }

    const pruebaExistente = await prisma.prueba.findUnique({
        where: { Cmid: cmidNormalizado},
    });

    if (pruebaExistente) {
        return pruebaExistente;
    }

    if (!params.idAsignatura){
        throw new Error(`No existe Prueba para Cmid "${cmidNormalizado}" y falta idAsignatura`);
    }

    return prisma.prueba.create({
        data: {
            Cmid: cmidNormalizado,
            Nombre_Prueba: params.nombrePrueba ?? `Evaluacion Moodle (cmid ${params.cmid})`,
            Fecha: params.fecha ?? new Date(),
            Duracion_Min: params.duracionMin ?? 60,
            ID_Asignatura: params.idAsignatura,
        },
    });
}