# ICRF Proctoring - variables de entorno del backend

# Base de datos
DATABASE_URL=postgresql://usuario:clave@localhost:5432/proctoring

# Puerto de la API
API_PORT=3000

# JWT del panel legado (obligatorio mientras ICRF_PANEL_LEGACY=true)
JWT_SECRET=
JWT_EXPIRES_IN=8h

# Proveedor de token de estudiante
# moodle = solo token firmado | mixto = firmado + local | local = solo estatico
TOKEN_PROVEEDOR=local

# Secreto HS256 del token firmado por Moodle (obligatorio si moodle/mixto)
# Debe ser distinto de JWT_SECRET. Minimo 32 caracteres.
ICRF_TOKEN_SECRET=

# Claims esperados del token firmado
ICRF_TOKEN_ISS=icrf-moodle
ICRF_TOKEN_AUD=icrf-proctoring-student

# Clave servidor a servidor (obligatoria, minimo 32 caracteres)
ICRF_SERVICE_KEY=

# Interruptor del panel legado (true = JWT y mixto siguen vivos)
ICRF_PANEL_LEGACY=true

# Tiempos del contrato
ICRF_TOKEN_MARGEN_SEG=60
ICRF_PREFLIGHT_TTL_MIN=30
ICRF_TIEMPO_MAX_DEFECTO_MIN=180
ICRF_HEARTBEAT_SEG=30
ICRF_HEARTBEAT_TOLERANCIA_SEG=90
ICRF_CRON_INTERVALO_SEG=30

# CORS y WebSocket
CORS_ORIGINS=http://localhost:5173,http://localhost:8000,http://localhost:8080
WS_ORIGENS=http://localhost:5173,http://localhost:8080

# Storage / Redis (sin cambios)
REDIS_URL=
RETENCION_DIAS=
S3_HOST=
S3_PORT=
S3_USE_SSL=
S3_ACCESS_KEY=
S3_SECRET_KEY=
S3_BUCKET=
