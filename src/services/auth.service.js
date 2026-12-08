const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const errors = require('../utils/errors');
const { toDb, toMillis } = require('../utils/dates');
const { userToJson } = require('../utils/mappers');
const usersRepo = require('../repositories/users.repository');
const teamsRepo = require('../repositories/teams.repository');
const invitationsRepo = require('../repositories/invitations.repository');
const sessionsRepo = require('../repositories/sessions.repository');
const { withTransaction, isDuplicate } = require('../repositories/database');
const push = require('./push.service');

const REFRESH_GRACE_MS = 10_000;
// Se compara contra este hash cuando el correo no existe, para que tardar lo mismo no delate qué correos están registrados.
const DUMMY_HASH = bcrypt.hashSync('contraseña-inexistente', 10);

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const newRefreshToken = () => crypto.randomBytes(48).toString('base64url');
const signToken = (userId, sessionId) =>
  jwt.sign({ sub: userId, sid: sessionId }, config.jwt.secret, { algorithm: 'HS256', expiresIn: config.jwt.expires });

// Una invitación sirve si existe, no está revocada, no venció y le quedan usos.
function assertInvitationUsable(invitation, now = Date.now()) {
  if (!invitation) throw errors.inviteInvalid();
  if (invitation.revoked_at) throw errors.inviteRevoked();
  if (toMillis(invitation.expires_at) <= now) throw errors.inviteExpired();
  if (invitation.used_count >= invitation.max_uses) throw errors.inviteExhausted();
}

async function checkCredentials(email, password) {
  const user = await usersRepo.findByEmail(email);
  const valid = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !valid) throw errors.invalidCredentials();
  return user;
}

async function login(email, password) {
  const user = await checkCredentials(email, password);
  if (!user.team_id) throw errors.notInTeam();
  return startSession(user);
}

// Alta de cuenta. Nadie elige su rol: crear equipo -> SUPERVISOR; unirse con código -> el rol del código.
async function register({ name, email, password, teamName, inviteCode }) {
  const passwordHash = await bcrypt.hash(password, 10);
  const userId = crypto.randomUUID();
  const now = toDb(new Date());
  let joinedExisting = null;
  try {
    await withTransaction(async (connection) => {
      if (teamName) {
        const teamId = crypto.randomUUID();
        await teamsRepo.create({ id: teamId, name: teamName, createdBy: userId, createdAt: now }, connection);
        await usersRepo.create({ id: userId, name, email, passwordHash, role: 'SUPERVISOR', teamId, createdAt: now }, connection);
      } else {
        const invitation = await invitationsRepo.findByCodeForUpdate(inviteCode, connection);
        assertInvitationUsable(invitation);
        await usersRepo.create({ id: userId, name, email, passwordHash, role: invitation.role, teamId: invitation.team_id, createdAt: now }, connection);
        await invitationsRepo.addUse(invitation.id, connection);
        joinedExisting = { teamId: invitation.team_id, role: invitation.role };
      }
    });
  } catch (error) {
    if (isDuplicate(error)) throw errors.emailInUse();
    throw error;
  }
  if (joinedExisting) notifyJoined(joinedExisting.teamId, name, joinedExisting.role);
  return startSession(await usersRepo.findById(userId));
}

// Quien fue quitado del equipo vuelve a entrar con un código nuevo (su cuenta y sus datos siguen siendo suyos).
async function rejoin({ email, password, inviteCode }) {
  const user = await checkCredentials(email, password);
  if (user.team_id) throw errors.alreadyInTeam();
  await withTransaction(async (connection) => {
    const invitation = await invitationsRepo.findByCodeForUpdate(inviteCode, connection);
    assertInvitationUsable(invitation);
    if (invitation.role !== user.role) throw errors.invalidData('Ese código es para otro rol. Pide uno de tu rol.');
    await usersRepo.setTeam(user.id, invitation.team_id, toDb(new Date()), connection);
    await invitationsRepo.addUse(invitation.id, connection);
  });
  const fresh = await usersRepo.findById(user.id);
  notifyJoined(fresh.team_id, fresh.name, fresh.role);
  return startSession(fresh);
}

function notifyJoined(teamId, name, role) {
  usersRepo.supervisorsOfTeam(teamId).then((sups) =>
    push.notifyUsers(sups.map((s) => s.id), {
      title: 'Nuevo miembro en tu equipo',
      body: `${name} se unió como ${role === 'EXPERT' ? 'perito' : 'analista'}.`,
      data: { type: 'MEMBER_JOINED' },
    })
  ).catch(() => {});
}

async function startSession(user) {
  const now = new Date();
  const refreshToken = newRefreshToken();
  const sessionId = crypto.randomUUID();
  await sessionsRepo.create({
    id: sessionId,
    userId: user.id,
    refreshHash: sha256(refreshToken),
    now: toDb(now),
    expiresAt: toDb(new Date(now.getTime() + config.jwt.refreshDays * 86_400_000)),
  });
  return { token: signToken(user.id, sessionId), refreshToken, user: userToJson(user) };
}

// Cada renovación entrega un refresh token nuevo y el anterior deja de servir (rotación).
// Si se reutiliza uno viejo fuera de la ventana de gracia, se asume robo y se cierra la sesión.
async function refresh(refreshToken) {
  const hash = sha256(refreshToken);
  const result = await withTransaction(async (connection) => {
    const now = new Date();
    let session = await sessionsRepo.findByRefreshHashForUpdate(hash, connection);
    let viaPrev = false;
    if (!session) {
      session = await sessionsRepo.findByPrevHashForUpdate(hash, connection);
      viaPrev = true;
    }
    if (!session) return { error: errors.invalidRefresh() };
    if (session.revoked_at || toMillis(session.expires_at) <= now.getTime()) {
      return { error: errors.invalidRefresh() };
    }
    if (viaPrev && now.getTime() - toMillis(session.rotated_at) > REFRESH_GRACE_MS) {
      await sessionsRepo.revoke(session.id, toDb(now), connection);
      return { error: errors.invalidRefresh() }; // se confirma la transacción para que la revocación quede guardada
    }
    const newToken = newRefreshToken();
    await sessionsRepo.rotate(session.id, { newHash: sha256(newToken), prevHash: session.refresh_hash, now: toDb(now) }, connection);
    return { session, refreshToken: newToken };
  });
  if (result.error) throw result.error;

  const user = await usersRepo.findById(result.session.user_id);
  if (!user) throw errors.invalidRefresh();
  return { token: signToken(user.id, result.session.id), refreshToken: result.refreshToken, user: userToJson(user) };
}

const logout = (sessionId) => sessionsRepo.revoke(sessionId, toDb(new Date()));

async function me(userId) {
  const user = await usersRepo.findById(userId);
  if (!user) throw errors.invalidToken();
  return userToJson(user);
}

const cleanExpiredSessions = () => sessionsRepo.deleteOld(toDb(new Date()));

module.exports = { login, register, rejoin, refresh, logout, me, cleanExpiredSessions, assertInvitationUsable };
