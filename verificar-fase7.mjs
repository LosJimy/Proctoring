#!/usr/bin/env node
// FASE 7: verificacion de rutas de servicio y panel por cmid.
// Uso:
//   $env:ICRF_SERVICE_KEY="..." ; $env:ICRF_TEST_MOODLE_ID="2" ; $env:ICRF_TEST_CMID="2" ; node verificar-fase7.mjs

const BASE = process.env.ICRF_BASE_URL || 'http://localhost:3000';
const KEY = process.env.ICRF_SERVICE_KEY;
const MOODLE_ID = process.env.ICRF_TEST_MOODLE_ID;
const CMID = process.env.ICRF_TEST_CMID;

if (!KEY || !MOODLE_ID || !CMID) {
    console.error('FALTAN ICRF_SERVICE_KEY / ICRF_TEST_MOODLE_ID / ICRF_TEST_CMID.');
    process.exit(1);
}

const resultados = [];
function registrar(nombre, ok, detalle = '') {
    resultados.push({ nombre, ok, detalle });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${nombre}${detalle ? ' - ' + detalle : ''}`);
}

async function post(ruta, cuerpo, headers = {}) {
    const res = await fetch(`${BASE}${ruta}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-ICRF-Service-Key': KEY,
            'X-ICRF-Moodle-User-Id': MOODLE_ID,
            ...headers,
        },
        body: JSON.stringify(cuerpo),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}

// 1. Sin clave -> 401.
{
    const res = await fetch(`${BASE}/api/servicio/preflight-verificar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moodleuserid: MOODLE_ID, cmid: CMID, idsesion: 1 }),
    });
    registrar('sin clave', res.status === 401, `status ${res.status}`);
}

// 2. Clave incorrecta -> 401.
{
    const r = await post('/api/servicio/preflight-verificar',
        { moodleuserid: MOODLE_ID, cmid: CMID, idsesion: 1 },
        { 'X-ICRF-Service-Key': 'clave-falsa-de-32-caracteres-minimo' });
    registrar('clave incorrecta', r.status === 401, `status ${r.status}`);
}

// 3. Con Origin -> 401.
{
    const r = await post('/api/servicio/preflight-verificar',
        { moodleuserid: MOODLE_ID, cmid: CMID, idsesion: 1 },
        { Origin: 'http://localhost:5173' });
    registrar('con Origin', r.status === 401, `status ${r.status}`);
}

// 4. Panel por cmid -> 200 (lista).
{
    const res = await fetch(`${BASE}/api/panel/cuestionarios/${CMID}/sesiones`, {
        headers: {
            'X-ICRF-Service-Key': KEY,
            'X-ICRF-Moodle-User-Id': MOODLE_ID,
        },
    });
    registrar('panel por cmid', res.status === 200, `status ${res.status}`);
}

// 5. intento-cerrar idempotente -> 200 o 404 (segun datos).
{
    const r = await post('/api/servicio/intento-cerrar',
        { moodleuserid: MOODLE_ID, cmid: CMID, attempt: 1 });
    registrar('intento-cerrar', r.status === 200 || r.status === 404, `status ${r.status}`);
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);
