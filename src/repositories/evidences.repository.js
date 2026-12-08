const { query } = require('./database');

const listByCase = async (caseId) => {
  const evidences = await query(
    'SELECT * FROM evidences WHERE case_id = ? ORDER BY captured_at ASC, created_at ASC', [caseId]);
  const files = await query(
    `SELECT f.* FROM evidence_files f JOIN evidences e ON e.id = f.evidence_id
      WHERE e.case_id = ? ORDER BY f.kind, f.position`, [caseId]);
  return { evidences, files };
};

const findById = async (id, connection) =>
  (await query('SELECT * FROM evidences WHERE id = ?', [id], connection))[0] ?? null;

const filesOf = (evidenceId, connection) =>
  query('SELECT * FROM evidence_files WHERE evidence_id = ? ORDER BY kind, position', [evidenceId], connection);

const insert = (e, connection) =>
  query(
    `INSERT INTO evidences
       (id, case_id, captured_at, latitude, longitude, accuracy_m, heading_deg, description, audio_duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [e.id, e.caseId, e.capturedAt, e.latitude, e.longitude, e.accuracy, e.heading, e.description, e.audioDurationMs, e.now],
    connection
  );

const insertFile = (f, connection) =>
  query(
    `INSERT INTO evidence_files (id, evidence_id, kind, position, storage_path, mime_type, size_bytes, sha256)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [f.id, f.evidenceId, f.kind, f.position, f.storagePath, f.mimeType, f.sizeBytes, f.sha256],
    connection
  );

// Archivo visible si el expediente le corresponde al usuario (perito dueño, supervisor del equipo o analista asignado).
const findFileVisible = async (user, fileId) => {
  const rule = user.role === 'EXPERT'
    ? ['c.expert_id = ?', [user.id]]
    : user.role === 'SUPERVISOR'
      ? ['c.team_id = ?', [user.teamId]]
      : ['c.team_id = ? AND EXISTS (SELECT 1 FROM case_assignments a WHERE a.case_id = c.id AND a.analyst_id = ?)', [user.teamId, user.id]];
  return (await query(
    `SELECT f.* FROM evidence_files f
       JOIN evidences e ON e.id = f.evidence_id
       JOIN forensic_cases c ON c.id = e.case_id
      WHERE f.id = ? AND ${rule[0]}`, [fileId, ...rule[1]]))[0] ?? null;
};

// Indicio con los datos de su expediente (para validar permisos y etapa al registrar un análisis).
const findWithCase = async (id, connection) =>
  (await query(
    `SELECT e.*, c.status AS case_status, c.team_id AS case_team_id, c.folio AS case_folio, c.expert_id AS case_expert_id
       FROM evidences e JOIN forensic_cases c ON c.id = e.case_id WHERE e.id = ?`, [id], connection))[0] ?? null;

module.exports = { listByCase, findById, filesOf, insert, insertFile, findFileVisible, findWithCase };
