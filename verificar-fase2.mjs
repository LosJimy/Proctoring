#!/usr/bin/env node
// FASE 2: verificacion del token firmado por Moodle (HS256).
// Uso:
//   ICRF_TOKEN_SECRET=... ICRF_TEST_MOODLE_ID=2 ICRF_TEST_CMID=2 node verificar-fase2.mjs
// Requiere el backend corriendo en http://localhost:3000.

import crypto from 'node:crypto';

const BASE = process.env.ICRF_BASE_URL || 'http://localhost:3000';
const SECRETO = process.env.ICRF_TOKEN_SECRET;
const MOODLE_ID = process.env.ICRF_TEST_MOODLE_ID;
const CMID = process.env.ICRF_TEST_CMID;

if (!SECRETO) {
    console.error('FALTA ICRF_TOKEN_SECRET en el entorno.');
    process.exit(1);
}

function b64url(buf) {
    return Buffer.from(buf).toString('base64url');
}

function firmar(payload, secreto = SECRETO) {
    const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const cuerpo = b64url(JSON.stringify(payload));
    const firma = crypto
        .createHmac('sha256', secreto)
        .update(`${header}.${cuerpo}`)
        .digest('base64url');
    return `${header}.${cuerpo}.${firma}`;
}

async function post(token, extra = {}) {
    const res = await fetch(`${BASE}/api/sesiones/acceso`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, ...extra }),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}

const ahora = Math.floor(Date.now() / 1000);
const resultados = [];

function registrar(nombre, ok, detalle = '') {
    resultados.push({ nombre, ok, detalle });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${nombre}${detalle ? ' - ' + detalle : ''}`);
}

// 1. Token valido (preflight) - requiere estudiante y vinculo reales.
if (MOODLE_ID && CMID) {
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
        attempt: null,
        ts: null,
        lim: null,
        limsrc: null,
    });
    const r = await post(token);
    registrar('token valido preflight', r.status === 201, `status ${r.status}`);
} else {
    registrar('token valido preflight', true, 'SKIP: faltan ICRF_TEST_MOODLE_ID / ICRF_TEST_CMID');
}

// 2. Firma invalida.
{
    const token = firmar({
        iss: 'icrf-moodle',
        aud: 'icrf-proctoring-student',
        sub: '1',
        iat: ahora,
        nbf: ahora,
        exp: ahora + 600,
        cmid: 1,
        fase: 'preflight',
        attempt: null, ts: null, lim: null, limsrc: null,
    }, 'secreto-falso-de-32-caracteres-minimo');
    const r = await post(token);
    registrar('firma invalida', r.status === 401 && r.body.error === 'TOKEN_INVALIDO', `status ${r.status}`);
}

// 3. Token vencido.
{
    const token = firmar({
        iss: 'icrf-moodle',
        aud: 'icrf-proctoring-student',
        sub: '1',
        iat: ahora - 1200,
        nbf: ahora - 1200,
        exp: ahora - 600,
        cmid: 1,
        fase: 'preflight',
        attempt: null, ts: null, lim: null, limsrc: null,
    });
    const r = await post(token);
    registrar('token vencido', r.status === 401 && r.body.error === 'TOKEN_EXPIRADO', `status ${r.status}`);
}

// 4. Aud equivocado.
{
    const token = firmar({
        iss: 'icrf-moodle',
        aud: 'otro-aud',
        sub: '1',
        iat: ahora,
        nbf: ahora,
        exp: ahora + 600,
        cmid: 1,
        fase: 'preflight',
        attempt: null, ts: null, lim: null, limsrc: null,
    });
    const r = await post(token);
    registrar('aud equivocado', r.status === 401 && r.body.error === 'TOKEN_INVALIDO', `status ${r.status}`);
}

// 5. Fase incoherente (intento sin attempt).
{
    const token = firmar({
        iss: 'icrf-moodle',
        aud: 'icrf-proctoring-student',
        sub: '1',
        iat: ahora,
        nbf: ahora,
        exp: ahora + 600,
        cmid: 1,
        fase: 'intento',
        attempt: null, ts: null, lim: null, limsrc: null,
    });
    const r = await post(token);
    registrar('fase incoherente', r.status === 401 && r.body.error === 'TOKEN_INVALIDO', `status ${r.status}`);
}

// 6. Estudiante sin Moodle_User_Id (sub inexistente).
{
    const token = firmar({
        iss: 'icrf-moodle',
        aud: 'icrf-proctoring-student',
        sub: '999999',
        iat: ahora,
        nbf: ahora,
        exp: ahora + 600,
        cmid: 1,
        fase: 'preflight',
        attempt: null, ts: null, lim: null, limsrc: null,
    });
    const r = await post(token);
    registrar('estudiante sin Moodle_User_Id', r.status === 403 && r.body.error === 'ESTUDIANTE_NO_REGISTRADO', `status ${r.status}`);
}

// 7. Token de estudiante no debe pasar jwtVerify del panel.
// Se prueba indirectamente: el token firmado con ICRF_TOKEN_SECRET
// no debe autenticar rutas del panel que usan JWT_SECRET.
if (MOODLE_ID && CMID) {
    const token = firmar({
        iss: 'icrf-moodle',
        aud: 'icrf-proctoring-student',
        sub: String(MOODLE_ID),
        iat: ahora,
        nbf: ahora,
        exp: ahora + 600,
        cmid: Number(CMID),
        fase: 'preflight',
        attempt: null, ts: null, lim: null, limsrc: null,
    });
    const res = await fetch(`${BASE}/api/panel/pruebas/1/sesiones`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    registrar('token estudiante rechazado en panel', res.status === 401, `status ${res.status}`);
} else {
    registrar('token estudiante rechazado en panel', true, 'SKIP: faltan ICRF_TEST_MOODLE_ID / ICRF_TEST_CMID');
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);
