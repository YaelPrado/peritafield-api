// Prueba de humo: levanta la API en un puerto libre y recorre los flujos principales.
// Requiere la base inicializada (npm run db:init) y un .env válido. Uso: npm test
process.env.LOG_REQUESTS = 'false';
process.env.MAX_PHOTO_MB = '1';
process.env.MAX_PHOTOS_PER_EVIDENCE = '3';
process.env.AUTH_ATTEMPTS_LIMIT = '1000';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const app = require('../src/app');
const usersRepo = require('../src/repositories/users.repository');
const teamsRepo = require('../src/repositories/teams.repository');
const push = require('../src/services/push.service');
const { pool } = require('../src/repositories/database');
const { nowForDb } = require('../src/utils/dates');

let base;
let failures = 0;
let total = 0;

function check(name, condition, detail = '') {
  total++;
  if (!condition) { failures++; console.log(`  ✗ ${name} ${detail}`); } else console.log(`  ✓ ${name}`);
}

async function call(method, url, { token, json, form, headers = {} } = {}) {
  const options = { method, headers: { ...headers } };
  if (token) options.headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(json); }
  if (form) options.body = form;
  const res = await fetch(base + url, options);
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status, body, res, text };
}

const jpeg = (size = 2000) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(size)]);
const m4a = (size = 3000) => Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A '), crypto.randomBytes(size)]);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const uuid = () => crypto.randomUUID();

async function main() {
  fs.mkdirSync(path.join(config.uploads.dir, 'tmp'), { recursive: true });
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;

  const tag = crypto.randomBytes(4).toString('hex');
  const email = `perito-${tag}@test.mx`;
  const email2 = `otro-${tag}@test.mx`;
  const seedTeam = uuid();
  await teamsRepo.create({ id: seedTeam, name: 'Equipo semilla', createdAt: nowForDb() });
  for (const [n, e] of [['Perito Prueba', email], ['Otro Perito', email2]]) {
    await usersRepo.create({ id: uuid(), name: n, email: e, passwordHash: await bcrypt.hash('secreto123', 4), role: 'EXPERT', teamId: seedTeam, createdAt: nowForDb() });
  }
  const pushes = []; // avisos "enviados" (el envío real se sustituye en las pruebas)
  push.setSender(async (tokens, message) => { pushes.push({ tokens, ...message }); return { invalidTokens: tokens.filter((t) => t.startsWith('muerto')) }; });

  console.log('Salud y rutas');
  check('health con /api', (await call('GET', '/api/health')).status === 200);
  check('health sin /api', (await call('GET', '/health')).status === 200);
  check('ruta inexistente 404', (await call('GET', '/api/nada')).body?.error?.code === 'ROUTE_NOT_FOUND');

  console.log('Registro');
  const regEmail = `nuevo-${tag}@test.mx`;
  let r = await call('POST', '/auth/register', { json: { name: 'Nuevo Supervisor', email: regEmail, password: 'corta', teamName: 'Equipo Norte' } });
  check('contraseña corta 400', r.status === 400 && r.body.error.code === 'INVALID_DATA');
  r = await call('POST', '/auth/register', { json: { email: regEmail, password: 'clave-larga-1', teamName: 'Equipo Norte' } });
  check('sin nombre 400', r.status === 400);
  r = await call('POST', '/auth/register', { json: { name: 'Nuevo Supervisor', email: regEmail, password: 'clave-larga-1' } });
  check('sin teamName ni inviteCode 400', r.status === 400 && r.body.error.code === 'INVALID_DATA');
  r = await call('POST', '/auth/register', { json: { name: 'Nuevo Supervisor', email: regEmail, password: 'clave-larga-1', teamName: 'X', inviteCode: 'PF-AAAA-BBBB' } });
  check('con los dos 400', r.status === 400);
  r = await call('POST', '/auth/register', { json: { name: 'Nuevo Supervisor', email: regEmail, password: 'clave-larga-1', teamName: 'Equipo Norte' } });
  check('registro 201 con sesión', r.status === 201 && r.body.token && r.body.refreshToken && r.body.user.email === regEmail, JSON.stringify(r.body));
  check('crear equipo => SUPERVISOR con teamName', r.body.user.role === 'SUPERVISOR' && r.body.user.teamName === 'Equipo Norte', JSON.stringify(r.body.user));
  const regToken = r.body.token;
  check('token del registro funciona', (await call('GET', '/cases', { token: regToken })).status === 200);
  r = await call('POST', '/auth/register', { json: { name: 'Otro', email: regEmail.toUpperCase(), password: 'clave-larga-1', teamName: 'Otro equipo' } });
  check('correo repetido 409 EMAIL_IN_USE', r.status === 409 && r.body.error.code === 'EMAIL_IN_USE');
  r = await call('POST', '/auth/login', { json: { email: regEmail, password: 'clave-larga-1', teamName: 'Equipo Norte' } });
  check('login con la cuenta registrada', r.status === 200);

  console.log('Autenticación');
  r = await call('POST', '/auth/login', { json: { email, password: 'mala' } });
  check('contraseña mala 401', r.status === 401 && r.body.error.code === 'INVALID_CREDENTIALS');
  r = await call('POST', '/auth/login', { json: { email: 'noexiste@test.mx', password: 'x' } });
  check('correo inexistente igual 401', r.status === 401 && r.body.error.code === 'INVALID_CREDENTIALS');
  r = await call('POST', '/auth/login', { json: { email: 'no-es-correo', password: 'x' } });
  check('correo inválido 400', r.status === 400 && r.body.error.code === 'INVALID_DATA');
  r = await call('POST', '/api/auth/login', { json: { email: email.toUpperCase(), password: 'secreto123' } });
  check('login ok (correo no distingue mayúsculas)', r.status === 200 && r.body.token && r.body.refreshToken && r.body.user.email === email, JSON.stringify(r.body));
  check('login no devuelve el hash', !JSON.stringify(r.body).includes('$2'));
  const { token, refreshToken } = r.body;
  r = await call('POST', '/auth/login', { json: { email: email2, password: 'secreto123' } });
  const token2 = r.body.token;

  r = await call('GET', '/cases');
  check('sin token 401', r.status === 401 && r.body.error.code === 'NOT_AUTHENTICATED');
  r = await call('GET', '/cases', { token: 'basura' });
  check('token basura 401', r.status === 401 && r.body.error.code === 'INVALID_TOKEN');
  r = await call('GET', '/auth/me', { token });
  check('me', r.status === 200 && r.body.email === email);

  console.log('Expedientes');
  const case1 = uuid();
  r = await call('POST', '/cases', { token, json: { id: case1, title: 'Homicidio en calle 5', description: 'Escena exterior', latitude: 16.7569, longitude: -93.1292, accuracy: 6.5, openedAt: '2026-11-23T10:00:00-06:00' } });
  check('crear 201', r.status === 201 && r.body.status === 'OPEN', JSON.stringify(r.body));
  check('folio automático PF-2026-001', r.body.folio === 'PF-2026-001', r.body.folio);
  check('openedAt en UTC', r.body.openedAt === '2026-11-23T16:00:00.000Z', r.body.openedAt);
  check('ubicación plana', r.body.latitude === 16.7569 && r.body.accuracy === 6.5);
  r = await call('POST', '/cases', { token, json: { id: case1, title: 'Otro título' } });
  check('reintento idempotente 200', r.status === 200 && r.body.title === 'Homicidio en calle 5');
  r = await call('POST', '/cases', { token, json: { title: 'Segundo caso', openedAt: '2026-11-23T17:00:00Z' } });
  check('segundo folio PF-2026-002', r.status === 201 && r.body.folio === 'PF-2026-002', r.body.folio);
  const case2 = r.body.id;
  r = await call('POST', '/cases', { token, json: { title: 'Folio repetido', folio: 'PF-2026-001' } });
  check('folio repetido 409', r.status === 409 && r.body.error.code === 'FOLIO_IN_USE');
  r = await call('POST', '/cases', { token: token2, json: { id: case1, title: 'Robo de id' } });
  check('id de otro perito 409', r.status === 409 && r.body.error.code === 'ID_IN_USE');
  r = await call('POST', '/cases', { token: token2, json: { title: 'Mismo año, otro perito', openedAt: '2026-11-23T17:00:00Z' } });
  check('folio por perito (otro empieza en 001)', r.body.folio === 'PF-2026-001', r.body.folio);
  r = await call('POST', '/cases', { token, json: { title: '' } });
  check('título vacío 400', r.status === 400);
  r = await call('POST', '/cases', { token, json: { title: 'x', latitude: 10 } });
  check('latitud sin longitud 400', r.status === 400);
  r = await call('POST', '/cases', { token, json: { title: 'x', latitude: 120, longitude: 0 } });
  check('latitud fuera de rango 400', r.status === 400);
  r = await call('POST', '/cases', { token, json: { title: 'x', openedAt: '2999-01-01T00:00:00Z' } });
  check('fecha futura 400', r.status === 400);
  r = await call('POST', '/cases', { token, headers: { 'Content-Type': 'application/json' }, form: '{malo' });
  check('JSON roto 400', r.status === 400 && r.body.error.code === 'INVALID_DATA');

  r = await call('GET', '/cases', { token });
  check('lista del perito (2)', r.status === 200 && r.body.length === 2 && r.body[0].id === case2, JSON.stringify(r.body.map((c) => c.folio)));
  r = await call('GET', '/cases?status=CLOSED', { token });
  check('filtro CLOSED vacío', r.body.length === 0);
  r = await call('GET', '/cases?status=XX', { token });
  check('filtro inválido 400', r.status === 400);
  r = await call('GET', '/cases?updatedSince=2999-01-01T00:00:00Z', { token });
  check('updatedSince futuro vacío', r.body.length === 0);
  r = await call('GET', `/cases/${case1}`, { token: token2 });
  check('expediente ajeno 404', r.status === 404 && r.body.error.code === 'CASE_NOT_FOUND');
  r = await call('GET', '/cases/no-es-uuid', { token });
  check('id inválido 404', r.status === 404);

  console.log('Indicios');
  const ev1 = uuid();
  r = await call('POST', `/cases/${case1}/evidences`, { token, json: { id: ev1, description: 'Casquillo junto a la banqueta', capturedAt: '2026-11-23T16:05:00Z', latitude: 16.757, longitude: -93.129, accuracy: 4, heading: 359.5 } });
  check('indicio solo texto 201', r.status === 201 && r.body.photos.length === 0 && r.body.audio === null && r.body.heading === 359.5, JSON.stringify(r.body));
  r = await call('POST', `/cases/${case1}/evidences`, { token, json: { id: ev1, description: 'cambia' } });
  check('reintento idempotente 200', r.status === 200 && r.body.description === 'Casquillo junto a la banqueta');
  r = await call('POST', `/cases/${case1}/evidences`, { token, json: {} });
  check('indicio vacío 400', r.status === 400);
  r = await call('POST', `/cases/${case2}/evidences`, { token, json: { id: ev1, description: 'x' } });
  check('id de indicio en otro expediente 409', r.status === 409 && r.body.error.code === 'ID_IN_USE');
  r = await call('POST', `/cases/${case1}/evidences`, { token: token2, json: { description: 'x' } });
  check('indicio en expediente ajeno 404', r.status === 404);

  const p1 = jpeg(), p2 = jpeg(3000), au = m4a();
  const ev2 = uuid();
  const build = (parts, fields = {}) => {
    const f = new FormData();
    for (const [k, val] of Object.entries(fields)) (Array.isArray(val) ? val : [val]).forEach((x) => f.append(k, x));
    for (const [name, buf, fname] of parts) f.append(name, new Blob([buf]), fname);
    return f;
  };
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', p1, 'a.jpg'], ['photos', p2, 'b.jpg'], ['audio', au, 'nota.m4a']], {
    id: ev2, capturedAt: '2026-11-23T16:10:00Z', latitude: '16.7571', longitude: '-93.1295', accuracy: '3.2', heading: '181', description: 'Mancha hemática',
    audioDurationMs: '8400', photosSha256: [sha(p1), sha(p2)], audioSha256: sha(au) }) });
  check('multipart 2 fotos + audio 201', r.status === 201 && r.body.photos.length === 2 && r.body.audio && r.body.audioDurationMs === 8400, JSON.stringify(r.body));
  check('tipos detectados', r.body.photos[0].mimeType === 'image/jpeg' && r.body.audio.mimeType === 'audio/mp4');
  check('sha256 y tamaño guardados', r.body.photos[0].sha256 === sha(p1) && r.body.photos[1].sizeBytes === p2.length);
  check('coordenadas numéricas', r.body.latitude === 16.7571 && r.body.accuracy === 3.2);
  const fileUrl = r.body.photos[0].url;
  const audioUrl = r.body.audio.url;

  r = await call('GET', fileUrl, { token });
  check('descarga foto con token', r.status === 200 && r.res.headers.get('content-type') === 'image/jpeg' && r.text.length > 0);
  const raw = Buffer.from(await (await fetch(base + fileUrl, { headers: { Authorization: `Bearer ${token}` } })).arrayBuffer());
  check('bytes idénticos a lo subido', raw.equals(p1));
  r = await call('GET', audioUrl, { token, headers: { Range: 'bytes=0-9' } });
  check('Range 206', r.status === 206 && r.res.headers.get('content-range')?.startsWith('bytes 0-9/'), String(r.status));
  check('descarga sin token 401', (await call('GET', fileUrl)).status === 401);
  check('descarga de otro perito 404', (await call('GET', fileUrl, { token: token2 })).status === 404);
  check('archivo inexistente 404', (await call('GET', `/files/${uuid()}`, { token })).status === 404);

  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', p1, 'a.jpg']], { photosSha256: sha(p2) }) });
  check('huella distinta 422', r.status === 422 && r.body.error.code === 'HASH_MISMATCH', JSON.stringify(r.body));
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', Buffer.from('esto no es una foto, es texto plano largo'), 'a.jpg']]) });
  check('texto como foto 415', r.status === 415 && r.body.error.code === 'UNSUPPORTED_FILE_TYPE', JSON.stringify(r.body));
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', au, 'a.jpg']]) });
  check('audio en campo de foto 415', r.status === 415);
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', jpeg(1.2 * 1024 * 1024), 'grande.jpg']]) });
  check('foto > límite 413', r.status === 413 && r.body.error.code === 'FILE_TOO_LARGE', JSON.stringify(r.body));
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', jpeg(), '1'], ['photos', jpeg(), '2'], ['photos', jpeg(), '3'], ['photos', jpeg(), '4']]) });
  check('demasiadas fotos 400', r.status === 400 && r.body.error.code === 'TOO_MANY_FILES', JSON.stringify(r.body));
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['otro', jpeg(), 'x']]) });
  check('campo desconocido 400', r.status === 400);
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', jpeg(), '1']], { latitude: 'abc', longitude: '1' }) });
  check('latitud no numérica 400', r.status === 400);

  r = await call('GET', `/cases/${case1}`, { token });
  check('detalle: 2 indicios en orden cronológico', r.status === 200 && r.body.evidences.length === 2 && r.body.evidences[0].id === ev1 && r.body.evidences[1].id === ev2, JSON.stringify(r.body.evidences?.map((e) => e.capturedAt)));
  check('contadores 2/2/1', r.body.evidenceCount === 2 && r.body.photoCount === 2 && r.body.audioCount === 1, JSON.stringify([r.body.evidenceCount, r.body.photoCount, r.body.audioCount]));
  const stored = fs.readdirSync(path.join(config.uploads.dir, case1));
  check('en disco solo los 3 archivos válidos', stored.length === 3, stored.join(','));
  check('carpeta tmp vacía tras fallos', fs.readdirSync(path.join(config.uploads.dir, 'tmp')).length === 0, fs.readdirSync(path.join(config.uploads.dir, 'tmp')).join(','));

  console.log('Cierre');
  r = await call('POST', `/cases/${case1}/close`, { token, json: { closedAt: '2026-11-23T15:00:00Z' } });
  check('cierre antes de abrir 400', r.status === 400);
  r = await call('POST', `/cases/${case1}/close`, { token: token2 });
  check('cerrar ajeno 404', r.status === 404);
  r = await call('POST', `/cases/${case1}/close`, { token });
  check('cerrar 200', r.status === 200 && r.body.status === 'CLOSED' && r.body.closedAt, JSON.stringify(r.body));
  const closedAt = r.body.closedAt;
  r = await call('POST', `/cases/${case1}/close`, { token });
  check('cerrar otra vez es idempotente', r.status === 200 && r.body.closedAt === closedAt);
  r = await call('POST', `/cases/${case1}/evidences`, { token, json: { description: 'tarde' } });
  check('indicio nuevo en cerrado 409', r.status === 409 && r.body.error.code === 'CASE_CLOSED');
  r = await call('POST', `/cases/${case1}/evidences`, { token, form: build([['photos', jpeg(), 'x.jpg']]) });
  check('con archivos en cerrado 409 y sin restos', r.status === 409 && fs.readdirSync(path.join(config.uploads.dir, case1)).length === 3 && fs.readdirSync(path.join(config.uploads.dir, 'tmp')).length === 0);
  r = await call('POST', `/cases/${case1}/evidences`, { token, json: { id: ev1, description: 'reintento' } });
  check('reintento de indicio ya subido en cerrado 200', r.status === 200);
  r = await call('GET', '/cases?status=CLOSED', { token });
  check('filtro CLOSED (1)', r.body.length === 1 && r.body[0].id === case1);
  r = await call('GET', `/cases?updatedSince=${encodeURIComponent('2020-01-01T00:00:00Z')}`, { token });
  check('updatedSince pasado (2)', r.body.length === 2);

  console.log('Sesión');
  r = await call('POST', '/auth/refresh', { json: { refreshToken } });
  check('refresh 200 con tokens nuevos', r.status === 200 && r.body.token && r.body.refreshToken !== refreshToken, JSON.stringify(r.body));
  const newRefresh = r.body.refreshToken, newToken = r.body.token;
  r = await call('POST', '/auth/refresh', { json: { refreshToken: 'inventado' } });
  check('refresh inválido 401', r.status === 401 && r.body.error.code === 'INVALID_REFRESH');
  r = await call('GET', '/cases', { token });
  check('el JWT anterior sigue sirviendo (misma sesión)', r.status === 200);
  r = await call('POST', '/auth/logout', { token: newToken });
  check('logout 204', r.status === 204);
  r = await call('GET', '/cases', { token: newToken });
  check('tras logout SESSION_CLOSED', r.status === 401 && r.body.error.code === 'SESSION_CLOSED');
  r = await call('POST', '/auth/refresh', { json: { refreshToken: newRefresh } });
  check('refresh tras logout 401', r.status === 401 && r.body.error.code === 'INVALID_REFRESH');

  console.log('Equipos, invitaciones y roles');
  const supEmail = `sup-${tag}@test.mx`;
  r = await call('POST', '/auth/register', { json: { name: 'Marta Salinas', email: supEmail, password: 'clave-larga-1', teamName: 'Servicios Periciales Zona Norte' } });
  check('supervisor se registra creando equipo', r.status === 201 && r.body.user.role === 'SUPERVISOR' && r.body.user.teamName === 'Servicios Periciales Zona Norte', JSON.stringify(r.body));
  const sup = r.body;
  r = await call('GET', '/teams/me', { token: sup.token });
  check('equipo: solo el supervisor', r.status === 200 && r.body.members.length === 1 && r.body.members[0].role === 'SUPERVISOR' && r.body.invitations.length === 0, JSON.stringify(r.body));
  r = await call('GET', '/teams/me', { token: token2 });
  check('perito no entra a /teams 403 FORBIDDEN', r.status === 403 && r.body.error.code === 'FORBIDDEN');

  // Invitaciones
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'SUPERVISOR', validDays: 7, maxUses: 5 } });
  check('no se invita supervisores 400', r.status === 400);
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'EXPERT', validDays: 3, maxUses: 5 } });
  check('vigencia fuera de opciones 400', r.status === 400);
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'EXPERT', validDays: 7, maxUses: 2 } });
  check('usos fuera de opciones 400', r.status === 400);
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'EXPERT', validDays: 7, maxUses: 1 } });
  check('código de perito 201 con formato PF-XXXX-XXXX', r.status === 201 && /^PF-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r.body.code) && r.body.role === 'EXPERT' && r.body.usedCount === 0, JSON.stringify(r.body));
  const expertInvite = r.body;
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'ANALYST', validDays: 7, maxUses: 5 } });
  const analystInvite = r.body;
  check('código de analista 201', r.status === 201 && analystInvite.role === 'ANALYST');

  r = await call('GET', `/invitations/${expertInvite.code.toLowerCase()}`);
  check('vista previa pública (sin sesión, minúsculas)', r.status === 200 && r.body.teamName === 'Servicios Periciales Zona Norte' && r.body.role === 'EXPERT', JSON.stringify(r.body));
  r = await call('GET', '/invitations/PF-ZZZZ-ZZZZ');
  check('código inexistente 404 INVITE_INVALID', r.status === 404 && r.body.error.code === 'INVITE_INVALID');
  r = await call('GET', '/invitations/basura');
  check('código mal formado 404 INVITE_INVALID', r.status === 404 && r.body.error.code === 'INVITE_INVALID');

  // Perito y analista se unen con código; el rol sale del código
  const expEmail = `ana-${tag}@test.mx`;
  r = await call('POST', '/auth/register', { json: { name: 'Ana Pérez', email: expEmail, password: 'clave-larga-1', inviteCode: expertInvite.code } });
  check('perito se une con código 201 (rol EXPERT, equipo del supervisor)', r.status === 201 && r.body.user.role === 'EXPERT' && r.body.user.teamName === 'Servicios Periciales Zona Norte', JSON.stringify(r.body));
  const ana = r.body;
  r = await call('POST', '/auth/register', { json: { name: 'Otro', email: `otro2-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: expertInvite.code } });
  check('código de 1 uso agotado 410 INVITE_EXHAUSTED', r.status === 410 && r.body.error.code === 'INVITE_EXHAUSTED', JSON.stringify(r.body));
  r = await call('GET', `/invitations/${expertInvite.code}`);
  check('vista previa de agotado 410', r.status === 410 && r.body.error.code === 'INVITE_EXHAUSTED');
  r = await call('POST', '/auth/register', { json: { name: 'Luis Ortega', email: `luis-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: analystInvite.code } });
  check('analista se une con código 201 (rol ANALYST)', r.status === 201 && r.body.user.role === 'ANALYST', JSON.stringify(r.body));
  const luis = r.body;
  r = await call('POST', '/auth/register', { json: { name: 'Luis 2', email: `luis2-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: analystInvite.code } });
  const luis2 = r.body;
  check('el mismo código sirve hasta sus usos máximos', r.status === 201);
  r = await call('POST', '/auth/register', { json: { name: 'Mal', email: `mal-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: analystInvite.code, role: 'SUPERVISOR' } });
  check('el rol del cuerpo se ignora (siempre el del código)', r.status === 201 && r.body.user.role === 'ANALYST', JSON.stringify(r.body.user));
  r = await call('POST', '/auth/register', { json: { name: 'Ana', email: expEmail, password: 'clave-larga-1', inviteCode: analystInvite.code } });
  check('correo repetido no consume el código', r.status === 409 && r.body.error.code === 'EMAIL_IN_USE');
  r = await call('GET', '/teams/me', { token: sup.token });
  const used = r.body.invitations.find((i) => i.id === analystInvite.id).usedCount;
  check('usos contados (3 de 5)', used === 3, String(used));
  check('equipo con 5 miembros', r.body.members.length === 5, String(r.body.members.length));

  // Revocar y vencer
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'EXPERT', validDays: 1, maxUses: 5 } });
  const toRevoke = r.body;
  r = await call('DELETE', `/teams/me/invitations/${toRevoke.id}`, { token: sup.token });
  check('revocar 204', r.status === 204);
  r = await call('DELETE', `/teams/me/invitations/${toRevoke.id}`, { token: sup.token });
  check('revocar otra vez es idempotente 204', r.status === 204);
  r = await call('GET', `/invitations/${toRevoke.code}`);
  check('revocado 410 INVITE_REVOKED', r.status === 410 && r.body.error.code === 'INVITE_REVOKED');
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'EXPERT', validDays: 1, maxUses: 5 } });
  await pool.query("UPDATE invitations SET expires_at = '2020-01-01 00:00:00.000' WHERE id = ?", [r.body.id]);
  const expiredCode = r.body.code;
  r = await call('POST', '/auth/register', { json: { name: 'Tarde', email: `tarde-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: expiredCode } });
  check('vencido 410 INVITE_EXPIRED', r.status === 410 && r.body.error.code === 'INVITE_EXPIRED');
  r = await call('DELETE', `/teams/me/invitations/${uuid()}`, { token: sup.token });
  check('revocar inexistente 404', r.status === 404);

  // Aislamiento por equipo
  r = await call('POST', '/auth/login', { json: { email: supEmail, password: 'clave-larga-1' } });
  check('login del supervisor', r.status === 200 && r.body.user.role === 'SUPERVISOR');
  r = await call('GET', '/users?role=ANALYST', { token: sup.token });
  check('supervisor lista analistas de SU equipo (3)', r.status === 200 && r.body.length === 3 && r.body.every((u) => u.role === 'ANALYST'), JSON.stringify(r.body));
  r = await call('GET', '/users?role=ANALYST', { token: ana.token });
  check('perito no lista usuarios 403', r.status === 403);
  r = await call('GET', '/users/me', { token: luis.token });
  check('users/me', r.status === 200 && r.body.role === 'ANALYST' && r.body.teamName === 'Servicios Periciales Zona Norte');

  console.log('Flujo completo entre los tres roles');
  // Push: el perito y el analista registran su dispositivo
  r = await call('POST', '/devices', { token: ana.token, json: { token: `tok-ana-${tag}`, platform: 'ANDROID' } });
  check('registrar dispositivo 204', r.status === 204);
  r = await call('POST', '/devices', { token: ana.token, json: { token: `tok-ana-${tag}` } });
  check('registrar el mismo token es idempotente', r.status === 204);
  await call('POST', '/devices', { token: sup.token, json: { token: `tok-sup-${tag}` } });
  await call('POST', '/devices', { token: luis.token, json: { token: `tok-luis-${tag}` } });
  await call('POST', '/devices', { token: luis2.token, json: { token: `muerto-luis2-${tag}` } });
  r = await call('POST', '/devices', { token: ana.token, json: {} });
  check('dispositivo sin token 400', r.status === 400);
  r = await call('POST', '/devices', { json: { token: 'x' } });
  check('dispositivo sin sesión 401', r.status === 401);

  const fc = uuid();
  r = await call('POST', '/cases', { token: ana.token, json: { id: fc, title: 'Inspección a domicilio', openedAt: '2026-11-23T17:00:00Z' } });
  check('perito crea expediente (con su equipo)', r.status === 201 && r.body.folio === 'PF-2026-001');
  const fev = uuid();
  r = await call('POST', `/cases/${fc}/evidences`, { token: ana.token, json: { id: fev, description: 'Huella en la ventana' } });
  check('perito registra indicio', r.status === 201);
  r = await call('POST', '/cases', { token: sup.token, json: { title: 'x' } });
  check('supervisor no crea expedientes 403', r.status === 403 && r.body.error.code === 'FORBIDDEN');
  r = await call('POST', '/cases', { token: luis.token, json: { title: 'x' } });
  check('analista no crea expedientes 403', r.status === 403);

  r = await call('GET', `/cases`, { token: sup.token });
  check('supervisor ve el expediente OPEN del equipo (con perito)', r.status === 200 && r.body.length === 1 && r.body[0].status === 'OPEN' && r.body[0].expertName === 'Ana Pérez' && Array.isArray(r.body[0].assignments), JSON.stringify(r.body));
  r = await call('GET', `/cases`, { token: luis.token });
  check('analista aún no ve nada (sin asignación)', r.status === 200 && r.body.length === 0);
  r = await call('GET', `/cases/${fc}`, { token: luis.token });
  check('analista no asignado 404', r.status === 404);
  r = await call('GET', `/cases/${fc}`, { token: token2 });
  check('perito de OTRO equipo 404', r.status === 404);
  r = await call('GET', `/cases/${fc}`, { token: regToken });
  check('supervisor de OTRO equipo 404', r.status === 404);

  r = await call('POST', `/cases/${fc}/assignments`, { token: sup.token, json: { analystId: luis.user.id } });
  check('asignar un expediente abierto 409 INVALID_STATE', r.status === 409 && r.body.error.code === 'INVALID_STATE', JSON.stringify(r.body));

  pushes.length = 0;
  r = await call('POST', `/cases/${fc}/close`, { token: ana.token, json: {} });
  check('perito cierra', r.status === 200 && r.body.status === 'CLOSED');
  await new Promise((res) => setTimeout(res, 300));
  check('push al supervisor al cerrar (con caseId)', pushes.some((p) => p.tokens.includes(`tok-sup-${tag}`) && p.data.caseId === fc && p.data.type === 'CASE_CLOSED' && p.title === 'Expediente listo para asignar'), JSON.stringify(pushes));
  check('el perito no se avisa a sí mismo', !pushes.some((p) => p.tokens.includes(`tok-ana-${tag}`)));

  r = await call('POST', `/cases/${fc}/assignments`, { token: ana.token, json: { analystId: luis.user.id } });
  check('perito no asigna 403', r.status === 403);
  r = await call('POST', `/cases/${fc}/assignments`, { token: sup.token, json: { analystId: ana.user.id } });
  check('no se asigna a un perito (404 USER_NOT_FOUND)', r.status === 404 && r.body.error.code === 'USER_NOT_FOUND');
  r = await call('POST', `/cases/${fc}/assignments`, { token: sup.token, json: {} });
  check('asignar sin analystId 400', r.status === 400);
  r = await call('POST', `/cases/${fc}/assignments`, { token: regToken, json: { analystId: luis.user.id } });
  check('supervisor de otro equipo no asigna 404', r.status === 404);
  pushes.length = 0;
  r = await call('POST', `/cases/${fc}/assignments`, { token: sup.token, json: { analystId: luis.user.id } });
  check('asignar 201 y pasa a IN_ANALYSIS', r.status === 201 && r.body.status === 'IN_ANALYSIS' && r.body.assignments.length === 1 && r.body.assignments[0].analystName === 'Luis Ortega' && r.body.assignments[0].deliveredAt === null, JSON.stringify(r.body));
  await new Promise((res) => setTimeout(res, 300));
  check('push al analista con caseId', pushes.some((p) => p.tokens.includes(`tok-luis-${tag}`) && p.data.caseId === fc && p.data.type === 'CASE_ASSIGNED'), JSON.stringify(pushes));
  r = await call('POST', `/cases/${fc}/assignments`, { token: sup.token, json: { analystId: luis.user.id } });
  check('doble asignación 409 ALREADY_ASSIGNED', r.status === 409 && r.body.error.code === 'ALREADY_ASSIGNED');
  r = await call('POST', `/cases/${fc}/assignments`, { token: sup.token, json: { analystId: luis2.user.id } });
  check('segundo analista 201 (sigue IN_ANALYSIS)', r.status === 201 && r.body.status === 'IN_ANALYSIS' && r.body.assignments.length === 2);

  r = await call('GET', `/cases`, { token: luis.token });
  check('el analista ve SU expediente', r.status === 200 && r.body.length === 1 && r.body[0].id === fc);
  r = await call('GET', `/cases`, { token: luis2.token });
  check('el segundo analista también (cada quien lo suyo)', r.body.length === 1);
  r = await call('GET', `/cases/${fc}`, { token: luis.token });
  check('analista: detalle con indicios y SOLO su asignación', r.status === 200 && r.body.evidences.length === 1 && Array.isArray(r.body.evidences[0].analyses) && r.body.assignments.length === 1 && r.body.assignments[0].analystId === luis.user.id);
  r = await call('GET', `/cases/${fc}`, { token: ana.token });
  check('perito: detalle sin asignaciones ni resultados', r.status === 200 && r.body.assignments === undefined && r.body.evidences[0].analyses === undefined && r.body.status === 'IN_ANALYSIS');

  r = await call('POST', `/evidences/${fev}/analyses`, { token: sup.token, json: { type: 'x', conclusions: 'y' } });
  check('supervisor no emite resultados 403', r.status === 403);
  r = await call('POST', `/evidences/${fev}/analyses`, { token: luis.token, json: { type: 'Dactiloscopia' } });
  check('resultado sin conclusiones 400', r.status === 400);
  r = await call('POST', `/evidences/${uuid()}/analyses`, { token: luis.token, json: { type: 'x', conclusions: 'y' } });
  check('indicio inexistente 404', r.status === 404 && r.body.error.code === 'EVIDENCE_NOT_FOUND');
  r = await call('POST', `/evidences/${fev}/analyses`, { token: luis.token, json: { type: 'Dactiloscopia', conclusions: 'Huella dactilar con 12 puntos de coincidencia.' } });
  check('analista emite resultado 201', r.status === 201 && r.body.type === 'Dactiloscopia' && r.body.analystName === 'Luis Ortega', JSON.stringify(r.body));
  r = await call('GET', `/cases/${fc}`, { token: sup.token });
  check('supervisor ve el resultado y las 2 asignaciones', r.body.evidences[0].analyses.length === 1 && r.body.assignments.length === 2);
  r = await call('GET', `/cases/${fc}`, { token: luis2.token });
  check('otro analista NO ve el resultado de Luis', r.body.evidences[0].analyses.length === 0);

  r = await call('POST', `/cases/${fc}/conclude`, { token: sup.token });
  check('concluir con entregas pendientes 409 PENDING_DELIVERIES', r.status === 409 && r.body.error.code === 'PENDING_DELIVERIES' && /Luis Ortega/.test(r.body.error.message) && /Luis 2/.test(r.body.error.message), JSON.stringify(r.body));
  pushes.length = 0;
  r = await call('POST', `/cases/${fc}/deliver`, { token: sup.token });
  check('supervisor no entrega 403', r.status === 403);
  r = await call('POST', `/cases/${fc}/deliver`, { token: luis.token });
  check('analista entrega 200', r.status === 200 && r.body.assignments[0].deliveredAt, JSON.stringify(r.body));
  await new Promise((res) => setTimeout(res, 300));
  check('push al supervisor al entregar', pushes.some((p) => p.tokens.includes(`tok-sup-${tag}`) && p.data.type === 'RESULTS_DELIVERED' && /Luis Ortega/.test(p.body)), JSON.stringify(pushes));
  r = await call('POST', `/cases/${fc}/deliver`, { token: luis.token });
  check('entregar otra vez es idempotente', r.status === 200);
  r = await call('POST', `/evidences/${fev}/analyses`, { token: luis.token, json: { type: 'Balística', conclusions: 'tarde' } });
  check('tras entregar ya no emite 409', r.status === 409 && r.body.error.code === 'INVALID_STATE');
  r = await call('POST', `/cases/${fc}/conclude`, { token: sup.token });
  check('aún falta el segundo analista 409', r.status === 409 && !/Luis Ortega/.test(r.body.error.message) && /Luis 2/.test(r.body.error.message));
  await call('POST', `/cases/${fc}/deliver`, { token: luis2.token });  // entrega sin resultados (permitido)
  pushes.length = 0;
  r = await call('POST', `/cases/${fc}/conclude`, { token: ana.token });
  check('perito no concluye 403', r.status === 403);
  r = await call('POST', `/cases/${fc}/conclude`, { token: sup.token });
  check('supervisor concluye 200 CONCLUDED', r.status === 200 && r.body.status === 'CONCLUDED' && r.body.concludedAt, JSON.stringify(r.body));
  await new Promise((res) => setTimeout(res, 300));
  check('push al perito al concluir', pushes.some((p) => p.tokens.includes(`tok-ana-${tag}`) && p.data.type === 'CASE_CONCLUDED' && p.data.caseId === fc), JSON.stringify(pushes));
  r = await call('POST', `/cases/${fc}/conclude`, { token: sup.token });
  check('concluir otra vez es idempotente', r.status === 200 && r.body.status === 'CONCLUDED');
  r = await call('POST', `/cases/${fc}/assignments`, { token: sup.token, json: { analystId: luis.user.id } });
  check('concluido: no se asigna 409', r.status === 409);
  r = await call('POST', `/cases/${fc}/evidences`, { token: ana.token, json: { description: 'tarde' } });
  check('concluido: no admite indicios 409', r.status === 409 && r.body.error.code === 'CASE_CLOSED');
  r = await call('GET', `/cases?updatedSince=${encodeURIComponent('2020-01-01T00:00:00Z')}`, { token: ana.token });
  check('sincronización del perito ve el estado CONCLUDED', r.body.find((c) => c.id === fc)?.status === 'CONCLUDED');
  r = await call('GET', `/cases?status=CONCLUDED`, { token: sup.token });
  check('filtro CONCLUDED del supervisor', r.body.length === 1);

  console.log('Archivos por rol');
  const fev2 = uuid(); const fcase2 = uuid();
  await call('POST', '/cases', { token: ana.token, json: { id: fcase2, title: 'Con foto' } });
  const photo = jpeg();
  const form = new FormData(); form.append('id', fev2); form.append('photos', new Blob([photo]), 'a.jpg');
  r = await call('POST', `/cases/${fcase2}/evidences`, { token: ana.token, form });
  const photoUrl = r.body.photos[0].url;
  check('perito descarga su foto', (await call('GET', photoUrl, { token: ana.token })).status === 200);
  check('supervisor del equipo descarga', (await call('GET', photoUrl, { token: sup.token })).status === 200);
  check('analista sin asignación NO descarga (404)', (await call('GET', photoUrl, { token: luis.token })).status === 404);
  await call('POST', `/cases/${fcase2}/close`, { token: ana.token });
  await call('POST', `/cases/${fcase2}/assignments`, { token: sup.token, json: { analystId: luis.user.id } });
  check('analista asignado SÍ descarga', (await call('GET', photoUrl, { token: luis.token })).status === 200);
  check('supervisor de otro equipo NO descarga', (await call('GET', photoUrl, { token: regToken })).status === 404);

  console.log('Quitar miembros');
  r = await call('DELETE', `/teams/me/members/${sup.user.id}`, { token: sup.token });
  check('no se quita al supervisor 400', r.status === 400);
  r = await call('DELETE', `/teams/me/members/${uuid()}`, { token: sup.token });
  check('quitar a alguien inexistente 404', r.status === 404 && r.body.error.code === 'USER_NOT_FOUND');
  r = await call('DELETE', `/teams/me/members/${ana.user.id}`, { token: luis.token });
  check('analista no quita 403', r.status === 403);
  r = await call('DELETE', `/teams/me/members/${luis.user.id}`, { token: sup.token });
  check('quitar analista con expediente en análisis 204', r.status === 204);
  r = await call('GET', `/cases/${fcase2}`, { token: sup.token });
  check('expediente sin analistas vuelve a CLOSED', r.body.status === 'CLOSED' && r.body.assignments.length === 0, JSON.stringify(r.body.status));
  r = await call('GET', '/cases', { token: luis.token });
  check('quitado: NOT_IN_TEAM 403', r.status === 403 && r.body.error.code === 'NOT_IN_TEAM', JSON.stringify(r.body));
  r = await call('POST', '/auth/login', { json: { email: `luis-${tag}@test.mx`, password: 'clave-larga-1' } });
  check('quitado: login NOT_IN_TEAM 403', r.status === 403 && r.body.error.code === 'NOT_IN_TEAM');
  r = await call('POST', '/auth/logout', { token: luis.token });
  check('quitado: sí puede cerrar sesión', r.status === 204);
  r = await call('GET', '/teams/me', { token: sup.token });
  check('el equipo ya no lo lista', !r.body.members.some((m) => m.id === luis.user.id));
  r = await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'ANALYST', validDays: 7, maxUses: 5 } });
  const again = r.body;
  r = await call('POST', '/auth/join', { json: { email: `luis-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: (await call('POST', '/teams/me/invitations', { token: sup.token, json: { role: 'EXPERT', validDays: 7, maxUses: 5 } })).body.code } });
  check('volver a unirse con código de OTRO rol 400', r.status === 400);
  r = await call('POST', '/auth/join', { json: { email: `luis-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: again.code } });
  check('volver a unirse con código de su rol 200', r.status === 200 && r.body.user.role === 'ANALYST' && r.body.user.teamName === 'Servicios Periciales Zona Norte', JSON.stringify(r.body));
  r = await call('POST', '/auth/join', { json: { email: `luis-${tag}@test.mx`, password: 'clave-larga-1', inviteCode: again.code } });
  check('ya tiene equipo 409', r.status === 409 && r.body.error.code === 'ALREADY_IN_TEAM');

  console.log('Dispositivos y push');
  pushes.length = 0;
  const [rowsBefore] = await pool.query("SELECT COUNT(*) AS n FROM devices WHERE token LIKE ?", [`%${tag}`]);
  check('el dispositivo del quitado se borró (sobran los de Ana y el supervisor)', Number(rowsBefore[0].n) === 2, JSON.stringify(rowsBefore));
  // Token muerto: el envío lo reporta y la API lo borra
  const fc3 = uuid();
  await call('POST', '/cases', { token: ana.token, json: { id: fc3, title: 'Para token muerto' } });
  await call('POST', `/cases/${fc3}/close`, { token: ana.token });
  await call('POST', `/cases/${fc3}/assignments`, { token: sup.token, json: { analystId: luis2.user.id } });
  await new Promise((res) => setTimeout(res, 400));
  const [dead] = await pool.query("SELECT COUNT(*) AS n FROM devices WHERE token = ?", [`muerto-luis2-${tag}`]);
  check('token inválido reportado por FCM se elimina', Number(dead[0].n) === 0);
  r = await call('DELETE', `/devices/tok-sup-${tag}`, { token: sup.token });
  check('desasociar dispositivo 204', r.status === 204);
  r = await call('DELETE', `/devices/tok-sup-${tag}`, { token: sup.token });
  check('desasociar otra vez es idempotente', r.status === 204);
  pushes.length = 0;
  await call('POST', '/cases', { token: ana.token, json: { title: 'Sin aviso' } });
  const c4 = (await call('GET', '/cases', { token: ana.token })).body.find((c) => c.title === 'Sin aviso');
  await call('POST', `/cases/${c4.id}/close`, { token: ana.token });
  await new Promise((res) => setTimeout(res, 300));
  check('sin dispositivos no hay push (y no falla)', pushes.length === 0);
  // Un teléfono compartido: el token pasa al nuevo usuario
  await call('POST', '/devices', { token: ana.token, json: { token: `shared-${tag}` } });
  await call('POST', '/devices', { token: sup.token, json: { token: `shared-${tag}` } });
  const [shared] = await pool.query('SELECT u.role FROM devices d JOIN users u ON u.id = d.user_id WHERE d.token = ?', [`shared-${tag}`]);
  check('el token se reasigna al último usuario que inició sesión', shared.length === 1 && shared[0].role === 'SUPERVISOR');

  console.log('Contáctame');
  r = await call('POST', '/contact', { json: { message: 'Hola, quiero una demo' } });
  check('sin sesión exige nombre y correo 400', r.status === 400);
  r = await call('POST', '/contact', { json: { name: 'Visita', email: 'visita@test.mx', subject: 'Demo', message: 'Hola, quiero una demo de la app' } });
  check('contacto sin sesión 201', r.status === 201 && r.body.id, JSON.stringify(r.body));
  r = await call('POST', '/contact', { token: ana.token, json: { subject: 'Duda', message: 'No me llega el aviso' } });
  check('contacto con sesión 201 (usa nombre y correo de la cuenta)', r.status === 201);
  const [msgs] = await pool.query('SELECT name, email, user_id FROM contact_messages WHERE email IN (?, ?) ORDER BY created_at', ['visita@test.mx', expEmail]);
  check('mensajes guardados y asociados al usuario', msgs.length === 2 && msgs[0].user_id === null && msgs[1].user_id === ana.user.id && msgs[1].name === 'Ana Pérez', JSON.stringify(msgs));
  r = await call('POST', '/contact', { json: { name: 'V', email: 'visita@test.mx', message: '' } });
  check('mensaje vacío 400', r.status === 400);
  r = await call('POST', '/contact', { token: 'basura', json: { message: 'hola hola' } });
  check('token inválido en contacto 401', r.status === 401);

  server.close();
  await pool.end();
  console.log(`\n${total - failures}/${total} pruebas correctas`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
