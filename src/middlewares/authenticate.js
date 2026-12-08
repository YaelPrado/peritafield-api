const jwt = require('jsonwebtoken');
const config = require('../config');
const errors = require('../utils/errors');
const { toMillis } = require('../utils/dates');
const sessionsRepo = require('../repositories/sessions.repository');
const usersRepo = require('../repositories/users.repository');

// Valida el JWT, comprueba que la sesión siga abierta y carga al usuario (rol y equipo vigentes en la base).
// requireTeam=false permite pasar a quien ya no tiene equipo (cerrar sesión, borrar su dispositivo).
async function resolve(req, requireTeam) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw errors.notAuthenticated();

  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });
  } catch (error) {
    throw error.name === 'TokenExpiredError' ? errors.tokenExpired() : errors.invalidToken();
  }
  if (!payload.sub || !payload.sid) throw errors.invalidToken();

  const session = await sessionsRepo.findById(payload.sid);
  if (!session || session.user_id !== payload.sub || session.revoked_at || toMillis(session.expires_at) <= Date.now()) {
    throw errors.sessionClosed();
  }
  const user = await usersRepo.findById(payload.sub);
  if (!user) throw errors.invalidToken();
  if (requireTeam && !user.team_id) throw errors.notInTeam();
  req.user = {
    id: user.id, name: user.name, email: user.email, role: user.role,
    teamId: user.team_id, teamName: user.team_name, sessionId: payload.sid,
  };
}

const build = (requireTeam) => async (req, res, next) => {
  await resolve(req, requireTeam);
  next();
};

module.exports = build(true);
module.exports.lenient = build(false);
// Con sesión si manda token válido; sin token sigue como visitante (Contáctame desde el login).
module.exports.optional = async (req, res, next) => {
  if (!req.headers.authorization) return next();
  await resolve(req, false);
  next();
};
