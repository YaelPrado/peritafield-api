const v = require('../utils/validation');
const errors = require('../utils/errors');
const inviteCode = require('../utils/inviteCode');
const auth = require('../services/auth.service');

exports.login = async (req, res) => {
  const data = v.body(req);
  res.json(await auth.login(v.email(data.email), v.passwordPresent(data.password)));
};

// Dos caminos y solo uno por petición: teamName (crea equipo, queda como supervisor) o inviteCode (se une; el rol sale del código).
exports.register = async (req, res) => {
  const data = v.body(req);
  const hasTeam = data.teamName !== undefined && data.teamName !== null && data.teamName !== '';
  const hasCode = data.inviteCode !== undefined && data.inviteCode !== null && data.inviteCode !== '';
  if (hasTeam === hasCode) throw errors.invalidData('Envía teamName para crear un equipo o inviteCode para unirte a uno (solo uno de los dos).');
  const common = {
    name: v.requiredText(data.name, 'name', 80),
    email: v.email(data.email),
    password: v.newPassword(data.password),
  };
  if (hasTeam) {
    res.status(201).json(await auth.register({ ...common, teamName: v.requiredText(data.teamName, 'teamName', 80) }));
  } else {
    const code = inviteCode.normalize(data.inviteCode);
    if (!code) throw errors.inviteInvalid();
    res.status(201).json(await auth.register({ ...common, inviteCode: code }));
  }
};

// Quien fue quitado del equipo vuelve a entrar con un código nuevo.
exports.join = async (req, res) => {
  const data = v.body(req);
  const code = inviteCode.normalize(data.inviteCode);
  if (!code) throw errors.inviteInvalid();
  res.json(await auth.rejoin({ email: v.email(data.email), password: v.passwordPresent(data.password), inviteCode: code }));
};

exports.refresh = async (req, res) => {
  const { refreshToken } = v.body(req);
  res.json(await auth.refresh(v.requiredText(refreshToken, 'refreshToken', 200)));
};

exports.logout = async (req, res) => {
  await auth.logout(req.user.sessionId);
  res.status(204).end();
};

exports.me = async (req, res) => res.json(await auth.me(req.user.id));
