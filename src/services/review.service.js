// Etapas posteriores al cierre: asignar analista, resultados, entrega del analista y conclusión del supervisor.
//   OPEN --(perito cierra)--> CLOSED --(1ª asignación)--> IN_ANALYSIS --(supervisor concluye)--> CONCLUDED
const crypto = require('crypto');
const errors = require('../utils/errors');
const v = require('../utils/validation');
const { nowForDb } = require('../utils/dates');
const { analysisToJson } = require('../utils/mappers');
const casesRepo = require('../repositories/cases.repository');
const evidencesRepo = require('../repositories/evidences.repository');
const assignmentsRepo = require('../repositories/assignments.repository');
const analysesRepo = require('../repositories/analyses.repository');
const usersRepo = require('../repositories/users.repository');
const { withTransaction, isDuplicate } = require('../repositories/database');
const push = require('./push.service');

const caseOfTeam = async (user, caseId, connection) => {
  const locked = await casesRepo.lockStatus(caseId, connection);
  if (!locked || locked.team_id !== user.teamId) throw errors.caseNotFound();
  return locked;
};

// Supervisor: asigna un analista de su equipo. La primera asignación pasa el expediente a "En análisis".
async function assign(user, caseId, data) {
  const analystId = v.optionalUuid(data.analystId, 'analystId');
  if (!analystId) throw errors.invalidData('El campo analystId es obligatorio.');
  let info;
  await withTransaction(async (connection) => {
    const locked = await caseOfTeam(user, caseId, connection);
    const analyst = await usersRepo.findInTeam(user.teamId, analystId, connection);
    if (!analyst || analyst.role !== 'ANALYST') throw errors.userNotFound();
    if (locked.status !== 'CLOSED' && locked.status !== 'IN_ANALYSIS') {
      throw errors.invalidState('Solo se asignan analistas a expedientes cerrados o en análisis.');
    }
    if (await assignmentsRepo.find(caseId, analystId, connection)) throw errors.alreadyAssigned();
    const now = nowForDb();
    await assignmentsRepo.insert({ caseId, analystId, assignedBy: user.id, now }, connection);
    await casesRepo.setStatus(caseId, 'IN_ANALYSIS', now, connection);
    info = { folio: locked.folio, title: locked.title };
  });
  push.notifyUsers([analystId], {
    title: 'Nuevo expediente asignado', body: `${info.folio} · ${info.title}`, data: { type: 'CASE_ASSIGNED', caseId },
  });
}

// Supervisor: concluye cuando todos los analistas asignados entregaron. Idempotente.
async function conclude(user, caseId) {
  let info = null;
  await withTransaction(async (connection) => {
    const locked = await caseOfTeam(user, caseId, connection);
    if (locked.status === 'CONCLUDED') return;
    if (locked.status !== 'IN_ANALYSIS') throw errors.invalidState('Solo se concluye un expediente que está en análisis.');
    const pending = await assignmentsRepo.pendingNames(caseId, connection);
    if (pending.length > 0) throw errors.pendingDeliveries(pending);
    await casesRepo.conclude(caseId, nowForDb(), connection);
    info = { folio: locked.folio, title: locked.title, expertId: locked.expert_id };
  });
  if (info) {
    push.notifyUsers([info.expertId], {
      title: 'Expediente concluido', body: `${info.folio} · ${info.title}`, data: { type: 'CASE_CONCLUDED', caseId },
    });
  }
}

// Analista: registra un resultado sobre un indicio. No se edita ni se borra (cadena de custodia).
async function registerAnalysis(user, evidenceId, data) {
  if (!v.UUID.test(evidenceId)) throw errors.evidenceNotFound();
  const type = v.requiredText(data.type, 'type', 50);
  const conclusions = v.requiredText(data.conclusions, 'conclusions', 5000);
  const id = crypto.randomUUID();
  await withTransaction(async (connection) => {
    const evidence = await evidencesRepo.findWithCase(evidenceId, connection);
    if (!evidence || evidence.case_team_id !== user.teamId) throw errors.evidenceNotFound();
    const assignment = await assignmentsRepo.find(evidence.case_id, user.id, connection);
    if (!assignment) throw errors.evidenceNotFound(); // no asignado: no revela que existe
    if (evidence.case_status !== 'IN_ANALYSIS') {
      throw errors.invalidState('Los resultados solo se registran mientras el expediente está en análisis.');
    }
    if (assignment.delivered_at) throw errors.invalidState('Ya entregaste tus resultados de este expediente.');
    await analysesRepo.insert({ id, evidenceId, analystId: user.id, type, conclusions, now: nowForDb() }, connection);
    await casesRepo.touch(evidence.case_id, nowForDb(), connection);
  });
  return analysisToJson(await analysesRepo.findById(id));
}

// Analista: entrega sus resultados (se permite aunque falten indicios sin resultado). Idempotente.
async function deliver(user, caseId) {
  let info = null;
  await withTransaction(async (connection) => {
    const locked = await casesRepo.lockStatus(caseId, connection);
    if (!locked || locked.team_id !== user.teamId) throw errors.caseNotFound();
    const assignment = await assignmentsRepo.find(caseId, user.id, connection);
    if (!assignment) throw errors.caseNotFound();
    if (assignment.delivered_at) return;
    if (locked.status !== 'IN_ANALYSIS') throw errors.invalidState('El expediente ya no está en análisis.');
    await assignmentsRepo.markDelivered(caseId, user.id, nowForDb(), connection);
    await casesRepo.touch(caseId, nowForDb(), connection);
    info = { folio: locked.folio };
  });
  if (info) {
    usersRepo.supervisorsOfTeam(user.teamId).then((sups) =>
      push.notifyUsers(sups.map((s) => s.id), {
        title: 'Resultados entregados', body: `${user.name} entregó sus resultados de ${info.folio}`,
        data: { type: 'RESULTS_DELIVERED', caseId },
      })
    ).catch(() => {});
  }
}

module.exports = { assign, conclude, registerAnalysis, deliver };
