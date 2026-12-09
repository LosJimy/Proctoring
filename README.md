# ICRF Proctoring - Backend

Sistema de proctoring integrado con Moodle Campus Virtual.

## Arranque en local

```powershell
pnpm install
pnpm --filter @proctoring/api db:generate
pnpm --filter @proctoring/api dev
```

El backend queda en `http://localhost:3000`.

## Variables de entorno

Copia `apps/api/.env.example` a `apps/api/.env` y completa:

- `DATABASE_URL`
- `JWT_SECRET`
- `TOKEN_PROVEEDOR` (`local`, `mixto` o `moodle`)
- `ICRF_TOKEN_SECRET` (obligatoria si `mixto` o `moodle`)
- `ICRF_SERVICE_KEY` (obligatoria, minimo 32 caracteres)
- `S3_*` y `REDIS_URL`

Genera secretos con:

```powershell
openssl rand -hex 32
```

## Scripts utiles

```powershell
pnpm --filter @proctoring/api vincular:cuestionario -- --cmid 2 --prueba 1
pnpm --filter @proctoring/api vincular:estudiante -- --moodle-id 2 --token MDL-TEST-001
```

## Flujo del estudiante

1. `POST /api/sesiones/acceso` con token firmado por Moodle (o token local en modo `local`/`mixto`).
2. `POST /api/sesiones/consentimiento` con `textohash`.
3. `POST /api/sesiones/preflight` con dispositivos.
4. `POST /api/sesiones/iniciar`.
5. `POST /api/sesiones/heartbeat` periodico.
6. Incidentes por `POST /api/sesiones/incidente` o WebSocket `/ws/sesion/:id`.
7. Cierre real por Moodle: `POST /api/servicio/intento-cerrar`.

## Panel por cmid (servidor a servidor)

Todas las rutas de panel por `cmid` exigen:

- `X-ICRF-Service-Key`
- `X-ICRF-Moodle-User-Id`
- Sin cabecera `Origin`

```powershell
curl -X POST http://localhost:3000/api/servicio/preflight-verificar `
  -H "X-ICRF-Service-Key: TU_CLAVE" `
  -H "X-ICRF-Moodle-User-Id: 2" `
  -H "Content-Type: application/json" `
  -d '{"moodleuserid":2,"cmid":2,"idsesion":15}'
```
