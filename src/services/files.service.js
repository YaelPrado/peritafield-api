const fs = require('fs/promises');
const path = require('path');
const config = require('../config');
const errors = require('../utils/errors');
const { UUID } = require('../utils/validation');
const evidencesRepo = require('../repositories/evidences.repository');

async function locate(user, fileId) {
  if (!UUID.test(fileId)) throw errors.fileNotFound();
  const row = await evidencesRepo.findFileVisible(user, fileId);
  if (!row) throw errors.fileNotFound();
  const absolute = path.resolve(config.uploads.dir, row.storage_path);
  // Defensa extra: la ruta guardada nunca debe salirse del directorio de evidencias.
  if (!absolute.startsWith(config.uploads.dir + path.sep)) throw errors.fileNotFound();
  try {
    await fs.access(absolute);
  } catch {
    throw errors.fileNotFound();
  }
  return { absolute, mimeType: row.mime_type };
}

module.exports = { locate };
