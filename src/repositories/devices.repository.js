const crypto = require('crypto');
const { query } = require('./database');

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Un token pertenece a un solo usuario: si alguien más inicia sesión en el mismo teléfono, se reasigna.
const upsert = ({ id, userId, token, platform, now }) =>
  query(
    `INSERT INTO devices (id, user_id, token, token_hash, platform, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), updated_at = VALUES(updated_at)`,
    [id, userId, token, hash(token), platform, now, now]
  );

const remove = (userId, token) => query('DELETE FROM devices WHERE user_id = ? AND token_hash = ?', [userId, hash(token)]);

const removeAllOfUser = (userId, connection) => query('DELETE FROM devices WHERE user_id = ?', [userId], connection);

const removeTokens = (tokens) => (tokens.length ? query('DELETE FROM devices WHERE token_hash IN (?)', [tokens.map(hash)]) : Promise.resolve());

const tokensOfUsers = async (userIds) =>
  userIds.length ? (await query('SELECT token FROM devices WHERE user_id IN (?)', [userIds])).map((r) => r.token) : [];

module.exports = { upsert, remove, removeAllOfUser, removeTokens, tokensOfUsers };
