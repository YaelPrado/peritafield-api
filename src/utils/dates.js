// MySQL guarda las fechas con hora como "AAAA-MM-DD HH:MM:SS.mmm" (en UTC).
// La API las entrega en ISO 8601 UTC con milisegundos: "2026-11-23T22:38:00.123Z".

const toDb = (date) => date.toISOString().slice(0, 23).replace('T', ' ');
const nowForDb = () => toDb(new Date());
const toIso = (dbValue) => (dbValue == null ? null : `${String(dbValue).replace(' ', 'T').slice(0, 23)}Z`);
const toMillis = (dbValue) => Date.parse(`${String(dbValue).replace(' ', 'T')}Z`);

module.exports = { toDb, nowForDb, toIso, toMillis };
