const crypto = require('crypto');
const errors = require('../utils/errors');
const v = require('../utils/validation');
const inviteCode = require('../utils/inviteCode');
const { toDb, nowForDb } = require('../utils/dates');
const { userToJson, memberToJson, invitationToJson } = require('../utils/mappers');
const usersRepo = require('../repositories/users.repository');
const teamsRepo = require('../repositories/teams.repository');
const invitationsRepo = require('../repositories/invitations.repository');
const assignmentsRepo = require('../repositories/assignments.repository');
const casesRepo = require('../repositories/cases.repository');
const devicesRepo = require('../repositories/devices.repository');
const { withTransaction, isDuplicate } = require('../repositories/database');
const { assertInvitationUsable } = require('./auth.service');

const VALID_DAYS = [1, 7, 30];
const VALID_USES = [1, 5, 10];
const MAX_ACTIVE_INVITATIONS = 20;

// Equipo del supervisor: miembros e invitaciones en una sola respuesta.
async function getMine(user) {
  const team = await teamsRepo.findById(user.teamId);
  const [members, invitations] = await Promise.all([usersRepo.listByTeam(user.teamId), invitationsRepo.listByTeam(user.teamId)]);
  return { id: team.id, name: team.name, members: members.map(memberToJson), invitations: invitations.map(invitationToJson) };
}

async function createInvitation(user, data) {
  const role = v.option(data.role, 'role', ['EXPERT', 'ANALYST']);
  const validDays = v.optionalInteger(data.validDays, 'validDays', 1, 30) ?? 7;
  const maxUses = v.optionalInteger(data.maxUses, 'maxUses', 1, 10) ?? 5;
  if (!VALID_DAYS.includes(validDays)) throw errors.invalidData('validDays debe ser 1, 7 o 30.');
  if (!VALID_USES.includes(maxUses)) throw errors.invalidData('maxUses debe ser 1, 5 o 10.');

  const now = new Date();
  if ((await invitationsRepo.countActive(user.teamId, toDb(now))) >= MAX_ACTIVE_INVITATIONS) throw errors.inviteLimit();

  for (let attempt = 0; attempt < 5; attempt++) {
    const row = {
      id: crypto.randomUUID(), teamId: user.teamId, code: inviteCode.generate(), role, maxUses,
      expiresAt: toDb(new Date(now.getTime() + validDays * 86_400_000)), createdBy: user.id, now: toDb(now),
    };
    try {
      await invitationsRepo.insert(row);
      return invitationToJson(await invitationsRepo.findByCode(row.code));
    } catch (error) {
      if (!isDuplicate(error)) throw error; // código repetido (muy improbable): se genera otro
    }
  }
  throw new Error('No se pudo generar un código único.');
}

async function revokeInvitation(user, id) {
  if (!v.UUID.test(id)) throw errors.teamItemNotFound('La invitación');
  if (!(await invitationsRepo.findInTeam(user.teamId, id))) throw errors.teamItemNotFound('La invitación');
  await invitationsRepo.revoke(id, nowForDb()); // idempotente
}

// Quitar a un miembro: deja de ver y sincronizar (su cuenta queda sin equipo). Sus expedientes ya enviados se conservan.
async function removeMember(user, memberId) {
  if (!v.UUID.test(memberId)) throw errors.userNotFound();
  const member = await usersRepo.findInTeam(user.teamId, memberId);
  if (!member) throw errors.userNotFound();
  if (member.id === user.id || member.role === 'SUPERVISOR') {
    throw errors.invalidData('No puedes quitar al supervisor del equipo.');
  }
  await withTransaction(async (connection) => {
    await usersRepo.setTeam(member.id, null, null, connection);
    // Un analista quitado pierde sus asignaciones sin entregar; si un expediente se queda sin analistas, vuelve a "Cerrado".
    for (const caseId of await assignmentsRepo.deleteUndelivered(member.id, connection)) {
      const locked = await casesRepo.lockStatus(caseId, connection);
      if (locked && locked.status === 'IN_ANALYSIS' && (await assignmentsRepo.countByCase(caseId, connection)) === 0) {
        await casesRepo.setStatus(caseId, 'CLOSED', nowForDb(), connection);
      }
    }
    await devicesRepo.removeAllOfUser(member.id, connection); // ya no debe recibir avisos del equipo
  });
}

// Público: qué equipo y rol trae un código (antes de crear la cuenta).
async function previewInvitation(rawCode) {
  const code = inviteCode.normalize(rawCode);
  if (!code) throw errors.inviteInvalid();
  const invitation = await invitationsRepo.findByCode(code);
  assertInvitationUsable(invitation);
  return { teamName: invitation.team_name, role: invitation.role };
}

// Personas del equipo (para elegir analista al asignar). Solo supervisor.
async function listUsers(user, query) {
  const role = v.optionalOption(query.role, 'role', v.ROLES);
  const rows = await usersRepo.listByTeam(user.teamId, role);
  return rows.map((r) => userToJson({ ...r, team_name: user.teamName }));
}

module.exports = { getMine, createInvitation, revokeInvitation, removeMember, previewInvitation, listUsers };
