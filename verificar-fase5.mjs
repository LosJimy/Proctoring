#!/usr/bin/env node
// FASE 5: verificacion de incidentes (REST + WebSocket).
// Uso:
//   ICRF_TEST_TOKEN=<Token_Acceso> ICRF_TEST_CATEGORIA=1 node verificar-fase5.mjs

const BASE = process.env.ICRF_BASE_URL || 'http://localhost:3000';
const TOKEN = process.env.ICRF_TEST_TOKEN;
const CATEGORIA = Number(process.env.ICRF_TEST_CATEGORIA || 1);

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
        body: JSON.stringify(cuerpo),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}

const clave1 = crypto.randomUUID();
const clave2 = crypto.randomUUID();

// 1. Incidente nuevo -> 201.
{
    const r = await post('/api/sesiones/incidente', {
        idCategoria: CATEGORIA,
        idEventoCliente: clave1,
        inicio: Date.now(),
        duracion: 5,
        probabilidad: 0.9,
        puntajeIncidente: 999, // debe ignorarse
    });
    registrar('incidente nuevo', r.status === 201 && r.body.duplicado === false, `status ${r.status}`);
}

// 2. Misma clave -> 200 duplicado true.
{
    const r = await post('/api/sesiones/incidente', {
        idCategoria: CATEGORIA,
        idEventoCliente: clave1,
        inicio: Date.now(),
        duracion: 5,
        probabilidad: 0.9,
    });
    registrar('incidente duplicado', r.status === 200 && r.body.duplicado === true, `status ${r.status}`);
}

// 3. Categoria inexistente -> 422.
{
    const r = await post('/api/sesiones/incidente', {
        idCategoria: 999999,
        idEventoCliente: clave2,
        inicio: Date.now(),
        duracion: 5,
        probabilidad: 0.9,
    });
    registrar('categoria no activa', r.status === 422 && r.body.error === 'CATEGORIA_NO_ACTIVA', `status ${r.status}`);
}

// 4. Datos invalidos -> 400.
{
    const r = await post('/api/sesiones/incidente', { idCategoria: CATEGORIA });
    registrar('datos invalidos', r.status === 400, `status ${r.status}`);
}

const fallidos = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} pruebas OK`);
process.exit(fallidos.length ? 1 : 0);
