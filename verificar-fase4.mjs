#!/usr/bin/env node
// FASE 4: verificacion de consentimiento, preflight y chunk.
// Uso:
//   ICRF_TEST_TOKEN=<Token_Acceso> node verificar-fase4.mjs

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

async function post(ruta, cuerpo, token = TOKEN) {
    const res = await fetch(`${BASE}${ruta}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(cuerpo ?? {}),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}

// 1. Consentimiento sin textohash -> 400.
{
    const r = await post('/api/sesiones/consentimiento', { aceptado: true });
    registrar('consentimiento sin textohash', r.status === 400, `status ${r.status}`);
}

// 2. Consentimiento aceptado -> 200.
{
    const hash = crypto.randomUUID().replace(/-/g, '').repeat(2).slice(0, 64);
    const r = await post('/api/sesiones/consentimiento', { aceptado: true, textohash: hash });
    registrar('consentimiento aceptado', r.status === 200, `status ${r.status}`);
}

// 3. Preflight invalido -> 422.
{
    const r = await post('/api/sesiones/preflight', {
        dispositivos: {
            camaras: [], microfonos: [], elegida: {},
            pantalla: { displaysurface: 'monitor', extendida: true },
            rostrook: true, audiook: true,
        },
    });
    registrar('preflight invalido', r.status === 422, `status ${r.status}`);
}

// 4. Preflight valido -> 200.
{
    const r = await post('/api/sesiones/preflight', {
        dispositivos: {
            camaras: [{ id: 'a', etiqueta: 'Cam' }],
            microfonos: [{ id: 'b', etiqueta: 'Mic' }],
            elegida: { camaraid: 'a', microfonoid: 'b' },
            pantalla: { displaysurface: 'monitor', extendida: false },
            rostrook: true, audiook: true,
        },
    });
    registrar('preflight valido', r.status === 200, `status ${r.status}`);
}

// 5. Iniciar -> 200.
{
    const r = await post('/api/sesiones/iniciar');
    registrar('iniciar', r.status === 200, `status ${r.status}`);
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);
