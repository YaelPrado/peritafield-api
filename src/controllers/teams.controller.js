const v = require('../utils/validation');
const teams = require('../services/teams.service');

exports.mine = async (req, res) => res.json(await teams.getMine(req.user));
exports.createInvitation = async (req, res) => res.status(201).json(await teams.createInvitation(req.user, v.body(req)));
exports.revokeInvitation = async (req, res) => { await teams.revokeInvitation(req.user, req.params.id); res.status(204).end(); };
exports.removeMember = async (req, res) => { await teams.removeMember(req.user, req.params.id); res.status(204).end(); };
exports.previewInvitation = async (req, res) => res.json(await teams.previewInvitation(req.params.code));
exports.listUsers = async (req, res) => res.json(await teams.listUsers(req.user, req.query));
