#!/usr/bin/env node
// FASE 8: integracion end-to-end con token firmado de prueba.
// Uso:
//   $env:ICRF_TOKEN_SECRET="..." ; $env:ICRF_SERVICE_KEY="..." ;
//   $env:ICRF_TEST_MOODLE_ID="2" ; $env:ICRF_TEST_CMID="2" ;
//   node apps/api/scripts/integracion-fase8.mjs

import crypto from 'node:crypto';

const BASE = process.env.ICRF_BASE_URL || 'http://localhost:3000';
const TOKEN_SECRET = process.env.ICRF_TOKEN_SECRET;
const SERVICE_KEY = process.env.ICRF_SERVICE_KEY;
const MOODLE_ID = process.env.ICRF_TEST_MOODLE_ID;
const CMID = process.env.ICRF_TEST_CMID;

if (!TOKEN_SECRET || !SERVICE_KEY || !MOODLE_ID || !CMID) {
    console.error('FALTAN variables: ICRF_TOKEN_SECRET, ICRF_SERVICE_KEY, ICRF_TEST_MOODLE_ID, ICRF_TEST_CMID.');
    process.exit(1);
}

function b64url(buf) {
    return Buffer.from(buf).toString('base64url');
}

function firmar(payload) {
    const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const cuerpo = b64url(JSON.stringify(payload));
    const firma = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${cuerpo}`).digest('base64url');
    return `${header}.${cuerpo}.${firma}`;
}

const ahora = Math.floor(Date.now() / 1000);
const token = firmar({
    iss: 'icrf-moodle',
    aud: 'icrf-proctoring-student',
    sub: String(MOODLE_ID),
    iat: ahora,
    nbf: ahora,
    exp: ahora + 600,
    jti: crypto.randomUUID(),
    cmid: Number(CMID),
    fase: 'preflight',
    attempt: null, ts: null, lim: null, limsrc: null,
});

const resultados = [];
function registrar(nombre, ok, detalle = '') {
    resultados.push({ nombre, ok, detalle });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${nombre}${detalle ? ' - ' + detalle : ''}`);
}

async function post(ruta, cuerpo, headers = {}) {
    const res = await fetch(`${BASE}${ruta}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(cuerpo),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}

// 1. Acceso con token firmado -> 201.
let tokenAcceso = null;
{
    const r = await post('/api/sesiones/acceso', { token });
    const ok = (r.status === 201 || r.status === 200);
    registrar('acceso con token firmado', ok, `status ${r.status}`);
    if (ok) tokenAcceso = r.body.Token_Acceso;
}

if (!tokenAcceso) {
    console.log('\nNo se pudo continuar sin Token_Acceso.');
    process.exit(1);
}

// 2. Consentimiento.
{
    const hash = crypto.randomUUID().replace(/-/g, '').repeat(2).slice(0, 64);
    const r = await post('/api/sesiones/consentimiento',
        { aceptado: true, textohash: hash },
        { Authorization: `Bearer ${tokenAcceso}` });
    registrar('consentimiento', r.status === 200, `status ${r.status}`);
}

// 3. Preflight.
{
    const r = await post('/api/sesiones/preflight',
        {
            dispositivos: {
                camaras: [{ id: 'a', etiqueta: 'Cam' }],
                microfonos: [{ id: 'b', etiqueta: 'Mic' }],
                elegida: { camaraid: 'a', microfonoid: 'b' },
                pantalla: { displaysurface: 'monitor', extendida: false },
                rostrook: true, audiook: true,
            },
        },
        { Authorization: `Bearer ${tokenAcceso}` });
    registrar('preflight', r.status === 200, `status ${r.status}`);
}

// 4. Iniciar.
{
    const r = await post('/api/sesiones/iniciar', {},
        { Authorization: `Bearer ${tokenAcceso}` });
    registrar('iniciar', r.status === 200, `status ${r.status}`);
}

// 5. Panel por cmid (servidor a servidor).
{
    const res = await fetch(`${BASE}/api/panel/cuestionarios/${CMID}/sesiones`, {
        headers: {
            'X-ICRF-Service-Key': SERVICE_KEY,
            'X-ICRF-Moodle-User-Id': MOODLE_ID,
        },
    });
    registrar('panel por cmid', res.status === 200, `status ${res.status}`);
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);
