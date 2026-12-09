import crypto from 'node:crypto';
import type { Rol, Sesion_Examen, Usuario } from '@prisma/client';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { prisma } from './prisma.js';

declare module 'fastify' {
    interface FastifyRequest {
        sesion?: Sesion_Examen;
        usuario?: Usuario;
    }
}

/*
Extrae el token del header Authorization y carga la sesion.
FASE 3: codigos de error segun contrato (TOKEN_INVALIDO / TOKEN_SESION_EXPIRADO).
*/
export async function authSesion(
    req: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply
) {
    const header = req.headers.authorization;

    if (!header || !header.startsWith('Bearer ')) {
        return reply.status(401).send({
            error: 'TOKEN_INVALIDO',
            mensaje: 'Falta el token de sesion.',
        });
    }

    const token = header.slice(7);

    const sesion = await prisma.sesion_Examen.findUnique({
        where: { Token_Acceso: token },
    });

    if (!sesion) {
        return reply.status(401).send({
            error: 'TOKEN_INVALIDO',
            mensaje: 'Token de sesion invalido o ya rotado.',
        });
    }
    if (new Date() > sesion.Token_Expira) {
        return reply.status(401).send({
            error: 'TOKEN_SESION_EXPIRADO',
            mensaje: 'El token de sesion expiro.',
        });
    }

    req.sesion = sesion;
}

/*
Extraccion del token del header y carga de usuario (admin/coordinador).
*/
export async function authUsuario(
    req: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply
) {
    try {
        await req.jwtVerify();
    } catch {
        return reply.status(401).send({
            error: 'NO_AUTENTICADO',
            mensaje: 'No autenticado.',
        });
    }

    const payload = req.user as { sub: number };
    const usuario = await prisma.usuario.findUnique({
        where: { ID_Usuario: payload.sub },
    });

    if (!usuario || !usuario.Activo) {
        return reply.status(401).send({
            error: 'USUARIO_INVALIDO',
            mensaje: 'Usuario no valido o inactivo.',
        });
    }

    req.usuario = usuario;
}

/*
FASE 0: preHandler del panel legado. JWT valido + usuario activo + rol permitido.
*/
export function authPanel(...rolesPermitidos: Rol[]) {
    return async function (
        req: import('fastify').FastifyRequest,
        reply: import('fastify').FastifyReply
    ) {
        await authUsuario(req, reply);
        if (reply.sent) return reply;

        if (!req.usuario || !rolesPermitidos.includes(req.usuario.Rol)) {
            return reply.status(403).send({
                error: 'ROL_INSUFICIENTE',
                mensaje: 'No tienes permisos para acceder a este recurso.',
            });
        }
    };
}
