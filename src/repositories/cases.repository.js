const { query } = require('./database');

const WITH_COUNTS = `
  SELECT c.*, u.name AS expert_name,
    (SELECT COUNT(*) FROM evidences e WHERE e.case_id = c.id) AS evidence_count,
    (SELECT COUNT(*) FROM evidence_files f JOIN evidences e ON e.id = f.evidence_id
       WHERE e.case_id = c.id AND f.kind = 'PHOTO') AS photo_count,
    (SELECT COUNT(*) FROM evidence_files f JOIN evidences e ON e.id = f.evidence_id
       WHERE e.case_id = c.id AND f.kind = 'AUDIO') AS audio_count
  FROM forensic_cases c JOIN users u ON u.id = c.expert_id`;

// Qué expedientes ve cada rol (la autorización por datos vive aquí, no en las rutas):
//  - perito: los suyos · supervisor: los de su equipo · analista: los de su equipo que se le asignaron.
function scope(user) {
  if (user.role === 'EXPERT') return { sql: 'c.expert_id = ?', params: [user.id] };
  if (user.role === 'SUPERVISOR') return { sql: 'c.team_id = ?', params: [user.teamId] };
  return {
    sql: 'c.team_id = ? AND EXISTS (SELECT 1 FROM case_assignments a WHERE a.case_id = c.id AND a.analyst_id = ?)',
    params: [user.teamId, user.id],
  };
}

function list(user, { status, updatedSince, limit, offset }) {
  const s = scope(user);
  const where = [s.sql];
  const params = [...s.params];
  if (status) { where.push('c.status = ?'); params.push(status); }
  if (updatedSince) { where.push('c.updated_at > ?'); params.push(updatedSince); }
  params.push(limit, offset);
  return query(
    `${WITH_COUNTS} WHERE ${where.join(' AND ')} ORDER BY c.opened_at DESC, c.created_at DESC LIMIT ? OFFSET ?`,
    params
  );
}

// Expediente visible para el usuario (con contadores), o null si no existe o no le corresponde.
const findVisible = async (user, id, connection) => {
  const s = scope(user);
  return (await query(`${WITH_COUNTS} WHERE c.id = ? AND ${s.sql}`, [id, ...s.params], connection))[0] ?? null;
};

// Solo el perito dueño (para crear indicios, cerrar...).
const findOwned = async (expertId, id, connection) =>
  (await query(`${WITH_COUNTS} WHERE c.id = ? AND c.expert_id = ?`, [id, expertId], connection))[0] ?? null;

const findAnyById = async (id, connection) =>
  (await query('SELECT id, expert_id FROM forensic_cases WHERE id = ?', [id], connection))[0] ?? null;

const lockStatus = async (id, connection) =>
  (await query('SELECT status, team_id, expert_id, folio, title FROM forensic_cases WHERE id = ? FOR UPDATE', [id], connection))[0] ?? null;

async function nextFolioNumber(expertId, year, connection) {
  const prefix = `PF-${year}-`;
  const rows = await query(
    `SELECT MAX(CAST(SUBSTRING(folio, ?) AS UNSIGNED)) AS last
       FROM forensic_cases WHERE expert_id = ? AND folio REGEXP ?`,
    [prefix.length + 1, expertId, `^PF-${year}-[0-9]+$`],
    connection
  );
  return Number(rows[0].last ?? 0) + 1;
}

const insert = (c, connection) =>
  query(
    `INSERT INTO forensic_cases
       (id, expert_id, team_id, folio, title, description, status, opened_at, latitude, longitude, accuracy_m, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?, ?)`,
    [c.id, c.expertId, c.teamId, c.folio, c.title, c.description, c.openedAt, c.latitude, c.longitude, c.accuracy, c.now, c.now],
    connection
  );

const close = (id, closedAt, now, connection) =>
  query("UPDATE forensic_cases SET status = 'CLOSED', closed_at = ?, updated_at = ? WHERE id = ?", [closedAt, now, id], connection);

const setStatus = (id, status, now, connection) =>
  query('UPDATE forensic_cases SET status = ?, updated_at = ? WHERE id = ?', [status, now, id], connection);

const conclude = (id, now, connection) =>
  query("UPDATE forensic_cases SET status = 'CONCLUDED', concluded_at = ?, updated_at = ? WHERE id = ?", [now, now, id], connection);

const touch = (id, now, connection) =>
  query('UPDATE forensic_cases SET updated_at = ? WHERE id = ?', [now, id], connection);

module.exports = {
  list, findVisible, findOwned, findAnyById, lockStatus, nextFolioNumber, insert, close, setStatus, conclude, touch,
};
