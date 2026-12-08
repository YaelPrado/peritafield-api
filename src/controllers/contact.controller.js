const v = require('../utils/validation');
const contact = require('../services/contact.service');
const devices = require('../services/devices.service');

exports.send = async (req, res) => res.status(201).json(await contact.send(req.user ?? null, v.body(req)));

exports.registerDevice = async (req, res) => { await devices.register(req.user, v.body(req)); res.status(204).end(); };
exports.unregisterDevice = async (req, res) => { await devices.unregister(req.user, req.params.token); res.status(204).end(); };
