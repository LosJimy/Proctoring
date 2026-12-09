/**
 * Fase 1: crea de forma idempotente las categorias nuevas (contrato H) con su Regla_Puntaje
 * y las agrega a Categorias_Activas de las Prueba existentes. No modifica categorias existentes.
 * Uso: pnpm --filter @proctoring/api db:categorias [--dry]
 */
import 'dotenv/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { CATEGORIAS_EXISTENTES, CATEGORIAS_NUEVAS } from '../src/lib/categoriasBase.js';

const dry = process.argv.includes('--dry');
const prisma = new PrismaClient();

async function aplicar(db: Prisma.TransactionClient | PrismaClient) {
    // 1) Categorias existentes: solo avisar si difieren del contrato.
    for (const ref of CATEGORIAS_EXISTENTES) {
        const cats = await db.categoria_Incidente.findMany({
            where: { Nombre_Categoria: ref.nombre },
            include: { reglas: true },
        });
        if (cats.length === 0) {
            console.log(`AVISO: falta la categoria existente '${ref.nombre}' (no se crea).`);
            continue;
        }
        const r = cats[0]!.reglas[0];
        if (!r || r.Puntaje !== ref.puntaje || r.Puntaje_Tope !== ref.tope) {
            console.log(`AVISO: '${ref.nombre}' difiere del contrato (BD: puntaje=${r?.Puntaje}, tope=${r?.Puntaje_Tope}; contrato: ${ref.puntaje}/${ref.tope}). No se modifica.`);
        }
    }

    // 2) Categorias nuevas.
    let creadas = 0;
    let reglasCreadas = 0;
    for (const cat of CATEGORIAS_NUEVAS) {
        const encontradas = await db.categoria_Incidente.findMany({
            where: { Nombre_Categoria: cat.nombre },
            include: { reglas: true },
        });
        if (encontradas.length > 1) {
            console.log(`AVISO: hay ${encontradas.length} categorias llamadas '${cat.nombre}'; se usa la primera.`);
        }
        const existente = encontradas[0];
        if (!existente) {
            creadas++;
            console.log(`${dry ? '[dry] ' : ''}crear categoria '${cat.nombre}' (puntaje ${cat.puntaje}, tope ${cat.tope})`);
            if (!dry) {
                await db.categoria_Incidente.create({
                    data: {
                        Nombre_Categoria: cat.nombre,
                        Descripcion: cat.descripcion,
                        reglas: { create: { Puntaje: cat.puntaje, Puntaje_Tope: cat.tope, Minimo: 1, Maximo: cat.tope } },
                    },
                });
            }
        } else if (existente.reglas.length === 0) {
            reglasCreadas++;
            console.log(`${dry ? '[dry] ' : ''}crear regla faltante de '${cat.nombre}'`);
            if (!dry) {
                await db.regla_Puntaje.create({
                    data: { ID_Categoria: existente.ID_Categoria, Puntaje: cat.puntaje, Puntaje_Tope: cat.tope, Minimo: 1, Maximo: cat.tope },
                });
            }
        } else {
            const r = existente.reglas[0]!;
            if (r.Puntaje !== cat.puntaje || r.Puntaje_Tope !== cat.tope) {
                console.log(`AVISO: '${cat.nombre}' ya existe con valores distintos (BD ${r.Puntaje}/${r.Puntaje_Tope}; contrato ${cat.puntaje}/${cat.tope}). No se modifica.`);
            }
        }
    }

    // 3) Categorias_Activas de las pruebas.
    const nombresNuevos = CATEGORIAS_NUEVAS.map((c) => c.nombre);
    const pruebas = await db.prueba.findMany({ select: { ID_Prueba: true, Categorias_Activas: true } });
    let pruebasActualizadas = 0;
    for (const p of pruebas) {
        let lista: unknown;
        try {
            lista = JSON.parse(p.Categorias_Activas);
        } catch {
            lista = null;
        }
        if (!Array.isArray(lista)) {
            console.log(`AVISO: Prueba ${p.ID_Prueba} tiene Categorias_Activas invalido; se omite.`);
            continue;
        }
        const faltan = nombresNuevos.filter((n) => !lista.includes(n));
        if (faltan.length === 0) continue;
        pruebasActualizadas++;
        if (!dry) {
            await db.prueba.update({
                where: { ID_Prueba: p.ID_Prueba },
                data: { Categorias_Activas: JSON.stringify([...lista, ...faltan]) },
            });
        }
    }

    console.log(`${dry ? '[dry] ' : ''}Resumen: categorias nuevas=${creadas}, reglas creadas=${reglasCreadas}, pruebas actualizadas=${pruebasActualizadas} de ${pruebas.length}`);
}

async function main() {
    if (dry) {
        await aplicar(prisma);
    } else {
        await prisma.$transaction((tx) => aplicar(tx), { timeout: 30000 });
    }
}

main()
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
