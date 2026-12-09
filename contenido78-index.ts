import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { prisma } from './lib/prisma.js';
import { authRoutes } from './routes/auth.js';
import { sesionesRoutes } from './routes/sesiones.js';
import { evidenciaRoutes } from './routes/evidencia.js';
import { ensureBucket } from './lib/storage.js';
import multipart from '@fastify/multipart';
import websocket from '@fastify/websocket';
import { wsSesionRoutes } from './routes/wsSesion.js';
import { wsPanelRoutes } from './routes/wsPanel.js';
import { evidenciaPanelRoutes } from './routes/evidenciaPanel.js';
import { incidentesRoutes } from './routes/incidentes.js';
import { panelSesionesRoutes } from "./routes/panelSesiones.js";
import { servicioRoutes } from './routes/servicio.js';
import { panelCuestionariosRoutes } from './routes/panelCuestionarios.js';
import { iniciarVigilante, detenerVigilante } from './lib/vigilante.js';

// FASE 0: JWT_SECRET es obligatorio; sin valor por defecto.
const jwtSecret = process.env.JWT_SECRET?.trim();
if (!jwtSecret) {
    console.error('FATAL: falta la variable de entorno JWT_SECRET (genera una con: openssl rand -hex 32). Abortando.');
    process.exit(1);
}

// FASE 2: ICRF_TOKEN_SECRET obligatoria si el proveedor es moodle o mixto.
const tokenProveedor =
    process.env.TOKEN_PROVEEDOR?.trim() ||
    process.env.TOKEN_PROVEEDER?.trim() ||
    'local';

if (tokenProveedor === 'moodle' || tokenProveedor === 'mixto') {
    const tokenSecret = process.env.ICRF_TOKEN_SECRET?.trim();
    if (!tokenSecret || tokenSecret.length < 32) {
        console.error('FATAL: ICRF_TOKEN_SECRET es obligatoria (minimo 32 caracteres) cuando TOKEN_PROVEEDOR es moodle o mixto. Abortando.');
        process.exit(1);
    }
    if (tokenSecret === jwtSecret) {
        console.error('FATAL: ICRF_TOKEN_SECRET debe ser distinta de JWT_SECRET. Abortando.');
        process.exit(1);
    }
}

// FASE 7: ICRF_SERVICE_KEY obligatoria (minimo 32 caracteres).
const serviceKey = process.env.ICRF_SERVICE_KEY?.trim();
if (!serviceKey || serviceKey.length < 32) {
    console.error('FATAL: ICRF_SERVICE_KEY es obligatoria (minimo 32 caracteres). Abortando.');
    process.exit(1);
}

// FASE 7: interruptor del legado. Default true: el panel JWT y el modo mixto siguen vivos.
const panelLegacy = (process.env.ICRF_PANEL_LEGACY ?? 'true').toLowerCase() !== 'false';
if (!panelLegacy) {
    console.log('[ICRF] Panel legado desactivado (ICRF_PANEL_LEGACY=false).');
}

const app = Fastify({ logger: true });

const origenesCors = (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

await app.register(cors, {
    origin: (origin, cb) => {
        if(!origin || origenesCors.includes(origin)) {
            cb(null, true);
            return;
        }
        cb(new Error('Origen no permitido por CORS'), false);
    },
    credentials: true,
});

await app.register(jwt, {
    secret: jwtSecret,
});

app.get('/health', async () => {
    return { status: 'ok', timestamp: new Date().toISOString() };
});

if (panelLegacy) {
    await app.register(authRoutes);
}

await app.register(sesionesRoutes);

await app.register(multipart, {
    limits: {
        fileSize: 10 * 1024 * 1024,
        files: 1,
    },
});

await app.register(websocket, {
    options: { maxPayload: 65536 }, //64KB max por msg
});

await app.register(evidenciaRoutes);

if (panelLegacy) {
    await app.register(evidenciaPanelRoutes);
    await app.register(panelSesionesRoutes);
    await app.register(wsPanelRoutes);
}

await app.register(wsSesionRoutes);
await app.register(incidentesRoutes);

// FASE 7: rutas nuevas de servicio y panel por cmid.
await app.register(servicioRoutes);
await app.register(panelCuestionariosRoutes);

await ensureBucket();

app.get('/api/db-test', async () => {
    const count = await prisma.usuario.count();
    return { baseDatos: 'conectada', usuarios: count };
});

const start = async () => {
    try {
        await app.listen({ port: Number(process.env.API_PORT) || 3000, host: '0.0.0.0' });
        iniciarVigilante();
    } catch (err) {
        app.log.error(err);
        process.exit(1);
    }
};

start();

process.on('SIGINT', async () => {
    detenerVigilante();
    await prisma.$disconnect();
    process.exit(0);
});
