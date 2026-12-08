// Notificaciones push con Firebase Admin SDK. Es "mejor esfuerzo": si Firebase no está configurado,
// o falla, la petición que la originó NO falla (solo se registra en el log).
const fs = require('fs');
const config = require('../config');
const devicesRepo = require('../repositories/devices.repository');

const DEAD_TOKEN_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

let sender; // (tokens, message) => Promise<{ invalidTokens: string[] }>

function buildFirebaseSender() {
  const { serviceAccountPath, serviceAccountBase64, channelId } = config.firebase;
  let account = null;
  if (serviceAccountBase64) account = JSON.parse(Buffer.from(serviceAccountBase64, 'base64').toString('utf8'));
  else if (serviceAccountPath) account = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));
  if (!account) return null;

  const admin = require('firebase-admin'); // se carga solo si hay credenciales
  const app = admin.initializeApp({ credential: admin.credential.cert(account) });
  const messaging = admin.messaging(app);
  console.log('Push: Firebase Admin SDK activo.');
  return async (tokens, { title, body, data }) => {
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data,
      android: { priority: 'high', notification: { channelId } },
    });
    const invalidTokens = [];
    response.responses.forEach((r, i) => {
      if (!r.success && DEAD_TOKEN_CODES.has(r.error?.code)) invalidTokens.push(tokens[i]);
      else if (!r.success) console.error('Push: fallo al enviar:', r.error?.code);
    });
    return { invalidTokens };
  };
}

function getSender() {
  if (sender === undefined) {
    try {
      sender = buildFirebaseSender();
    } catch (error) {
      console.error('Push: no se pudo iniciar Firebase:', error.message);
      sender = null;
    }
    if (!sender) console.log('Push: desactivado (sin FIREBASE_SERVICE_ACCOUNT_PATH o FIREBASE_SERVICE_ACCOUNT_BASE64).');
  }
  return sender;
}

// Solo para pruebas: reemplaza el envío real.
const setSender = (fn) => { sender = fn; };

// Avisa a los dispositivos de [userIds]. Los valores de [data] deben ser texto (regla de FCM).
async function notifyUsers(userIds, { title, body, data = {} }) {
  try {
    const send = getSender();
    if (!send) return;
    const tokens = await devicesRepo.tokensOfUsers([...new Set(userIds)]);
    if (tokens.length === 0) return;
    const textData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]));
    for (let i = 0; i < tokens.length; i += 500) { // FCM admite hasta 500 tokens por envío
      const { invalidTokens } = await send(tokens.slice(i, i + 500), { title, body, data: textData });
      if (invalidTokens?.length) await devicesRepo.removeTokens(invalidTokens);
    }
  } catch (error) {
    console.error('Push: error:', error.message);
  }
}

module.exports = { notifyUsers, setSender };
