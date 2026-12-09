import { prisma } from "./prisma.js";

/*
FASE 4: logica de verificacion de preflight para el servicio.
La ruta POST /api/servicio/preflight-verificar se crea en la Fase 7;
esta funcion deja la logica lista para esa fase.
*/
export async function verificarPreflightServicio(
    moodleUserId: number,
    cmid: number,
    idSesion: number
): Promise<
    | { ok: true }
    | { ok: false; status: number; error: string; detalle?: string }
> {
    const sesion = await prisma.sesion_Examen.findUnique({
        where: { ID_Sesion: idSesion },
    });

    if (
        !sesion ||
        sesion.Moodle_User_Id !== moodleUserId ||
        sesion.Moodle_Cmid !== cmid
    ) {
        return { ok: false, status: 404, error: 'SESION_NO_ENCONTRADA' };
    }

    if (sesion.Estado === 'FINALIZADA' || sesion.Estado === 'ABANDONADA') {
        return {
            ok: false,
            status: 409,
            error: 'PREFLIGHT_INCOMPLETO',
            detalle: 'sesion_cerrada',
        };
    }

    if (!sesion.Consentimiento_Fecha) {
        return {
            ok: false,
            status: 409,
            error: 'PREFLIGHT_INCOMPLETO',
            detalle: 'falta_consentimiento',
        };
    }

    if (!sesion.Preflight_OK_En) {
        return {
            ok: false,
            status: 409,
            error: 'PREFLIGHT_INCOMPLETO',
            detalle: 'falta_preflight',
        };
    }

    return { ok: true };
}
