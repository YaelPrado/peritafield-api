require('dotenv').config();
const path = require('path');

const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) {
  throw new Error('Falta JWT_SECRET en el archivo .env o es demasiado corto (mínimo 32 caracteres).');
}

// TRUST_PROXY: cuántos proxys hay delante de la API (1 con Caddy o Nginx). Vacío = ninguno.
// Sin esto, detrás de un proxy todas las peticiones parecen venir de la misma IP y el límite
// de intentos bloquearía a todos a la vez.
function readTrustProxy(value) {
  if (value === undefined || value.trim() === '' || value.trim() === 'false') return false;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text);
  if (text === 'true') {
    throw new Error('TRUST_PROXY=true confía en cualquier IP. Usa el número de proxys (por ejemplo 1).');
  }
  return text;
}

const positive = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
const MB = 1024 * 1024;

module.exports = {
  port: Number(process.env.PORT) || 3000,
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    name: process.env.DB_NAME || 'peritafield_db',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  },
  jwt: {
    secret,
    expires: process.env.JWT_EXPIRES || '30m',
    refreshDays: positive(process.env.REFRESH_DAYS, 30),
  },
  authAttemptsLimit: positive(process.env.AUTH_ATTEMPTS_LIMIT, 30),
  trustProxy: readTrustProxy(process.env.TRUST_PROXY),
  // Notificaciones push (Firebase Admin SDK). La cuenta de servicio va en el SERVIDOR, nunca en la app ni en el repositorio.
  firebase: {
    serviceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '',
    serviceAccountBase64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '',
    channelId: process.env.FCM_CHANNEL_ID || 'case_flow',
  },
  logRequests: process.env.LOG_REQUESTS !== 'false',
  uploads: {
    dir: path.resolve(process.env.UPLOADS_DIR || './uploads'),
    maxPhotoBytes: positive(process.env.MAX_PHOTO_MB, 15) * MB,
    maxAudioBytes: positive(process.env.MAX_AUDIO_MB, 25) * MB,
    maxPhotos: positive(process.env.MAX_PHOTOS_PER_EVIDENCE, 10),
  },
};
