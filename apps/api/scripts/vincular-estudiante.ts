/**
 * Fase 1: asigna Estudiante.Moodle_User_Id a un estudiante existente (se busca por Token_Moodle). Idempotente.
 * Uso: pnpm --filter @proctoring/api vincular:estudiante --moodle-id <N> --token <Token_Moodle> [--dry]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { PrismaClient } from '@prisma/client';

const USO = 'Uso: vincular:estudiante --moodle-id <N> --token <Token_Moodle> [--dry]';
const argv = process.argv.slice(2).filter((a) => a !== '--');

let values: { 'moodle-id'?: string; token?: string; dry?: boolean };
try {
    ({ values } = parseArgs({
        args: argv,
        options: { 'moodle-id': { type: 'string' }, token: { type: 'string' }, dry: { type: 'boolean', default: false } },
        strict: true,
    }));
} catch (e) {
    console.error(String(e instanceof Error ? e.message : e), '\n' + USO);
    process.exit(1);
}

const moodleId = Number(values['moodle-id']);
const token = values.token?.trim();
if (!Number.isInteger(moodleId) || moodleId <= 0 || !token) {
    console.error(USO);
    process.exit(1);
}
const dry = Boolean(values.dry);

const prisma = new PrismaClient();

async function main() {
    const est = await prisma.estudiante.findUnique({
        where: { Token_Moodle: token },
        select: { ID_Estudiante: true, Moodle_User_Id: true },
    });
    if (!est) {
        console.error('ERROR: no existe un estudiante con ese Token_Moodle.');
        process.exitCode = 2;
        return;
    }
    const otro = await prisma.estudiante.findUnique({ where: { Moodle_User_Id: moodleId }, select: { ID_Estudiante: true } });
    if (otro && otro.ID_Estudiante !== est.ID_Estudiante) {
        console.error(`ERROR: Moodle_User_Id ${moodleId} ya esta asignado al estudiante ${otro.ID_Estudiante}.`);
        process.exitCode = 3;
        return;
    }
    if (est.Moodle_User_Id === moodleId) {
        console.log(`Sin cambios: el estudiante ${est.ID_Estudiante} ya tiene Moodle_User_Id=${moodleId}.`);
        return;
    }
    if (est.Moodle_User_Id !== null) {
        console.log(`AVISO: el estudiante ${est.ID_Estudiante} tenia Moodle_User_Id=${est.Moodle_User_Id}; se reemplaza.`);
    }
    console.log(`${dry ? '[dry] ' : ''}asignar Moodle_User_Id=${moodleId} al estudiante ${est.ID_Estudiante}`);
    if (!dry) await prisma.estudiante.update({ where: { ID_Estudiante: est.ID_Estudiante }, data: { Moodle_User_Id: moodleId } });
}

main()
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
