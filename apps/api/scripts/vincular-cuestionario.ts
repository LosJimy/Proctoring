/**
 * Fase 1: crea o actualiza el vinculo Prueba_Cuestionario (cmid de Moodle -> ID_Prueba). Idempotente.
 * Uso: pnpm --filter @proctoring/api vincular:cuestionario --cmid <N> --prueba <ID_Prueba> [--dry]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { PrismaClient } from '@prisma/client';

const USO = 'Uso: vincular:cuestionario --cmid <N> --prueba <ID_Prueba> [--dry]';
const argv = process.argv.slice(2).filter((a) => a !== '--');

let values: { cmid?: string; prueba?: string; dry?: boolean };
try {
    ({ values } = parseArgs({
        args: argv,
        options: { cmid: { type: 'string' }, prueba: { type: 'string' }, dry: { type: 'boolean', default: false } },
        strict: true,
    }));
} catch (e) {
    console.error(String(e instanceof Error ? e.message : e), '\n' + USO);
    process.exit(1);
}

const cmid = Number(values.cmid);
const idPrueba = Number(values.prueba);
if (!Number.isInteger(cmid) || cmid <= 0 || !Number.isInteger(idPrueba) || idPrueba <= 0) {
    console.error(USO);
    process.exit(1);
}
const dry = Boolean(values.dry);

const prisma = new PrismaClient();

async function main() {
    const prueba = await prisma.prueba.findUnique({ where: { ID_Prueba: idPrueba }, select: { ID_Prueba: true, Nombre_Prueba: true } });
    if (!prueba) {
        console.error(`ERROR: no existe la Prueba ${idPrueba}.`);
        process.exitCode = 2;
        return;
    }
    const existente = await prisma.prueba_Cuestionario.findUnique({ where: { Moodle_Cmid: cmid } });

    if (!existente) {
        console.log(`${dry ? '[dry] ' : ''}crear vinculo cmid=${cmid} -> Prueba ${idPrueba} (${prueba.Nombre_Prueba})`);
        if (!dry) await prisma.prueba_Cuestionario.create({ data: { Moodle_Cmid: cmid, ID_Prueba: idPrueba, Activo: true } });
    } else if (existente.ID_Prueba === idPrueba && existente.Activo) {
        console.log(`Sin cambios: cmid=${cmid} ya apunta a la Prueba ${idPrueba} y esta activo.`);
    } else {
        console.log(`${dry ? '[dry] ' : ''}actualizar vinculo cmid=${cmid}: Prueba ${existente.ID_Prueba} -> ${idPrueba}, Activo ${existente.Activo} -> true`);
        if (!dry) await prisma.prueba_Cuestionario.update({ where: { Moodle_Cmid: cmid }, data: { ID_Prueba: idPrueba, Activo: true } });
    }
}

main()
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
