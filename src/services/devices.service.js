const crypto = require('crypto');
const v = require('../utils/validation');
const { nowForDb } = require('../utils/dates');
const devicesRepo = require('../repositories/devices.repository');

// Asocia el token de FCM al usuario (al iniciar sesión). Repetirlo no duplica: se actualiza.
async function register(user, data) {
  const token = v.requiredText(data.token, 'token', 512);
  const platform = v.optionalOption(data.platform ?? undefined, 'platform', ['ANDROID', 'IOS']) ?? 'ANDROID';
  await devicesRepo.upsert({ id: crypto.randomUUID(), userId: user.id, token, platform, now: nowForDb() });
}

// Desasocia al cerrar sesión. Idempotente.
const unregister = (user, token) => devicesRepo.remove(user.id, token);

module.exports = { register, unregister };
