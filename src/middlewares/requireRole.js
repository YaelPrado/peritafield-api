const errors = require('../utils/errors');

// La autorización por rol se aplica en el servidor: ocultar botones en la app no basta.
module.exports = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) throw errors.forbidden();
  next();
};
