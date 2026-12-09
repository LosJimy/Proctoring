#!/usr/bin/env node
// FASE 6: verificacion del vigilante de estados.
// Requisitos:
//   - Backend con ICRF_HEARTBEAT_TOLERANCIA_SEG=5 y ICRF_CRON_INTERVALO_SEG=2
//   - ICRF_TEST_TOKEN=<Token_Acceso de una sesion INICIADA>

import { execSync } from 'node:child_process';

const BASE = process.env.ICRF_BASE_URL || 'http://localhost:3000';
const TOKEN = process.env.ICRF_TEST_TOKEN;

if (!TOKEN) {
    console.error('FALTA ICRF_TEST_TOKEN.');
    process.exit(1);
}

const resultados = [];
function registrar(nombre, ok, detalle = '') {
    resultados.push({ nombre, ok, detalle });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${nombre}${detalle ? ' - ' + detalle : ''}`);
}

async function post(ruta, cuerpo) {
    const res = await fetch(`${BASE}${ruta}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${TOKEN}`,
        },
        body: JSON.stringify(cuerpo ?? {}),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}

function estadoEnBase() {
    const sql = `SELECT "Estado" FROM "Sesion_Examen" WHERE "Token_Acceso" = '${TOKEN}' LIMIT 1;`;
    const out = execSync(
        'docker exec -i proctoring-postgres psql -U proctoring -d proctoring -t -A -c ' +
        JSON.stringify(sql),
        { encoding: 'utf8' }
    );
    return out.trim();
}

// 1. Heartbeat inicial -> INICIADA.
{
    const r = await post('/api/sesiones/heartbeat');
    registrar('heartbeat inicial', r.status === 200 && r.body.Estado === 'INICIADA', `status ${r.status}`);
}

// 2. Esperar tolerancia (5s) + margen del cron (2s) = 7s.
await new Promise((r) => setTimeout(r, 7000));

// 3. Consultar estado en la base -> DEGRADADA.
{
    const estado = estadoEnBase();
    registrar('degradada por latido vencido', estado === 'DEGRADADA', `estado=${estado}`);
}

// 4. Heartbeat -> vuelve a INICIADA.
{
    const r = await post('/api/sesiones/heartbeat');
    registrar('restaurada a iniciada', r.status === 200 && r.body.Estado === 'INICIADA', `status ${r.status}`);
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);