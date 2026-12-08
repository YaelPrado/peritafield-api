const { query } = require('./database');

// Supervisor ve todos los resultados; el analista, solo los suyos.
const listByCase = (caseId, analystId) =>
  query(
    `SELECT n.*, u.name AS analyst_name FROM analyses n
       JOIN evidences e ON e.id = n.evidence_id
       JOIN users u ON u.id = n.analyst_id
      WHERE e.case_id = ? ${analystId ? 'AND n.analyst_id = ?' : ''} ORDER BY n.created_at`,
    analystId ? [caseId, analystId] : [caseId]
  );

const insert = (a, connection) =>
  query('INSERT INTO analyses (id, evidence_id, analyst_id, type, conclusions, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [a.id, a.evidenceId, a.analystId, a.type, a.conclusions, a.now], connection);

const findById = async (id, connection) =>
  (await query('SELECT n.*, u.name AS analyst_name FROM analyses n JOIN users u ON u.id = n.analyst_id WHERE n.id = ?', [id], connection))[0] ?? null;

module.exports = { listByCase, insert, findById };
