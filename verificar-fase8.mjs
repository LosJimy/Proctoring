#!/usr/bin/env node
// FASE 8: verificacion de cierre (archivos y variables).
// Uso:
//   node verificar-fase8.mjs

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const resultados = [];
function registrar(nombre, ok, detalle = '') {
    resultados.push({ nombre, ok, detalle });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${nombre}${detalle ? ' - ' + detalle : ''}`);
}

// 1. .env.example existe y tiene las variables clave.
{
    const ruta = resolve('apps/api/.env.example');
    const ok = existsSync(ruta);
    registrar('.env.example existe', ok);
    if (ok) {
        const contenido = readFileSync(ruta, 'utf8');
        const variables = ['DATABASE_URL', 'JWT_SECRET', 'TOKEN_PROVEEDOR', 'ICRF_TOKEN_SECRET', 'ICRF_SERVICE_KEY', 'ICRF_PANEL_LEGACY'];
        const faltan = variables.filter((v) => !contenido.includes(v));
        registrar('variables en .env.example', faltan.length === 0, faltan.join(', '));
    }
}

// 2. README existe.
{
    const ok = existsSync(resolve('README.md'));
    registrar('README existe', ok);
}

// 3. Script de integracion existe.
{
    const ok = existsSync(resolve('apps/api/scripts/integracion-fase8.mjs'));
    registrar('script de integracion existe', ok);
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);
