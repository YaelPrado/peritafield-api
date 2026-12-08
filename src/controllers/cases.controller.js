const v = require('../utils/validation');
const { UUID } = require('../utils/validation');
const errors = require('../utils/errors');
const cases = require('../services/cases.service');
const evidences = require('../services/evidences.service');
const review = require('../services/review.service');

const caseId = (req) => {
  if (!UUID.test(req.params.id)) throw errors.caseNotFound();
  return req.params.id;
};

exports.list = async (req, res) => res.json(await cases.list(req.user, req.query));

exports.create = async (req, res) => {
  const { created, case: row } = await cases.create(req.user, v.body(req));
  res.status(created ? 201 : 200).json(row);
};

exports.get = async (req, res) => res.json(await cases.get(req.user, caseId(req)));

exports.close = async (req, res) => res.json(await cases.close(req.user, caseId(req), v.body(req)));

exports.createEvidence = async (req, res) => {
  const { created, evidence } = await evidences.create(req.user.id, caseId(req), v.body(req), req.files ?? {});
  res.status(created ? 201 : 200).json(evidence);
};

// Supervisor y analista: las respuestas devuelven el expediente actualizado para que la app no tenga que adivinar.
exports.assign = async (req, res) => {
  await review.assign(req.user, caseId(req), v.body(req));
  res.status(201).json(await cases.get(req.user, caseId(req)));
};

exports.conclude = async (req, res) => {
  await review.conclude(req.user, caseId(req));
  res.json(await cases.get(req.user, caseId(req)));
};

exports.deliver = async (req, res) => {
  await review.deliver(req.user, caseId(req));
  res.json(await cases.get(req.user, caseId(req)));
};

exports.registerAnalysis = async (req, res) =>
  res.status(201).json(await review.registerAnalysis(req.user, req.params.id, v.body(req)));
