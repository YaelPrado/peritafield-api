const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

// Los archivos llegan primero a uploads/tmp; el servicio los valida y los mueve a su lugar definitivo.
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(config.uploads.dir, 'tmp')),
  filename: (req, file, cb) => cb(null, crypto.randomUUID()),
});

const upload = multer({
  storage,
  limits: {
    fileSize: Math.max(config.uploads.maxPhotoBytes, config.uploads.maxAudioBytes),
    files: config.uploads.maxPhotos + 1,
    fields: 30,
    fieldSize: 100 * 1024,
    parts: config.uploads.maxPhotos + 40,
  },
});

module.exports = upload.fields([
  { name: 'photos', maxCount: config.uploads.maxPhotos },
  { name: 'audio', maxCount: 1 },
]);
