#!/usr/bin/env python3
"""FASE 1 - cambios de codigo/esquema (NO VERIFICADO en ejecucion real contra tu BD).
Uso:  python3 aplicar_fase1.py <raiz del repo> [--check]
Hace: edita apps/api/prisma/schema.prisma, apps/api/src/prisma/seed.ts, apps/api/package.json, README2.md
      y crea apps/api/src/lib/categoriasBase.ts + apps/api/scripts/{sembrar-categorias,vincular-cuestionario,vincular-estudiante}.ts
No toca la base de datos. Atomico: si algo no coincide, no escribe nada. Respeta CRLF/LF y el salto final de cada archivo.
"""
import sys, os, re
raiz = sys.argv[1]; check = '--check' in sys.argv
errores = []; salidas = {}   # ruta relativa -> (texto LF, crlf, eof_nl)

def ruta(p): return os.path.join(raiz, *p.split('/'))
def leer(p):
    raw = open(ruta(p), 'rb').read().decode('utf-8')
    return raw.replace('\r\n', '\n'), ('\r\n' in raw), raw.endswith('\n')
def volcar(t, crlf, nl):
    t = t.rstrip('\n') + ('\n' if nl else '')
    return t.replace('\n', '\r\n') if crlf else t

def sub1(t, f, pat, rep, flags=re.M):
    n = len(re.findall(pat, t, flags))
    if n != 1:
        errores.append(f"{f}: patron {pat[:60]!r} coincide {n} veces (esperado 1)")
        return t
    return re.sub(pat, rep, t, count=1, flags=flags)

def modelo(t, f, nombre, fn):
    m = re.search(r'^model\s+' + nombre + r'\s*\{\n.*?^\}', t, re.S | re.M)
    if not m:
        errores.append(f"{f}: no encuentro model {nombre}"); return t
    return t[:m.start()] + fn(m.group(0)) + t[m.end():]

def antes_de_cierre(b, extra):  # inserta lineas antes de la llave final del modelo
    return b[:-1].rstrip('\n') + '\n\n' + extra + '\n}'

# ------------------------------------------------ schema.prisma
f = 'apps/api/prisma/schema.prisma'
t, crlf, nl = leer(f)
if 'Prueba_Cuestionario' in t:
    errores.append(f"{f}: ya contiene Prueba_Cuestionario (Fase 1 ya aplicada?)")
else:
    def est(b):
        return sub1(b, f + ':Estudiante', r'^(\s*Consentimiento_Fecha\s+DateTime\?\s*)$',
                    r'\1\n  Moodle_User_Id      Int?      @unique')
    t = modelo(t, f, 'Estudiante', est)

    def pru(b):
        return sub1(b, f + ':Prueba', r'^(\s*sesiones\s+Sesion_Examen\[\]\s*)$',
                    r'\1\n  cuestionarios Prueba_Cuestionario[]')
    t = modelo(t, f, 'Prueba', pru)
    nuevo = '''
model Prueba_Cuestionario {
  ID_Prueba_Cuestionario Int      @id @default(autoincrement())
  Moodle_Cmid            Int      @unique
  ID_Prueba              Int
  Activo                 Boolean  @default(true)
  Creado_En              DateTime @default(now())

  prueba Prueba @relation(fields: [ID_Prueba], references: [ID_Prueba], onDelete: Cascade)

  @@index([ID_Prueba])
}
'''
    m = re.search(r'^model\s+Prueba\s*\{\n.*?^\}\n', t, re.S | re.M)
    if m: t = t[:m.end()] + nuevo + t[m.end():]

    def ses(b):
        b = sub1(b, f + ':Sesion', r'^(\s*Puntaje_Total\s+)Int(\s+@default\(0\)\s*)$', r'\1Float\2')
        b = sub1(b, f + ':Sesion', r'^(\s*ID_Estudiante\s+Int\s*)$', r'''\1
  // --- Fase 1: vinculo con Moodle, consentimiento y prueba previa (todo nulo) ---
  Moodle_User_Id            Int?
  Moodle_Cmid               Int?
  Moodle_Attempt_Id         Int?
  Hora_Limite               DateTime?
  Hora_Limite_Origen        String?
  Ultimo_Heartbeat          DateTime?
  Consentimiento_Fecha      DateTime?
  Consentimiento_Texto_Hash String?
  Dispositivos              String?   // JSON como texto
  Preflight_OK_En           DateTime?''')
        return antes_de_cierre(b, '  @@unique([ID_Prueba, Moodle_Attempt_Id])\n  @@index([Estado, Token_Expira])\n  @@index([Moodle_Cmid, Moodle_User_Id])')
    t = modelo(t, f, 'Sesion_Examen', ses)

    def inc(b):
        b = sub1(b, f + ':Incidente', r'^(\s*Clave_Cliente\s+String)\s+@unique\s*$', r'\1')
        return antes_de_cierre(b, '  @@unique([ID_Sesion, Clave_Cliente])')
    t = modelo(t, f, 'Incidente', inc)

    def aud(b):
        b = sub1(b, f + ':Auditoria', r'^(\s*ID_Usuario\s+)Int(\s*)$', r'\1Int?\n  Moodle_User_Id Int?')
        b = sub1(b, f + ':Auditoria', r'^(\s*usuario\s+)Usuario(\s+@relation)', r'\1Usuario?\2')
        return b
    t = modelo(t, f, 'AuditoriaAcceso', aud)
salidas[f] = (t, crlf, nl)

# ------------------------------------------------ seed.ts
f = 'apps/api/src/prisma/seed.ts'
t, crlf, nl = leer(f)
if 'CATEGORIAS_NUEVAS' in t:
    errores.append(f"{f}: ya usa CATEGORIAS_NUEVAS")
else:
    t = sub1(t, f, r"^(import bcrypt from 'bcryptjs';)\s*$", r"\1\nimport { CATEGORIAS_NUEVAS } from '../lib/categoriasBase.js';")
    t = sub1(t, f, r"^(        \},\n)(    \];\n\n    for \(const cat of categorias\) \{)",
             r"\1        // Fase 1 (contrato H): categorias nuevas del navegador\n        ...CATEGORIAS_NUEVAS,\n\2")
salidas[f] = (t, crlf, nl)

# ------------------------------------------------ package.json
f = 'apps/api/package.json'
t, crlf, nl = leer(f)
if 'sembrar-categorias' in t:
    errores.append(f"{f}: ya tiene los scripts de Fase 1")
else:
    t = sub1(t, f, r'^(\s*)("db:seed":\s*"tsx src/prisma/seed\.ts")\s*$',
             r'\1\2,\n\1"db:categorias": "tsx scripts/sembrar-categorias.ts",\n\1"vincular:cuestionario": "tsx scripts/vincular-cuestionario.ts",\n\1"vincular:estudiante": "tsx scripts/vincular-estudiante.ts"')
salidas[f] = (t, crlf, nl)

# ------------------------------------------------ README2.md (se agrega al final)
f = 'README2.md'
t, crlf, nl = leer(f)
if 'Scripts de Fase 1' in t:
    errores.append(f"{f}: ya tiene la seccion de Fase 1")
else:
    t = t.rstrip('\n') + '''

## Scripts de Fase 1 (vinculo con Moodle)

Todos son idempotentes y aceptan `--dry` (muestran lo que harian sin escribir). Se ejecutan desde la raiz del repo.
Leen `DATABASE_URL` de `apps/api/.env`.

- `pnpm --filter @proctoring/api db:categorias [--dry]`: crea las 7 categorias nuevas (contrato H) con su `Regla_Puntaje`
  y las agrega a `Categorias_Activas` de todas las `Prueba`. No modifica categorias existentes (solo avisa si difieren).
- `pnpm --filter @proctoring/api vincular:cuestionario --cmid <N> --prueba <ID_Prueba> [--dry]`: crea o actualiza el vinculo
  `Prueba_Cuestionario` (un `cmid` apunta a una sola prueba; una prueba puede tener varios `cmid`).
- `pnpm --filter @proctoring/api vincular:estudiante --moodle-id <N> --token <Token_Moodle> [--dry]`: asigna
  `Estudiante.Moodle_User_Id` a un estudiante existente (se busca por `Token_Moodle`).

ADVERTENCIA: `db:seed` BORRA sesiones, incidentes, pruebas y estudiantes antes de sembrar. No usarlo en una base con datos reales.
'''
salidas[f] = (t, crlf, nl)

# ------------------------------------------------ archivos nuevos
_, crlf_ref, _ = leer('apps/api/prisma/schema.prisma')
NUEVOS = {}
NUEVOS['apps/api/src/lib/categoriasBase.ts'] = r'''/**
 * Categorias de incidente del contrato (seccion H). Valores provisionales definidos por el usuario:
 * no cambiarlos sin su aprobacion. Las usan seed.ts y scripts/sembrar-categorias.ts.
 */
export interface CategoriaBase {
    nombre: string;
    descripcion: string;
    puntaje: number;
    tope: number;
}

/** Ya existen en la base (seed original). Solo se usan para avisar si la BD difiere del contrato. */
export const CATEGORIAS_EXISTENTES: CategoriaBase[] = [
    { nombre: 'Microfono', descripcion: '', puntaje: 1, tope: 10 },
    { nombre: 'Camara', descripcion: '', puntaje: 2, tope: 20 },
    { nombre: 'Combinacion de teclas prohibidas', descripcion: '', puntaje: 3, tope: 30 },
    { nombre: 'Cambio de ventana', descripcion: '', puntaje: 14, tope: 56 },
];

/** Nuevas (Fase 1). */
export const CATEGORIAS_NUEVAS: CategoriaBase[] = [
    { nombre: 'Sin rostro', descripcion: 'No se detecta ningun rostro frente a la camara', puntaje: 2, tope: 20 },
    { nombre: 'Varios rostros', descripcion: 'Se detecta mas de un rostro frente a la camara', puntaje: 3, tope: 30 },
    { nombre: 'Rostro fuera del marco', descripcion: 'El rostro se desvia del encuadre de la camara', puntaje: 1, tope: 10 },
    { nombre: 'Salida de pantalla completa', descripcion: 'El estudiante salio del modo pantalla completa', puntaje: 3, tope: 30 },
    { nombre: 'Varias pantallas', descripcion: 'Se detectan varias pantallas conectadas', puntaje: 3, tope: 30 },
    { nombre: 'Camara desconectada', descripcion: 'La camara se desconecto durante la prueba', puntaje: 2, tope: 20 },
    { nombre: 'Camara virtual sospechosa', descripcion: 'La camara tiene una etiqueta de camara virtual', puntaje: 1, tope: 10 },
];
'''
NUEVOS['apps/api/scripts/sembrar-categorias.ts'] = r'''/**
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
'''
NUEVOS['apps/api/scripts/vincular-cuestionario.ts'] = r'''/**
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
'''
NUEVOS['apps/api/scripts/vincular-estudiante.ts'] = r'''/**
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
'''
for p, cuerpo in NUEVOS.items():
    if os.path.exists(ruta(p)):
        errores.append(f"{p}: ya existe")
    salidas[p] = (cuerpo, crlf_ref, True)

# ------------------------------------------------ escribir
if errores:
    print("NO SE ESCRIBIO NADA. Problemas:")
    for e in errores: print(" -", e)
    sys.exit(1)
for p, (t, c, n) in salidas.items():
    print(('[check] ' if check else '[ok]    ') + p + ('  (CRLF)' if c else '  (LF)'))
    if not check:
        os.makedirs(os.path.dirname(ruta(p)), exist_ok=True)
        open(ruta(p), 'wb').write(volcar(t, c, n).encode('utf-8'))
print('Todo coincide (sin escribir).' if check else 'Listo. No se toco la base de datos.')
