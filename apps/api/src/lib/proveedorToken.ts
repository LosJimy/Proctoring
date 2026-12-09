import crypto from 'node:crypto';
import { prisma } from "./prisma.js";

export type FaseToken = 'preflight' | 'intento';

export type EstudianteIdentificado = {
    ID_Estudiante: number;
    Nombre: string;
    Token_Moodle: string;
    Consentimiento: boolean;
    Consentimiento_Fecha: Date | null;
    moodleUserId: number | null;
    cmid: number | null;
    fase: FaseToken | null;
    attempt: number | null;
    ts: number | null;
    lim: number | null;
    limsrc: string | null;
};

export interface ProveedorToken {
    verificar(token: string): Promise<EstudianteIdentificado>;
}

const TOLERANCIA_SEG = 30;

function b64urlToBuffer(valor: string): Buffer {
    return Buffer.from(valor.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

/*
FASE 2: proveedor de token firmado por Moodle (HS256).
Verifica algoritmo, firma, iss, aud, exp/nbf (30 s), sub, cmid,
fase y coherencia entre fase y attempt/ts/lim/limsrc.
*/
export class ProveedorMoodleFirmado implements ProveedorToken {
    private readonly secreto = process.env.ICRF_TOKEN_SECRET?.trim() || '';
    private readonly iss = process.env.ICRF_TOKEN_ISS?.trim() || 'icrf-moodle';
    private readonly aud = process.env.ICRF_TOKEN_AUD?.trim() || 'icrf-proctoring-student';

    async verificar(token: string): Promise<EstudianteIdentificado> {
        if (!this.secreto || this.secreto.length < 32) {
            throw new Error('TOKEN_INVALIDO');
        }

        const partes = token.split('.');
        if (partes.length !== 3) {
            throw new Error('TOKEN_INVALIDO');
        }
        const [headerB64, payloadB64, firmaB64] = partes;
        if (!headerB64 || !payloadB64 || !firmaB64) {
            throw new Error('TOKEN_INVALIDO');
        }
        if (!headerB64 || !payloadB64 || !firmaB64) {
            throw new Error('TOKEN_INVALIDO');
        }

        let header: Record<string, unknown>;
        let payload: Record<string, unknown>;
        try {
            header = JSON.parse(b64urlToBuffer(headerB64).toString('utf8'));
            payload = JSON.parse(b64urlToBuffer(payloadB64).toString('utf8'));
        } catch {
            throw new Error('TOKEN_INVALIDO');
        }

        if (header.alg !== 'HS256') {
            throw new Error('TOKEN_INVALIDO');
        }

        const esperada = crypto
            .createHmac('sha256', this.secreto)
            .update(`${headerB64}.${payloadB64}`)
            .digest('base64url');

        const firma = b64urlToBuffer(firmaB64);
        const esperadaBuf = Buffer.from(esperada, 'base64url');
        if (
            firma.length !== esperadaBuf.length ||
            !crypto.timingSafeEqual(firma, esperadaBuf)
        ) {
            throw new Error('TOKEN_INVALIDO');
        }

        const ahora = Math.floor(Date.now() / 1000);
        const exp = payload.exp;
        if (typeof exp !== 'number' || exp + TOLERANCIA_SEG < ahora) {
            throw new Error('TOKEN_EXPIRADO');
        }
        const nbf = payload.nbf;
        if (typeof nbf === 'number' && nbf - TOLERANCIA_SEG > ahora) {
            throw new Error('TOKEN_INVALIDO');
        }

        if (payload.iss !== this.iss) {
            throw new Error('TOKEN_INVALIDO');
        }
        const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
        if (!aud.includes(this.aud)) {
            throw new Error('TOKEN_INVALIDO');
        }

        const sub = String(payload.sub ?? '');
        if (!/^\d+$/.test(sub)) {
            throw new Error('TOKEN_INVALIDO');
        }
        const moodleUserId = Number(sub);

        const cmid = payload.cmid;
        if (!Number.isInteger(cmid) || (cmid as number) <= 0) {
            throw new Error('TOKEN_INVALIDO');
        }

        const fase = payload.fase;
        if (fase !== 'preflight' && fase !== 'intento') {
            throw new Error('TOKEN_INVALIDO');
        }

        let attempt: number | null = null;
        let ts: number | null = null;
        let lim: number | null = null;
        let limsrc: string | null = null;

        if (fase === 'preflight') {
            if (
                payload.attempt !== null && payload.attempt !== undefined ||
                payload.ts !== null && payload.ts !== undefined ||
                payload.lim !== null && payload.lim !== undefined ||
                payload.limsrc !== null && payload.limsrc !== undefined
            ) {
                throw new Error('TOKEN_INVALIDO');
            }
        } else {
            attempt = payload.attempt as number | null;
            ts = payload.ts as number | null;
            lim = payload.lim as number | null;
            limsrc = payload.limsrc as string | null;

            if (!Number.isInteger(attempt) || (attempt as number) <= 0) {
                throw new Error('TOKEN_INVALIDO');
            }
            if (!Number.isInteger(ts) || (ts as number) <= 0) {
                throw new Error('TOKEN_INVALIDO');
            }
            if (lim !== null && (!Number.isInteger(lim) || (lim as number) <= 0)) {
                throw new Error('TOKEN_INVALIDO');
            }
            if (
                limsrc !== null &&
                !['timelimit', 'timeclose', 'default'].includes(limsrc)
            ) {
                throw new Error('TOKEN_INVALIDO');
            }
        }

        const estudiante = await prisma.estudiante.findUnique({
            where: { Moodle_User_Id: moodleUserId },
            select: {
                ID_Estudiante: true,
                Nombre: true,
                Token_Moodle: true,
                Consentimiento: true,
                Consentimiento_Fecha: true,
            },
        });

        if (!estudiante) {
            throw new Error('ESTUDIANTE_NO_REGISTRADO');
        }

        return {
            ID_Estudiante: estudiante.ID_Estudiante,
            Nombre: estudiante.Nombre,
            Token_Moodle: estudiante.Token_Moodle,
            Consentimiento: estudiante.Consentimiento,
            Consentimiento_Fecha: estudiante.Consentimiento_Fecha,
            moodleUserId,
            cmid: cmid as number,
            fase,
            attempt,
            ts,
            lim,
            limsrc,
        };
    }
}

/*
Proveedor local: token estatico en Estudiante.Token_Moodle.
Se conserva para desarrollo y para el modo mixto.
*/
export class ProveedorLocal implements ProveedorToken {
    async verificar(token: string): Promise<EstudianteIdentificado> {
        const estudiante = await prisma.estudiante.findUnique({
            where: { Token_Moodle: token },
            select: {
                ID_Estudiante: true,
                Nombre: true,
                Token_Moodle: true,
                Consentimiento: true,
                Consentimiento_Fecha: true,
                Moodle_User_Id: true,
            },
        });

        if (!estudiante) {
            throw new Error('TOKEN_INVALIDO');
        }

        return {
            ID_Estudiante: estudiante.ID_Estudiante,
            Nombre: estudiante.Nombre,
            Token_Moodle: estudiante.Token_Moodle,
            Consentimiento: estudiante.Consentimiento,
            Consentimiento_Fecha: estudiante.Consentimiento_Fecha,
            moodleUserId: estudiante.Moodle_User_Id,
            cmid: null,
            fase: null,
            attempt: null,
            ts: null,
            lim: null,
            limsrc: null,
        };
    }
}

/*
Proveedor Moodle por URL. Queda obsoleto segun el contrato,
pero se conserva hasta el retiro del legado en la Fase 7.
*/
export class ProveedorMoodle implements ProveedorToken {
    private readonly url = process.env.MOODLE_TOKEN_URL || '';
    private readonly apiKey = process.env.MOODLE_API_KEY || '';

    async verificar(token: string): Promise<EstudianteIdentificado> {
        if (!this.url) {
            throw new Error('MOODLE_NO_CONFIGURADO');
        }

        const response = await fetch(`${this.url}?token=${encodeURIComponent(token)}`, {
            headers: {
                Authorization: `Bearer ${this.apiKey}`,
                Accept: 'application/json',
            },
        });

        if (!response.ok) {
            throw new Error('TOKEN_INVALIDO');
        }

        const data = (await response.json()) as {
            user_id: string;
            fullname?: string;
        };

        const estudiante = await prisma.estudiante.findUnique({
            where: { Token_Moodle: data.user_id },
            select: {
                ID_Estudiante: true,
                Nombre: true,
                Token_Moodle: true,
                Consentimiento: true,
                Consentimiento_Fecha: true,
                Moodle_User_Id: true,
            },
        });

        if (!estudiante) {
            throw new Error('ESTUDIANTE_NO_REGISTRADO');
        }

        return {
            ID_Estudiante: estudiante.ID_Estudiante,
            Nombre: estudiante.Nombre,
            Token_Moodle: estudiante.Token_Moodle,
            Consentimiento: estudiante.Consentimiento,
            Consentimiento_Fecha: estudiante.Consentimiento_Fecha,
            moodleUserId: estudiante.Moodle_User_Id,
            cmid: null,
            fase: null,
            attempt: null,
            ts: null,
            lim: null,
            limsrc: null,
        };
    }
}

/*
FASE 2: seleccion de proveedor.
TOKEN_PROVEEDOR es el nombre correcto; TOKEN_PROVEEDER es la errata
que existia en el codigo y se acepta con advertencia.
*/
export function obtenerProveedor(): ProveedorToken {
    const nuevo = process.env.TOKEN_PROVEEDOR?.trim();
    const viejo = process.env.TOKEN_PROVEEDER?.trim();
    const tipo = nuevo || viejo || 'local';

    if (!nuevo && viejo) {
        console.warn(
            '[ICRF] Se esta usando TOKEN_PROVEEDER (errata). Usa TOKEN_PROVEEDOR.'
        );
    }

    if (tipo === 'moodle' || tipo === 'mixto') {
        return new ProveedorMoodleFirmado();
    }
    if (tipo === 'local') {
        return new ProveedorLocal();
    }

    throw new Error(`TOKEN_PROVEEDOR invalido: ${tipo}`);
}
