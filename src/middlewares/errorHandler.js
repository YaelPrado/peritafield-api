const multer = require('multer');
const config = require('../config');
const { ApiError } = require('../utils/errors');

function translate(error) {
  if (error instanceof ApiError) return error;
  if (error instanceof multer.MulterError) {
    switch (error.code) {
      case 'LIMIT_FILE_SIZE':
        return new ApiError(413, 'FILE_TOO_LARGE', `Un archivo supera el tamaño máximo permitido.`);
      case 'LIMIT_FILE_COUNT':
      case 'LIMIT_UNEXPECTED_FILE':
        return new ApiError(400, 'TOO_MANY_FILES', `Máximo ${config.uploads.maxPhotos} fotos y 1 audio por indicio, con los campos "photos" y "audio".`);
      default:
        return new ApiError(400, 'INVALID_DATA', 'La petición multipart no es válida.');
    }
  }
  if (error.type === 'entity.parse.failed') return new ApiError(400, 'INVALID_DATA', 'El cuerpo de la petición no es un JSON válido.');
  if (error.type === 'entity.too.large') return new ApiError(413, 'INVALID_DATA', 'El cuerpo de la petición es demasiado grande.');
  if (error.message && /Unexpected end of form|Multipart|Boundary|Malformed part/i.test(error.message)) {
    return new ApiError(400, 'INVALID_DATA', 'La petición multipart está incompleta o dañada.');
  }
  return null;
}

// eslint-disable-next-line no-unused-vars
module.exports = function errorHandler(error, req, res, next) {
  const known = translate(error);
  if (known) return res.status(known.status).json({ error: { code: known.code, message: known.message } });
  console.error('Error no controlado:', error);
  return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Ocurrió un error en el servidor.' } });
};
