import { prisma } from "./prisma.js";
import type { Prisma } from "@prisma/client";
import type { Nivel_Riesgo } from "@prisma/client";

/**
 * Umbrales de riesgo, en % del maximo posible de la prueba.
 */
export const UMBRAL_MEDIO = 25;
export const UMBRAL_ALTO = 60;
export const UMBRAL_CRITICO = 85;

export function calcularNivel(porcentaje: number): Nivel_Riesgo {
    if (porcentaje >= UMBRAL_CRITICO) return 'CRITICO';
    if (porcentaje >= UMBRAL_ALTO) return 'ALTO';
    if (porcentaje >= UMBRAL_MEDIO) return 'MEDIO';
    return 'BAJO';
}

// Devuelve las reglas de puntaje activas para una prueba
export async function reglasPuntaje(idPrueba: number, cliente: Prisma.TransactionClient = prisma) {
    return await cliente.categoria_Incidente.findMany({
        where: { Activo: true },
        include: { reglas: { where: { Activo: true } } },
    });
}

export interface CategoriaActiva {
    ID_Categoria: number;
    Nombre_Categoria: string;
    Puntaje: number;
    Puntaje_Tope: number;
    Minimo: number;
    Maximo: number;
}

/**
 * Categorias habilitadas para una prueba
 * cada una con su regla de puntaje
 */
export async function categoriasActivas(idPrueba: number, cliente: Prisma.TransactionClient = prisma): Promise<CategoriaActiva[]> {
    const prueba = await cliente.prueba.findUnique({
        where: { ID_Prueba: idPrueba },
        select: { Categorias_Activas: true },
    });

    let nombres: string[] = [];
    try {
        nombres = JSON.parse(prueba?.Categorias_Activas || '[]');
    } catch {
        nombres = [];
    }

    const categorias = await cliente.categoria_Incidente.findMany({
        where: { Nombre_Categoria: { in: nombres }, Activo: true },
        include: { reglas: { where: { Activo: true } } },
    });

    return categorias.map((c) => {
        const regla = c.reglas[0];
        return {
            ID_Categoria: c.ID_Categoria,
            Nombre_Categoria: c.Nombre_Categoria,
            Puntaje: regla?.Puntaje ?? 0,
            Puntaje_Tope: regla?.Puntaje_Tope ?? 0,
            Minimo: regla?.Minimo ?? 1,
            Maximo: regla?.Maximo ?? 50,
        };
    });
}

/**
 * Aporte de un incidente nuevo al puntaje de su categoria.
 * - n = cuantos incidentes lleva la categoria
 * - solo cuentan a partir del minimo
 * - hasta maximo ocurrencias
 * - maximo absoluto por categoria (Puntaje_Tope)
 * - el aporte es la diferencia contra lo ya sumado
 */
export async function calcularAporte(
    idSesion: number,
    idCategoria: number,
    categorias: CategoriaActiva[],
    cliente: Prisma.TransactionClient = prisma
): Promise<{
    ok: boolean;
    codigo?: string;
    aporte: number;
    categoria?: CategoriaActiva
}> {
    const categoria = await cliente.categoria_Incidente.findUnique({
        where: { ID_Categoria: idCategoria },
        include: { reglas: { where: { Activo: true } } },
    });
    if (!categoria) return { ok: false, codigo: 'CATEGORIA_NO_ACTIVA', aporte: 0 };

    const regla = categoria.reglas[0];
    if (!regla) return { ok: false, codigo: 'CATEGORIA_NO_ACTIVA', aporte: 0 };

    // La categoria debe estar activa en la prueba.
    const activa = categorias.some((c) => c.ID_Categoria === idCategoria);
    if (!activa) return { ok: false, codigo: 'CATEGORIA_NO_ACTIVA', aporte: 0 };

    const { Minimo, Maximo, Puntaje, Puntaje_Tope } = regla;

    const stats = await cliente.incidente.aggregate({
        _count: true,
        _sum: { Puntaje_Incidente: true },
        where: { ID_Sesion: idSesion, ID_Categoria: idCategoria },
    });

    const n = stats._count + 1;
    const sumaPrevia = stats._sum.Puntaje_Incidente ?? 0;

    const aplicables = Math.max(0, n - Minimo + 1);
    const ocurrencias = Math.min(aplicables, Maximo);
    const totalCategoria = Math.min(ocurrencias * Puntaje, Puntaje_Tope);

    return {
        ok: true,
        aporte: Math.max(0, totalCategoria - sumaPrevia),
        categoria: {
            ID_Categoria: categoria.ID_Categoria,
            Nombre_Categoria: categoria.Nombre_Categoria,
            Puntaje,
            Puntaje_Tope,
            Minimo,
            Maximo,
        },
    };
}

/**
 * Resumen de la sesion: total, maximo posible y nivel de riesgo.
 */
export async function resumenSesion(
    idSesion: number,
    idPrueba: number,
    cliente: Prisma.TransactionClient = prisma
): Promise<{
    total: number;
    maximo: number;
    porcentaje: number;
    nivel: Nivel_Riesgo
}> {
    const [totalAgg, categorias] = await Promise.all([
        cliente.incidente.aggregate({
            _sum: { Puntaje_Incidente: true },
            where: { ID_Sesion: idSesion },
        }),
        categoriasActivas(idPrueba, cliente),
    ]);

    const total = totalAgg._sum.Puntaje_Incidente ?? 0;
    const maximo = categorias.reduce((s, c) => s + c.Puntaje_Tope, 0);
    const porcentaje = maximo > 0 ? (total / maximo) * 100 : 0;

    return { total, maximo, porcentaje, nivel: calcularNivel(porcentaje) };
}
