const crypto = require('crypto');
const errors = require('../utils/errors');
const v = require('../utils/validation');
const { toDb, nowForDb, toMillis } = require('../utils/dates');
const { caseToJson, evidenceToJson, assignmentToJson } = require('../utils/mappers');
const casesRepo = require('../repositories/cases.repository');
const evidencesRepo = require('../repositories/evidences.repository');
const assignmentsRepo = require('../repositories/assignments.repository');
const analysesRepo = require('../repositories/analyses.repository');
const usersRepo = require('../repositories/users.repository');
const { withTransaction, isDuplicate } = require('../repositories/database');
const push = require('./push.service');

// Perito: no ve asignaciones ni resultados. Supervisor: todo. Analista: solo lo suyo.
const showsReview = (user) => user.role !== 'EXPERT';

async function withAssignments(user, rows) {
  const items = rows.map(caseToJson);
  if (!showsReview(user) || items.length === 0) return items;
  const all = await assignmentsRepo.listByCases(items.map((c) => c.id));
  return items.map((c) => ({
    ...c,
    assignments: all.filter((a) => a.case_id === c.id && (user.role === 'SUPERVISOR' || a.analyst_id === user.id)).map(assignmentToJson),
  }));
}

async function list(user, query) {
  const status = v.optionalOption(query.status, 'status', v.CASE_STATUSES);
  const updatedSince = v.optionalDateTime(query.updatedSince, 'updatedSince', { allowFuture: true });
  const limit = v.queryInteger(query.limit, 'limit', 1, 1000) ?? 1000;
  const offset = v.queryInteger(query.offset, 'offset', 0, 1_000_000) ?? 0;
  const rows = await casesRepo.list(user, { status, updatedSince: updatedSince && toDb(updatedSince), limit, offset });
  return withAssignments(user, rows);
}

async function get(user, caseId) {
  const row = await casesRepo.findVisible(user, caseId);
  if (!row) throw errors.caseNotFound();
  const { evidences, files } = await evidencesRepo.listByCase(caseId);
  const [base] = await withAssignments(user, [row]);
  const analyses = showsReview(user) ? await analysesRepo.listByCase(caseId, user.role === 'ANALYST' ? user.id : null) : null;
  return {
    ...base,
    evidences: evidences.map((e) =>
      evidenceToJson(e, files.filter((f) => f.evidence_id === e.id), analyses && analyses.filter((a) => a.evidence_id === e.id))),
  };
}

// Crear es idempotente: si la app reintenta con el mismo id, devuelve el expediente ya creado (200).
async function create(user, data) {
  const id = v.optionalUuid(data.id, 'id') ?? crypto.randomUUID();
  const title = v.requiredText(data.title, 'title', 150);
  const description = v.optionalText(data.description, 'description', 5000);
  const requestedFolio = v.folio(data.folio);
  const openedAt = v.optionalDateTime(data.openedAt, 'openedAt') ?? new Date();
  const { latitude, longitude, accuracy } = v.location(data);

  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await casesRepo.findAnyById(id);
    if (existing) {
      if (existing.expert_id !== user.id) throw errors.idInUse();
      return { created: false, case: caseToJson(await casesRepo.findOwned(user.id, id)) };
    }
    try {
      await withTransaction(async (connection) => {
        const folio = requestedFolio
          ?? `PF-${openedAt.getUTCFullYear()}-${String(await casesRepo.nextFolioNumber(user.id, openedAt.getUTCFullYear(), connection)).padStart(3, '0')}`;
        await casesRepo.insert(
          { id, expertId: user.id, teamId: user.teamId, folio, title, description, openedAt: toDb(openedAt), latitude, longitude, accuracy, now: nowForDb() },
          connection
        );
      });
      return { created: true, case: caseToJson(await casesRepo.findOwned(user.id, id)) };
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      if (/uq_cases_expert_folio/.test(error.message) && requestedFolio) throw errors.folioInUse();
      // Otro choque (folio generado al mismo tiempo, o mismo id): se reintenta.
    }
  }
  throw errors.folioInUse();
}

// Cerrar es idempotente: si ya estaba cerrado (o más adelante), devuelve el expediente tal cual.
async function close(user, caseId, data) {
  const requestedClosedAt = v.optionalDateTime(data.closedAt, 'closedAt');
  const current = await casesRepo.findOwned(user.id, caseId);
  if (!current) throw errors.caseNotFound();
  if (requestedClosedAt && requestedClosedAt.getTime() < toMillis(current.opened_at)) {
    throw errors.invalidData('closedAt no puede ser anterior a la apertura del expediente.');
  }
  let transitioned = false;
  await withTransaction(async (connection) => {
    const locked = await casesRepo.lockStatus(caseId, connection);
    if (locked.status === 'OPEN') {
      await casesRepo.close(caseId, toDb(requestedClosedAt ?? new Date()), nowForDb(), connection);
      transitioned = true;
    }
  });
  if (transitioned) {
    // Aviso al supervisor del equipo (no bloquea la respuesta).
    usersRepo.supervisorsOfTeam(user.teamId).then((sups) =>
      push.notifyUsers(sups.map((s) => s.id), {
        title: 'Expediente listo para asignar',
        body: `${current.folio} · ${current.title}`,
        data: { type: 'CASE_CLOSED', caseId },
      })
    ).catch(() => {});
  }
  return caseToJson(await casesRepo.findOwned(user.id, caseId));
}

module.exports = { list, get, create, close };
