const { query } = require('./database');

const WITH_TEAM = `SELECT u.*, t.name AS team_name FROM users u LEFT JOIN teams t ON t.id = u.team_id`;

const findByEmail = async (email, connection) =>
  (await query(`${WITH_TEAM} WHERE u.email = ?`, [email], connection))[0] ?? null;

const findById = async (id, connection) =>
  (await query(`${WITH_TEAM} WHERE u.id = ?`, [id], connection))[0] ?? null;

const create = (u, connection) =>
  query(
    `INSERT INTO users (id, name, email, password_hash, role, team_id, joined_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [u.id, u.name, u.email, u.passwordHash, u.role, u.teamId ?? null, u.teamId ? u.createdAt : null, u.createdAt],
    connection
  );

// Miembros del equipo (opcionalmente solo de un rol), ordenados por rol y nombre.
const listByTeam = (teamId, role) =>
  query(
    `SELECT * FROM users WHERE team_id = ? ${role ? 'AND role = ?' : ''}
      ORDER BY FIELD(role, 'SUPERVISOR', 'EXPERT', 'ANALYST'), name`,
    role ? [teamId, role] : [teamId]
  );

const findInTeam = async (teamId, id, connection) =>
  (await query('SELECT * FROM users WHERE id = ? AND team_id = ?', [id, teamId], connection))[0] ?? null;

const setTeam = (id, teamId, joinedAt, connection) =>
  query('UPDATE users SET team_id = ?, joined_at = ? WHERE id = ?', [teamId, joinedAt, id], connection);

const supervisorsOfTeam = (teamId) => query("SELECT id, name FROM users WHERE team_id = ? AND role = 'SUPERVISOR'", [teamId]);

module.exports = { findByEmail, findById, create, listByTeam, findInTeam, setTeam, supervisorsOfTeam };
