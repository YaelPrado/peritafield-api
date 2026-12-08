const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const config = require('../config');
const errors = require('../utils/errors');
const v = require('../utils/validation');
const { toDb, nowForDb } = require('../utils/dates');
const { sniff } = require('../utils/fileSniffer');
const { evidenceToJson } = require('../utils/mappers');
const casesRepo = require('../repositories/cases.repository');
const evidencesRepo = require('../repositories/evidences.repository');
const { withTransaction, isDuplicate } = require('../repositories/database');

const HEX64 = /^[0-9a-f]{64}$/i;
const MB = 1024 * 1024;

const removeQuietly = (files) => Promise.all(files.map((f) => fsp.rm(f, { force: true }).catch(() => {})));

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(filePath).on('data', (c) => hash.update(c)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });
}

async function readHead(filePath) {
  const handle = await fsp.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(32);
    const { bytesRead } = await handle.read(buffer, 0, 32, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// Comprueba tamaño, tipo real (por firma) y huella SHA-256 de un archivo recibido.
async function inspect(file, expectedKind, clientHash) {
  const label = expectedKind === 'PHOTO' ? 'La foto' : 'El audio';
  const maxBytes = expectedKind === 'PHOTO' ? config.uploads.maxPhotoBytes : config.uploads.maxAudioBytes;
  if (file.size > maxBytes) throw errors.fileTooLarge(`${label} supera el máximo de ${maxBytes / MB} MB.`);
  const type = sniff(await readHead(file.path));
  if (!type || type.kind !== expectedKind) {
    throw errors.unsupportedFile(`${label} no tiene un formato admitido.`);
  }
  const sha256 = await hashFile(file.path);
  if (clientHash && clientHash.toLowerCase() !== sha256) {
    throw errors.hashMismatch(`${label} llegó alterado o incompleto: la huella SHA-256 no coincide.`);
  }
  return { ...type, sha256, size: file.size, tmpPath: file.path };
}

function parseInput(data, photos, audio) {
  const id = v.optionalUuid(data.id, 'id') ?? crypto.randomUUID();
  const capturedAt = v.optionalDateTime(data.capturedAt, 'capturedAt') ?? new Date();
  const description = v.optionalText(data.description, 'description', 5000);
  const audioDurationMs = v.optionalInteger(data.audioDurationMs, 'audioDurationMs', 0, 4 * 3_600_000);
  const heading = v.heading(data.heading);
  const location = v.location(data);
  const photoHashes = v.textList(data.photosSha256, 'photosSha256', 64);
  const audioHash = v.optionalText(data.audioSha256, 'audioSha256', 64);
  [...photoHashes, ...(audioHash ? [audioHash] : [])].forEach((h) => {
    if (!HEX64.test(h)) throw errors.invalidData('Las huellas SHA-256 deben ser 64 caracteres hexadecimales.');
  });
  if (photoHashes.length > 0 && photoHashes.length !== photos.length) {
    throw errors.invalidData('photosSha256 debe traer una huella por cada foto, en el mismo orden.');
  }
  if (audioHash && !audio) throw errors.invalidData('Se envió audioSha256 sin archivo de audio.');
  if (!description && photos.length === 0 && !audio) {
    throw errors.invalidData('Un indicio necesita al menos una foto, un audio o una descripción.');
  }
  return { id, capturedAt, description, audioDurationMs, heading, ...location, photoHashes, audioHash };
}

async function view(evidenceId) {
  const row = await evidencesRepo.findById(evidenceId);
  return evidenceToJson(row, await evidencesRepo.filesOf(evidenceId));
}

// Registrar un indicio es idempotente: si la app reintenta con el mismo id, devuelve el ya guardado (200).
async function create(expertId, caseId, data, uploaded) {
  const photoFiles = uploaded.photos ?? [];
  const audioFile = (uploaded.audio ?? [])[0] ?? null;
  const tmpPaths = [...photoFiles, ...(audioFile ? [audioFile] : [])].map((f) => f.path);
  const movedPaths = [];
  try {
    if (photoFiles.length > config.uploads.maxPhotos) {
      throw errors.invalidData(`Un indicio admite hasta ${config.uploads.maxPhotos} fotos.`);
    }
    const input = parseInput(data, photoFiles, audioFile);

    if (!(await casesRepo.findOwned(expertId, caseId))) throw errors.caseNotFound();

    const existing = await evidencesRepo.findById(input.id);
    if (existing) {
      if (existing.case_id !== caseId) throw errors.idInUse();
      return { created: false, evidence: await view(input.id) };
    }

    const inspectedPhotos = [];
    for (let i = 0; i < photoFiles.length; i++) {
      inspectedPhotos.push(await inspect(photoFiles[i], 'PHOTO', input.photoHashes[i]));
    }
    const inspectedAudio = audioFile ? await inspect(audioFile, 'AUDIO', input.audioHash) : null;

    // Se mueven al lugar definitivo: uploads/<expediente>/<archivo>.<ext>
    const caseDir = path.join(config.uploads.dir, caseId);
    await fsp.mkdir(caseDir, { recursive: true });
    const records = [];
    const place = async (info, kind, position) => {
      const fileId = crypto.randomUUID();
      const relative = path.posix.join(caseId, `${fileId}.${info.ext}`);
      await fsp.rename(info.tmpPath, path.join(config.uploads.dir, relative));
      movedPaths.push(path.join(config.uploads.dir, relative));
      records.push({ id: fileId, evidenceId: input.id, kind, position, storagePath: relative, mimeType: info.mime, sizeBytes: info.size, sha256: info.sha256 });
    };
    for (let i = 0; i < inspectedPhotos.length; i++) await place(inspectedPhotos[i], 'PHOTO', i);
    if (inspectedAudio) await place(inspectedAudio, 'AUDIO', 0);

    await withTransaction(async (connection) => {
      const locked = await casesRepo.lockStatus(caseId, connection);
      if (!locked) throw errors.caseNotFound();
      if (locked.status !== 'OPEN') throw errors.caseClosed();
      const now = nowForDb();
      await evidencesRepo.insert({
        id: input.id, caseId, capturedAt: toDb(input.capturedAt), latitude: input.latitude, longitude: input.longitude,
        accuracy: input.accuracy, heading: input.heading, description: input.description,
        audioDurationMs: input.audioDurationMs, now,
      }, connection);
      for (const record of records) await evidencesRepo.insertFile(record, connection);
      await casesRepo.touch(caseId, now, connection);
    });
    return { created: true, evidence: await view(input.id) };
  } catch (error) {
    await removeQuietly(movedPaths);
    if (isDuplicate(error)) {
      // Dos reintentos simultáneos con el mismo id: gana el primero, el otro recibe el guardado.
      const winner = await evidencesRepo.findById(data.id ?? '');
      if (winner && winner.case_id === caseId) return { created: false, evidence: await view(winner.id) };
      throw errors.idInUse();
    }
    throw error;
  } finally {
    await removeQuietly(tmpPaths);
  }
}

module.exports = { create };
