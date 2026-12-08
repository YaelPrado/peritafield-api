# PeritaField API

API REST del backend de **PeritaField** (levantamiento de indicios en campo y flujo pericial). Recibe los expedientes e indicios que la app Android sincroniza, guarda fotografías y audios en disco y coordina a tres roles dentro de un **equipo**: perito, supervisor y analista forense. Avisa por **push (Firebase)** cuando el expediente cambia de etapa.

Node.js 20+ · Express 5 · MySQL/MariaDB · JWT · multer · bcrypt

## Roles, equipos y etapas

- **Equipo:** todo (expedientes, analistas disponibles, avisos) se limita al equipo de quien llama. Una persona pertenece a un solo equipo.
- **Registro sin administrador** (`POST /auth/register`): el **supervisor** se registra enviando `teamName` y **crea el equipo**; el **perito** y el **analista** se registran enviando `inviteCode`. **El rol nunca se elige**: lo define el camino (equipo nuevo → `SUPERVISOR`; código → el rol del código, `EXPERT` o `ANALYST`).
- **Código de invitación** `PF-XXXX-XXXX`: lo genera el supervisor para un rol, con vigencia (1, 7 o 30 días) y usos máximos (1, 5 o 10); se puede revocar. Errores: `INVITE_INVALID` (404), `INVITE_EXPIRED`, `INVITE_REVOKED`, `INVITE_EXHAUSTED` (410).
- **Quitar a un miembro:** deja de tener equipo; sus llamadas responden **403 `NOT_IN_TEAM`** (la app cierra su sesión). Sus expedientes ya enviados se conservan. Si es analista, pierde sus asignaciones sin entregar y un expediente que se quede sin analistas vuelve a `CLOSED`. Para volver, `POST /auth/join` con un código nuevo **de su mismo rol**.
- **Etapas del expediente:**

```
OPEN --(perito cierra)--> CLOSED --(1ª asignación)--> IN_ANALYSIS --(supervisor concluye)--> CONCLUDED
```

| Rol | Qué ve | Qué puede hacer |
| :-- | :-- | :-- |
| `EXPERT` | Sus expedientes (sin asignaciones ni resultados) | Crear, registrar indicios (solo en `OPEN`), cerrar |
| `SUPERVISOR` | Todos los del equipo, con asignaciones y resultados | Asignar analistas, concluir, gestionar el equipo e invitaciones |
| `ANALYST` | Solo los que se le asignaron, con **sus** resultados | Registrar resultados por indicio, entregar |

La autorización se aplica **en el servidor** en cada endpoint: sin sesión 401; con otro rol 403 `FORBIDDEN`; un expediente fuera de tu alcance responde 404 (no revela que existe).

## Endpoints

Todas las rutas responden con y sin el prefijo `/api`. Todo exige `Authorization: Bearer <token>` salvo lo marcado como público. La especificación completa está en [`docs/openapi.yaml`](docs/openapi.yaml) (ábrela en <https://editor.swagger.io>).

| Método | Ruta | Rol | Descripción |
| :-- | :-- | :-- | :-- |
| GET | `/health` | público | Estado de la API y la base |
| POST | `/auth/register` | público | `name`, `email`, `password` (≥ 8) y **`teamName` o `inviteCode`** (solo uno) → 201 con `token`, `refreshToken`, `user` |
| POST | `/auth/login` | público | Correo + contraseña. 403 `NOT_IN_TEAM` si ya no tiene equipo |
| POST | `/auth/join` | público | Volver a unirse con código nuevo (`email`, `password`, `inviteCode`) |
| POST | `/auth/refresh` | público | Cambia un `refreshToken` por tokens nuevos (rotación) |
| POST | `/auth/logout` | cualquiera | Cierra la sesión (204) |
| GET | `/users/me` (o `/auth/me`) | cualquiera | Perfil: `id`, `name`, `email`, `role`, `teamId`, `teamName` |
| GET | `/users?role=ANALYST` | SUPERVISOR | Personas de **mi equipo** (para elegir analista) |
| GET | `/invitations/:code` | público | Vista previa del código: `{ teamName, role }` |
| GET | `/teams/me` | SUPERVISOR | Equipo con `members` e `invitations` |
| POST | `/teams/me/invitations` | SUPERVISOR | `{ role, validDays, maxUses }` → código |
| DELETE | `/teams/me/invitations/:id` | SUPERVISOR | Revoca un código (204) |
| DELETE | `/teams/me/members/:id` | SUPERVISOR | Quita a un miembro (204) |
| GET | `/cases` | todos | Según el rol. Filtros `status`, `updatedSince`, `limit`, `offset` |
| POST | `/cases` | EXPERT | Crea un expediente (201; 200 si el `id` ya existía) |
| GET | `/cases/:id` | todos | Detalle con indicios; supervisor y analista reciben `assignments` y `analyses` |
| POST | `/cases/:id/evidences` | EXPERT | Registra un indicio (JSON o multipart con fotos y audio) |
| POST | `/cases/:id/close` | EXPERT | Cierra (`OPEN` → `CLOSED`) y avisa al supervisor |
| POST | `/cases/:id/assignments` | SUPERVISOR | `{ analystId }`; pasa a `IN_ANALYSIS` y avisa al analista |
| POST | `/evidences/:id/analyses` | ANALYST | `{ type, conclusions }` (no se editan) |
| POST | `/cases/:id/deliver` | ANALYST | Entrega sus resultados y avisa al supervisor |
| POST | `/cases/:id/conclude` | SUPERVISOR | Concluye si todos entregaron (409 `PENDING_DELIVERIES` si faltan) y avisa al perito |
| GET | `/files/:id` | según rol | Foto o audio (perito dueño, supervisor del equipo o analista asignado; admite `Range`) |
| POST | `/contact` | público o con sesión | `{ subject?, message }`; sin sesión también `name` y `email` |
| POST | `/devices` | cualquiera | `{ token, platform }`: asocia el token de FCM al usuario |
| DELETE | `/devices/:token` | cualquiera | Desasocia el dispositivo (204) |

### Notificaciones push (Firebase Admin SDK)

El servidor envía el aviso ante un evento real; el `data` trae `type` y `caseId`, que la app usa para abrir la pantalla correcta.

| Evento | Destinatario | `data.type` |
| :-- | :-- | :-- |
| El perito cierra un expediente | Supervisor(es) del equipo | `CASE_CLOSED` |
| El supervisor asigna un analista | El analista | `CASE_ASSIGNED` |
| El analista entrega | Supervisor(es) | `RESULTS_DELIVERED` |
| El supervisor concluye | El perito del expediente | `CASE_CONCLUDED` |
| Alguien se une con un código | Supervisor(es) | `MEMBER_JOINED` |

Para activarlo: en Firebase Console → Configuración del proyecto → Cuentas de servicio → *Generar nueva clave privada*. Guarda el JSON **solo en el servidor** (fuera del repositorio y de la app, `chmod 600`) y pon `FIREBASE_SERVICE_ACCOUNT_PATH=/ruta/firebase.json` en el `.env` (o `FIREBASE_SERVICE_ACCOUNT_BASE64`). Sin credenciales, el push queda desactivado y todo lo demás funciona. El envío nunca bloquea ni hace fallar la petición; los tokens que FCM reporta como inválidos se borran solos.

### Decisiones pensadas para *offline-first*

- **El `id` lo genera la app (UUID)** en expedientes e indicios. Si la sincronización se corta y se reintenta, la API devuelve lo ya guardado (**200**) en vez de duplicar (**201** al crear). Cerrar un expediente ya cerrado, entregar y concluir también son seguros de repetir.
- **Folio:** si la app no manda `folio`, la API lo genera por perito y año: `PF-2026-001`, `PF-2026-002`… (único por perito).
- **Fechas** en ISO 8601 con zona; la API las devuelve siempre en UTC (`...Z`). `capturedAt` y `openedAt` no pueden estar en el futuro (tolerancia de 5 min).
- **Integridad de la evidencia:** la API calcula el **SHA-256** de cada archivo y lo devuelve. Si la app manda `photosSha256` / `audioSha256` y no coinciden, responde **422** y no guarda nada.
- **Sincronización incremental:** `GET /cases?updatedSince=<ISO>` devuelve solo lo cambiado. Asignar, entregar, resultados y concluir también actualizan `updatedAt`, así el perito ve cuando su expediente pasa a `IN_ANALYSIS` o `CONCLUDED`.
- Un expediente que no está `OPEN` no admite indicios nuevos (409 `CASE_CLOSED`).

## Formato de los datos

Ubicación plana: `latitude`, `longitude`, `accuracy` (metros). Rumbo: `heading` (0–360°).

**Registro**
```json
POST /api/auth/register       // supervisor: crea el equipo
{ "name": "Marta Salinas", "email": "marta@dependencia.gob.mx", "password": "********", "teamName": "Servicios Periciales Zona Norte" }

POST /api/auth/register       // perito o analista: se une con código
{ "name": "Ana Pérez", "email": "ana@dependencia.gob.mx", "password": "********", "inviteCode": "PF-7K3M-9QX2" }

201 { "token": "eyJ...", "refreshToken": "...",
      "user": { "id": "...", "name": "Ana Pérez", "email": "...", "role": "EXPERT", "teamId": "...", "teamName": "Servicios Periciales Zona Norte" } }
```

**Equipo** (`GET /teams/me`)
```json
{ "id": "...", "name": "Servicios Periciales Zona Norte",
  "members": [ { "id": "...", "name": "Marta Salinas", "email": "...", "role": "SUPERVISOR", "joinedAt": "..." } ],
  "invitations": [ { "id": "...", "code": "PF-7K3M-9QX2", "role": "EXPERT", "maxUses": 5, "usedCount": 2,
                     "expiresAt": "2026-12-10T16:00:00.000Z", "revokedAt": null } ] }
```

**Expediente** (en lista y detalle; `assignments` solo para supervisor y analista)
```json
{ "id": "...", "folio": "PF-2026-001", "title": "...", "status": "IN_ANALYSIS",
  "openedAt": "...", "closedAt": "...", "concludedAt": null, "expertName": "Ana Pérez",
  "evidenceCount": 2, "photoCount": 2, "audioCount": 1,
  "assignments": [ { "analystId": "...", "analystName": "Luis Ortega", "assignedAt": "...", "deliveredAt": null } ] }
```
En el detalle, cada indicio de supervisor/analista incluye `"analyses": [ { "id", "analystId", "analystName", "type", "conclusions", "createdAt" } ]`.

**Registrar indicio** (`multipart/form-data`; los campos de texto son planos)

| Campo | Tipo | Notas |
| :-- | :-- | :-- |
| `id` | UUID | Opcional, recomendado (idempotencia) |
| `capturedAt` | ISO 8601 | Fecha/hora exacta de captura |
| `latitude`, `longitude`, `accuracy`, `heading` | número | Van juntas latitud y longitud |
| `description` | texto (≤ 5000) | Observación |
| `audioDurationMs` | entero | Duración de la nota de voz |
| `photos` | archivo (repetible) | Hasta `MAX_PHOTOS_PER_EVIDENCE` |
| `audio` | archivo | Uno por indicio |
| `photosSha256` | texto (repetible) | Una huella por foto, en el mismo orden |
| `audioSha256` | texto | Huella del audio |

Hace falta al menos una foto, un audio o una descripción. Formatos aceptados (se detectan por contenido, no por la extensión): JPEG, PNG, WebP, HEIC · M4A/MP4, 3GP, OGG, WebM, WAV, MP3, AAC. Las `url` de los archivos son rutas del servidor: la app las une con su dirección base y debe mandar el token.

## Errores

Siempre `{ "error": { "code": "...", "message": "..." } }`. La app decide por `code`.

| HTTP | code | Cuándo |
| :-- | :-- | :-- |
| 400 | `INVALID_DATA`, `TOO_MANY_FILES` | Datos inválidos / demasiados archivos |
| 401 | `NOT_AUTHENTICATED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `SESSION_CLOSED`, `INVALID_REFRESH`, `INVALID_CREDENTIALS` | Sesión. Con `TOKEN_EXPIRED` la app llama a `/auth/refresh` y reintenta |
| 403 | `FORBIDDEN` | El rol no permite la acción |
| 403 | `NOT_IN_TEAM` | Ya no pertenece a un equipo |
| 404 | `CASE_NOT_FOUND`, `FILE_NOT_FOUND`, `EVIDENCE_NOT_FOUND`, `USER_NOT_FOUND`, `NOT_FOUND`, `ROUTE_NOT_FOUND`, `INVITE_INVALID` | No existe o está fuera de tu alcance |
| 409 | `CASE_CLOSED`, `FOLIO_IN_USE`, `ID_IN_USE`, `EMAIL_IN_USE`, `INVALID_STATE`, `ALREADY_ASSIGNED`, `PENDING_DELIVERIES`, `ALREADY_IN_TEAM`, `INVITE_LIMIT` | Conflictos / etapa no válida |
| 410 | `INVITE_EXPIRED`, `INVITE_REVOKED`, `INVITE_EXHAUSTED` | Código que ya no sirve |
| 413 | `FILE_TOO_LARGE` | Foto > `MAX_PHOTO_MB` o audio > `MAX_AUDIO_MB` |
| 415 | `UNSUPPORTED_FILE_TYPE` | El contenido no es un formato admitido |
| 422 | `HASH_MISMATCH` | La huella SHA-256 no coincide |
| 429 | `TOO_MANY_ATTEMPTS` | Demasiados intentos (login, registro, códigos, contacto) |
| 500 | `INTERNAL_ERROR` | Error del servidor |

## Puesta en marcha local

```bash
npm install
cp .env.example .env        # completa DB_PASSWORD y JWT_SECRET
npm run db:init             # crea la base y las tablas (repetible)
# Ya no hace falta crear usuarios a mano: el supervisor se registra desde la app ("Crear un equipo").
npm run dev                 # o: npm start
npm test                    # prueba de humo (189 comprobaciones; usa la base del .env, ¡usa una base de pruebas!)
```

Para generar el `JWT_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

El usuario de MySQL necesita permisos sobre la base:
```sql
CREATE USER 'peritafield'@'localhost' IDENTIFIED BY 'una-clave-larga';
GRANT ALL PRIVILEGES ON peritafield_db.* TO 'peritafield'@'localhost';
```

## Despliegue en AWS (EC2)

Mismo esquema que `deudas-api`. Si ya tienes Caddy y MariaDB en la instancia, solo repites estos pasos para este proyecto.

1. **Security Group:** abre solo 22 (tu IP), 80 y 443. **No abras el 3306 ni el 3000**: la base y la API escuchan solo en local y Caddy es lo único público.
2. **Código y dependencias:** `git clone` / sube el proyecto a `/home/ubuntu/peritafield-api` y ejecuta `npm install --omit=dev`.
3. **Base de datos:**
   ```sql
   CREATE USER 'peritafield'@'localhost' IDENTIFIED BY 'clave-larga';
   GRANT ALL PRIVILEGES ON peritafield_db.* TO 'peritafield'@'localhost';
   ```
4. **`.env`** (`nano .env`) con `PORT=3000` (si deudas-api ya usa el 3000, pon `3001`), `DB_*`, `JWT_SECRET` generado, `TRUST_PROXY=1` y `UPLOADS_DIR=/home/ubuntu/peritafield-uploads` (fuera del código, para que un redespliegue no toque las evidencias). Luego `chmod 600 .env`.
5. **Tablas:** `npm run db:init`. Es repetible y **también actualiza una base de la versión 1** (migración `002_teams_roles`): los peritos existentes pasan a un equipo llamado «Equipo general», conservan sus expedientes y sus sesiones se cierran una vez. Para tener supervisor en ese equipo: `npm run supervisor:create -- "Nombre" correo "Equipo general"`. En una base nueva no hace falta: el supervisor se registra desde la app.
   **Push (opcional):** sube el JSON de la cuenta de servicio de Firebase a `/home/ubuntu/secrets/firebase.json` (`chmod 600`) y agrega `FIREBASE_SERVICE_ACCOUNT_PATH` al `.env`; reinicia el servicio.
6. **Servicio** `/etc/systemd/system/peritafield-api.service`:
   ```ini
   [Unit]
   Description=PeritaField API
   After=network.target mariadb.service

   [Service]
   User=ubuntu
   WorkingDirectory=/home/ubuntu/peritafield-api
   ExecStart=/usr/bin/node src/server.js
   Restart=always
   Environment=NODE_ENV=production

   [Install]
   WantedBy=multi-user.target
   ```
   `sudo systemctl daemon-reload && sudo systemctl enable --now peritafield-api`
7. **HTTPS con Caddy** (`/etc/caddy/Caddyfile`). Como deudas-api ya usa el dominio principal, PeritaField va en un subdominio:
   ```
   peritafield.44-206-23-174.sslip.io {
       reverse_proxy 127.0.0.1:3001
   }
   ```
   (sslip.io resuelve cualquier subdominio a la misma IP, así que deudas-api y PeritaField conviven con su propio certificado.) Después: `sudo systemctl reload caddy`.
8. **Respaldos:** `scripts/backup.sh` guarda un volcado de la base y un `.tar.gz` de las evidencias en `backups/` y borra los de más de 14 días. Se programa con `crontab -e`:
   ```
   15 3 * * * /home/ubuntu/peritafield-api/scripts/backup.sh >> /home/ubuntu/peritafield-backups.log 2>&1
   ```
   Un respaldo en la misma máquina no te salva si se pierde la instancia: copia `backups/` a S3 (`aws s3 sync ~/peritafield-api/backups s3://tu-bucket/peritafield/`) o toma snapshots del volumen EBS.
9. **Verifica:** `curl https://<tu-dominio>/api/health` → `{"status":"ok"}`.

> Si la instancia se detiene y se enciende, su IP pública cambia salvo que tenga una **Elastic IP** (ya la tienes).

## Seguridad aplicada

- Contraseñas con **bcrypt** (costo 10); la base nunca guarda contraseñas ni refresh tokens en claro (solo su hash SHA-256).
- JWT de 30 min + **refresh token rotatorio** ligado a una sesión que se puede cerrar; si se reutiliza un refresh viejo, se revoca la sesión.
- El mensaje de login es el mismo para correo inexistente y contraseña mala, y tarda lo mismo.
- Límite de intentos fallidos de login/refresh por IP (`AUTH_ATTEMPTS_LIMIT` cada 15 min).
- **Autorización por rol y por equipo en el servidor** (`requireRole` + filtros SQL): cada rol solo ve lo suyo y lo ajeno recibe 404/403.
- Los códigos de invitación usan alfabeto sin caracteres confusos, caducan, se pueden revocar, se consumen con bloqueo de fila (sin exceder los usos) y su consulta pública cuenta intentos fallidos.
- La cuenta de servicio de Firebase vive solo en el servidor (variable de entorno), nunca en la app ni en Git.
- Los archivos se validan por **contenido** y tamaño, se renombran con UUID (nunca se usa el nombre del cliente) y solo se sirven con token.
- `helmet`, secretos en `.env`, sin registrar cuerpos, cabeceras ni parámetros en los logs.

## Estructura

```
db/schema.sql            base de la versión 1
db/migrations/           002_teams_roles.js: roles, equipos, invitaciones, asignaciones, análisis, dispositivos y contacto
docs/openapi.yaml        especificación OpenAPI (Swagger)
scripts/                 initDb (+migraciones), createUser, smokeTest, backup.sh
src/config/              variables de entorno
src/routes/              rutas HTTP
src/controllers/         traducen HTTP ⇄ servicios
src/services/            reglas de negocio (auth, equipos, expedientes, revisión, push)
src/repositories/        SQL
src/middlewares/         auth, subida (multer), límites, errores, logs
src/utils/               errores, fechas, validaciones, códigos de invitación, detección de tipo de archivo
```

## Uso desde la app Android (Retrofit)

```kotlin
interface PeritaApi {
    @POST("auth/login") suspend fun login(@Body body: LoginRequest): LoginResponse

    @GET("cases") suspend fun cases(@Query("updatedSince") since: String? = null): List<CaseDto>

    @POST("cases") suspend fun createCase(@Body body: CreateCaseRequest): Response<CaseDto>   // 201 o 200

    @Multipart
    @POST("cases/{id}/evidences")
    suspend fun createEvidence(
        @Path("id") caseId: String,
        @PartMap fields: Map<String, @JvmSuppressWildcards RequestBody>,   // id, capturedAt, latitude, ...
        @Part photos: List<MultipartBody.Part>,                            // name = "photos"
        @Part audio: MultipartBody.Part? = null,                           // name = "audio"
    ): Response<EvidenceDto>

    @POST("cases/{id}/close") suspend fun close(@Path("id") caseId: String, @Body body: CloseCaseRequest): CaseDto
}

// Parte de archivo
MultipartBody.Part.createFormData("photos", file.name, file.asRequestBody("image/jpeg".toMediaType()))
// Campo de texto
"capturedAt" to "2026-11-23T16:10:00Z".toRequestBody("text/plain".toMediaType())
```
Para mostrar las fotos con Coil, usa un `ImageLoader` cuyo `OkHttpClient` ya tenga el interceptor que agrega el token, y carga `baseUrl + photo.url`.
