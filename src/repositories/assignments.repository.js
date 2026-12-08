const { query } = require('./database');

const listByCases = (caseIds) =>
  caseIds.length === 0
    ? Promise.resolve([])
    : query(
        `SELECT a.*, u.name AS analyst_name FROM case_assignments a JOIN users u ON u.id = a.analyst_id
          WHERE a.case_id IN (?) ORDER BY a.assigned_at`,
        [caseIds]
      );

const find = async (caseId, analystId, connection) =>
  (await query('SELECT * FROM case_assignments WHERE case_id = ? AND analyst_id = ?', [caseId, analystId], connection))[0] ?? null;

const insert = (a, connection) =>
  query('INSERT INTO case_assignments (case_id, analyst_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)',
    [a.caseId, a.analystId, a.assignedBy, a.now], connection);

const markDelivered = (caseId, analystId, now, connection) =>
  query('UPDATE case_assignments SET delivered_at = COALESCE(delivered_at, ?) WHERE case_id = ? AND analyst_id = ?',
    [now, caseId, analystId], connection);

// Nombres de quienes aún no entregan (para el mensaje de "faltan entregas").
const pendingNames = async (caseId, connection) =>
  (await query(
    `SELECT u.name FROM case_assignments a JOIN users u ON u.id = a.analyst_id
      WHERE a.case_id = ? AND a.delivered_at IS NULL ORDER BY u.name`, [caseId], connection)).map((r) => r.name);

const countByCase = async (caseId, connection) =>
  Number((await query('SELECT COUNT(*) AS n FROM case_assignments WHERE case_id = ?', [caseId], connection))[0].n);

// Al quitar a un analista del equipo se borran sus asignaciones sin entregar. Devuelve los expedientes afectados.
async function deleteUndelivered(analystId, connection) {
  const rows = await query('SELECT case_id FROM case_assignments WHERE analyst_id = ? AND delivered_at IS NULL', [analystId], connection);
  if (rows.length) await query('DELETE FROM case_assignments WHERE analyst_id = ? AND delivered_at IS NULL', [analystId], connection);
  return rows.map((r) => r.case_id);
}

module.exports = { listByCases, find, insert, markDelivered, pendingNames, countByCase, deleteUndelivered };
