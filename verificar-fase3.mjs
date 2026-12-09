#!/usr/bin/env node
// FASE 3: verificacion de acceso, reanudacion, consentimiento,
// preflight, iniciar, heartbeat y finalizar.
// Uso:
//   ICRF_TEST_TOKEN=<Token_Acceso> node verificar-fase3.mjs
// Requiere el backend corriendo en http://localhost:3000.

const BASE = process.env.ICRF_BASE_URL || 'http://localhost:3000';
const TOKEN = process.env.ICRF_TEST_TOKEN;

if (!TOKEN) {
    console.error('FALTA ICRF_TEST_TOKEN (Token_Acceso de una sesion PENDING).');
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
    registrar('consentimiento sin textohash', r.status === 400 && r.body.error === 'DATOS_INVALIDOS', `status ${r.status}`);
}

// 2. Consentimiento aceptado con textohash -> 200.
const hash = crypto.randomUUID().replace(/-/g, '').repeat(2).slice(0, 64);
{
    const r = await post('/api/sesiones/consentimiento', { aceptado: true, textohash: hash });
    registrar('consentimiento aceptado', r.status === 200, `status ${r.status}`);
}

// 3. Preflight invalido (extendida true) -> 422.
{
    const r = await post('/api/sesiones/preflight', {
        dispositivos: {
            camaras: [], microfonos: [], elegida: {},
            pantalla: { displaysurface: 'monitor', extendida: true },
            rostrook: true, audiook: true,
        },
    });
    registrar('preflight invalido', r.status === 422 && r.body.error === 'PREFLIGHT_INCOMPLETO', `status ${r.status}`);
}

// 4. Preflight valido -> 200.
{
    const r = await post('/api/sesiones/preflight', {
        dispositivos: {
            camaras: [{ id: 'abc', etiqueta: 'Integrated Camera' }],
            microfonos: [{ id: 'def', etiqueta: 'Default' }],
            elegida: { camaraid: 'abc', microfonoid: 'def' },
            pantalla: { displaysurface: 'monitor', extendida: false },
            rostrook: true, audiook: true,
        },
    });
    registrar('preflight valido', r.status === 200 && r.body.ok === true, `status ${r.status}`);
}

// 5. Iniciar -> 200.
{
    const r = await post('/api/sesiones/iniciar');
    registrar('iniciar', r.status === 200 && r.body.Estado === 'INICIADA', `status ${r.status}`);
}

// 6. Iniciar idempotente -> 200 (no 409).
{
    const r = await post('/api/sesiones/iniciar');
    registrar('iniciar idempotente', r.status === 200, `status ${r.status}`);
}

// 7. Heartbeat -> 200.
{
    const r = await post('/api/sesiones/heartbeat', {
        streams: { camara: 'ok', pantalla: 'ok', microfono: 'ok' },
    });
    registrar('heartbeat', r.status === 200 && r.body.ok === true, `status ${r.status}`);
}

// 8. Finalizar -> 200 y sin Puntaje_Total ni Nivel_Riesgo.
{
    const r = await post('/api/sesiones/finalizar');
    const sinPuntaje = !('Puntaje_Total' in r.body) && !('Nivel_Riesgo' in r.body);
    registrar('finalizar reducido', r.status === 200 && sinPuntaje, `status ${r.status}`);
}

// 9. Token rotado / sesion finalizada -> 409 en heartbeat.
{
    const r = await post('/api/sesiones/heartbeat');
    registrar('sesion finalizada', r.status === 409 && r.body.error === 'SESION_FINALIZADA', `status ${r.status}`);
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);
