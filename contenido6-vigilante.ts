import { prisma } from "./prisma.js";
import { resumenSesion } from "./puntaje.js";
import { cerrarSocketsSesion } from "../routes/wsSesion.js";

const TOLERANCIA_SEG = Number(process.env.ICRF_HEARTBEAT_TOLERANCIA_SEG || 90);
const MARGEN_SEG = Number(process.env.ICRF_TOKEN_MARGEN_SEG || 60);

/*
FASE 6: vigilante de estados.
- INICIADA sin latido dentro de la tolerancia -> DEGRADADA.
- PENDING con Token_Expira vencido -> ABANDONADA.
- INICIADA/DEGRADADA con Hora_Limite + margen vencido -> ABANDONADA.
- Al abandonar: Puntaje_Total, Nivel_Riesgo, cerrar sockets. Hora_Fin queda nulo.
- Idempotente y seguro con varias instancias (updateMany condicionales).
*/
export async function vigilarEstados(): Promise<void> {
    const ahora = new Date();
    const limiteLatido = new Date(ahora.getTime() - TOLERANCIA_SEG * 1000);
    const limiteCierre = new Date(ahora.getTime() - MARGEN_SEG * 1000);

    // 1) INICIADA -> DEGRADADA por latido vencido.
    const degradadas = await prisma.sesion_Examen.updateMany({
        where: {
            Estado: 'INICIADA',
            Ultimo_Heartbeat: { lt: limiteLatido },
        },
        data: { Estado: 'DEGRADADA' },
    });
    if (degradadas.count > 0) {
        console.log(`[vigilante] INICIADA->DEGRADADA: ${degradadas.count}`);
    }

    // 2) PENDING vencida -> ABANDONADA.
    const pendientesVencidas = await prisma.sesion_Examen.findMany({
        where: {
            Estado: 'PENDING',
            Token_Expira: { lt: ahora },
        },
        select: { ID_Sesion: true, ID_Prueba: true },
    });
    for (const s of pendientesVencidas) {
        await abandonar(s.ID_Sesion, s.ID_Prueba, 'PENDING vencida');
    }

    // 3) INICIADA/DEGRADADA pasada Hora_Limite + margen -> ABANDONADA.
    const activasVencidas = await prisma.sesion_Examen.findMany({
        where: {
            Estado: { in: ['INICIADA', 'DEGRADADA'] },
            Hora_Limite: { not: null, lt: limiteCierre },
        },
        select: { ID_Sesion: true, ID_Prueba: true },
    });
    for (const s of activasVencidas) {
        await abandonar(s.ID_Sesion, s.ID_Prueba, 'Hora_Limite vencida');
    }
}

async function abandonar(idSesion: number, idPrueba: number, motivo: string): Promise<void> {
    const resumen = await resumenSesion(idSesion, idPrueba);

    const actualizada = await prisma.sesion_Examen.updateMany({
        where: {
            ID_Sesion: idSesion,
            Estado: { in: ['PENDING', 'INICIADA', 'DEGRADADA'] },
        },
        data: {
            Estado: 'ABANDONADA',
            Puntaje_Total: resumen.total,
            Nivel_Riesgo: resumen.nivel,
        },
    });

    if (actualizada.count > 0) {
        cerrarSocketsSesion(idSesion);
        console.log(`[vigilante] ABANDONADA id=${idSesion} motivo=${motivo}`);
    }
}

let intervalo: NodeJS.Timeout | null = null;

export function iniciarVigilante(): void {
    const segundos = Number(process.env.ICRF_CRON_INTERVALO_SEG || 30);
    intervalo = setInterval(() => {
        vigilarEstados().catch((err) => {
            console.error('[vigilante] error:', err);
        });
    }, segundos * 1000);
    console.log(`[vigilante] iniciado cada ${segundos}s`);
}

export function detenerVigilante(): void {
    if (intervalo) {
        clearInterval(intervalo);
        intervalo = null;
        console.log('[vigilante] detenido');
    }
}
