const { query } = require('./database');

const create = (s) =>
  query(
    `INSERT INTO sessions (id, user_id, refresh_hash, created_at, rotated_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [s.id, s.userId, s.refreshHash, s.now, s.now, s.expiresAt]
  );

const findById = async (id) => (await query('SELECT * FROM sessions WHERE id = ?', [id]))[0] ?? null;

// Dentro de una transacción: bloquea la fila para que dos renovaciones simultáneas no se pisen.
const findByRefreshHashForUpdate = async (hash, connection) =>
  (await query('SELECT * FROM sessions WHERE refresh_hash = ? FOR UPDATE', [hash], connection))[0] ?? null;

const findByPrevHashForUpdate = async (hash, connection) =>
  (await query('SELECT * FROM sessions WHERE refresh_prev_hash = ? FOR UPDATE', [hash], connection))[0] ?? null;

const rotate = (id, { newHash, prevHash, now }, connection) =>
  query('UPDATE sessions SET refresh_hash = ?, refresh_prev_hash = ?, rotated_at = ? WHERE id = ?',
    [newHash, prevHash, now, id], connection);

const revoke = (id, now, connection) =>
  query('UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?', [now, id], connection);

const deleteOld = (now) =>
  query('DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)', [now, now]);

module.exports = { create, findById, findByRefreshHashForUpdate, findByPrevHashForUpdate, rotate, revoke, deleteOld };
