const { invalidData } = require('./errors');

const CASE_STATUSES = ['OPEN', 'CLOSED', 'IN_ANALYSIS', 'CONCLUDED'];
const ROLES = ['EXPERT', 'SUPERVISOR', 'ANALYST'];
const PASSWORD_MAX_BYTES = 72; // límite de bcrypt
const CLOCK_TOLERANCE_MS = 5 * 60 * 1000; // un reloj de teléfono puede ir unos minutos adelantado
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const FOLIO = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,29}$/;
const NUMBER = /^-?\d+(\.\d+)?$/;

// Cuerpo de la petición, o un objeto vacío si no vino ninguno.
function body(req) {
  const data = req.body;
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

const isEmpty = (value) => value === undefined || value === null || value === '';

function requiredText(value, field, max) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidData(`El campo ${field} es obligatorio.`);
  }
  if (value.trim().length > max) {
    throw invalidData(`El campo ${field} admite hasta ${max} caracteres.`);
  }
  return value.trim();
}

function optionalText(value, field, max) {
  return isEmpty(value) ? null : requiredText(value, field, max);
}

// UUID opcional (lo genera la app para poder reintentar sin duplicar). Devuelve null si no viene.
function optionalUuid(value, field) {
  if (isEmpty(value)) return null;
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw invalidData(`El campo ${field} debe ser un UUID.`);
  }
  return value.toLowerCase();
}

function folio(value) {
  if (isEmpty(value)) return null;
  if (typeof value !== 'string' || !FOLIO.test(value.trim())) {
    throw invalidData('El folio solo admite letras, números y los símbolos . _ / - (máximo 30 caracteres).');
  }
  return value.trim();
}

// Fecha ISO 8601 con zona horaria. Devuelve un Date, o null si no viene.
function optionalDateTime(value, field, { allowFuture = false } = {}) {
  if (isEmpty(value)) return null;
  const date = typeof value === 'string' && ISO_DATE.test(value) ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) {
    throw invalidData(`El campo ${field} debe ser una fecha ISO 8601 con zona horaria, por ejemplo 2026-11-23T22:38:00Z.`);
  }
  if (!allowFuture && date.getTime() > Date.now() + CLOCK_TOLERANCE_MS) {
    throw invalidData(`El campo ${field} no puede estar en el futuro.`);
  }
  return date;
}

// Acepta números o texto numérico (los formularios multipart mandan todo como texto).
function optionalNumber(value, field, min, max) {
  if (isEmpty(value)) return null;
  const number = typeof value === 'number' ? value : typeof value === 'string' && NUMBER.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(number) || number < min || number > max) {
    throw invalidData(`El campo ${field} debe ser un número entre ${min} y ${max}.`);
  }
  return number;
}

function optionalInteger(value, field, min, max) {
  const number = optionalNumber(value, field, min, max);
  if (number !== null && !Number.isInteger(number)) throw invalidData(`El campo ${field} debe ser un entero.`);
  return number;
}

// Ubicación: latitud y longitud van juntas; la precisión (en metros) es opcional.
function location(data) {
  const latitude = optionalNumber(data.latitude, 'latitude', -90, 90);
  const longitude = optionalNumber(data.longitude, 'longitude', -180, 180);
  const accuracy = optionalNumber(data.accuracy, 'accuracy', 0, 100000);
  if ((latitude === null) !== (longitude === null)) {
    throw invalidData('latitude y longitude deben enviarse juntas.');
  }
  if (latitude === null && accuracy !== null) {
    throw invalidData('accuracy solo se acepta junto con latitude y longitude.');
  }
  return { latitude, longitude, accuracy };
}

// Rumbo en grados (0 a 360). 360 se guarda como 0.
function heading(value) {
  const degrees = optionalNumber(value, 'heading', 0, 360);
  return degrees === null ? null : degrees % 360;
}

function option(value, field, allowed) {
  if (!allowed.includes(value)) throw invalidData(`El campo ${field} debe ser uno de: ${allowed.join(', ')}.`);
  return value;
}

function optionalOption(value, field, allowed) {
  return value === undefined ? null : option(value, field, allowed);
}

// Entero de la URL (por ejemplo ?page=2). Si no viene, devuelve null.
function queryInteger(value, field, min, max) {
  if (value === undefined) return null;
  const number = typeof value === 'string' && /^\d{1,9}$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(number) || number < min || number > max) {
    throw invalidData(`El parámetro ${field} debe ser un entero entre ${min} y ${max}.`);
  }
  return number;
}

function email(value) {
  const text = requiredText(value, 'email', 100).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) throw invalidData('El correo no tiene un formato válido.');
  return text;
}

function passwordPresent(value) {
  if (typeof value !== 'string' || value.length === 0) throw invalidData('El campo password es obligatorio.');
  if (Buffer.byteLength(value, 'utf8') > PASSWORD_MAX_BYTES) throw invalidData('La contraseña es demasiado larga.');
  return value;
}

// Contraseña nueva: entre 8 caracteres y el límite de bcrypt.
function newPassword(value) {
  passwordPresent(value);
  if (value.length < 8) throw invalidData('La contraseña debe tener al menos 8 caracteres.');
  return value;
}

// Lista de textos que puede llegar como un solo texto o como campo repetido (multipart).
function textList(value, field, max) {
  if (isEmpty(value)) return [];
  const items = Array.isArray(value) ? value : [value];
  return items.map((item) => requiredText(item, field, max));
}

module.exports = {
  CASE_STATUSES,
  ROLES,
  PASSWORD_MAX_BYTES,
  UUID,
  body,
  requiredText,
  optionalText,
  optionalUuid,
  folio,
  optionalDateTime,
  optionalNumber,
  optionalInteger,
  location,
  heading,
  option,
  optionalOption,
  queryInteger,
  email,
  passwordPresent,
  newPassword,
  textList,
};
