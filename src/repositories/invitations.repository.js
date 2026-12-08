const { query } = require('./database');

const insert = (i, connection) =>
  query(
    `INSERT INTO invitations (id, team_id, code, role, max_uses, used_count, expires_at, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [i.id, i.teamId, i.code, i.role, i.maxUses, i.expiresAt, i.createdBy, i.now],
    connection
  );

const WITH_TEAM = `SELECT i.*, t.name AS team_name FROM invitations i JOIN teams t ON t.id = i.team_id`;

const findByCode = async (code, connection) =>
  (await query(`${WITH_TEAM} WHERE i.code = ?`, [code], connection))[0] ?? null;

// Dentro de una transacción: bloquea la invitación para que dos registros simultáneos no excedan los usos.
const findByCodeForUpdate = async (code, connection) =>
  (await query(`${WITH_TEAM} WHERE i.code = ? FOR UPDATE`, [code], connection))[0] ?? null;

const listByTeam = (teamId) =>
  query('SELECT * FROM invitations WHERE team_id = ? ORDER BY created_at DESC LIMIT 100', [teamId]);

const findInTeam = async (teamId, id) =>
  (await query('SELECT * FROM invitations WHERE id = ? AND team_id = ?', [id, teamId]))[0] ?? null;

const revoke = (id, now) => query('UPDATE invitations SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?', [now, id]);

const addUse = (id, connection) => query('UPDATE invitations SET used_count = used_count + 1 WHERE id = ?', [id], connection);

const countActive = async (teamId, now) =>
  Number((await query(
    'SELECT COUNT(*) AS n FROM invitations WHERE team_id = ? AND revoked_at IS NULL AND expires_at > ? AND used_count < max_uses',
    [teamId, now]
  ))[0].n);

module.exports = { insert, findByCode, findByCodeForUpdate, listByTeam, findInTeam, revoke, addUse, countActive };
