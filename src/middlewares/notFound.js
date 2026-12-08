const { ApiError } = require('../utils/errors');
module.exports = (req, res, next) => next(new ApiError(404, 'ROUTE_NOT_FOUND', 'La ruta no existe.'));
