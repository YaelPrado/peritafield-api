const errors = require('../utils/errors');
const { UUID } = require('../utils/validation');
const casesRepo = require('../repositories/cases.repository');

// Comprueba (antes de recibir archivos) que el expediente exista y sea del perito.
module.exports = async function loadCase(req, res, next) {
  if (!UUID.test(req.params.id)) throw errors.caseNotFound();
  if (!(await casesRepo.findOwned(req.user.id, req.params.id))) throw errors.caseNotFound();
  next();
};
