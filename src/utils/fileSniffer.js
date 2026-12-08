// Reconoce el tipo real de un archivo por sus primeros bytes ("firma"), sin confiar en el nombre
// ni en el Content-Type que manda el cliente. Solo se aceptan los formatos de la lista.

const ascii = (buffer, start, end) => buffer.toString('latin1', start, end);

const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];
const AUDIO_ISO_BRANDS = ['isom', 'iso2', 'mp41', 'mp42', 'M4A ', 'M4B ', 'dash', 'avc1'];
const AUDIO_3GP_BRANDS = ['3gp4', '3gp5', '3gp6', '3gp7', '3ge6', '3ge7', '3gg6', '3g2a'];

/**
 * @param {Buffer} head primeros bytes del archivo (con 32 alcanza)
 * @returns {{kind: 'PHOTO'|'AUDIO', mime: string, ext: string} | null}
 */
function sniff(head) {
  if (head.length < 12) return null;

  // ---- Imágenes
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: 'PHOTO', mime: 'image/jpeg', ext: 'jpg' };
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: 'PHOTO', mime: 'image/png', ext: 'png' };
  }
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return { kind: 'PHOTO', mime: 'image/webp', ext: 'webp' };

  // ---- Contenedores ISO (HEIC, M4A, 3GP)
  if (ascii(head, 4, 8) === 'ftyp') {
    const brand = ascii(head, 8, 12);
    if (HEIF_BRANDS.includes(brand)) return { kind: 'PHOTO', mime: 'image/heic', ext: 'heic' };
    if (AUDIO_3GP_BRANDS.includes(brand)) return { kind: 'AUDIO', mime: 'audio/3gpp', ext: '3gp' };
    if (AUDIO_ISO_BRANDS.includes(brand)) return { kind: 'AUDIO', mime: 'audio/mp4', ext: 'm4a' };
    return null;
  }

  // ---- Audio
  if (ascii(head, 0, 4) === 'OggS') return { kind: 'AUDIO', mime: 'audio/ogg', ext: 'ogg' };
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return { kind: 'AUDIO', mime: 'audio/webm', ext: 'webm' };
  }
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WAVE') return { kind: 'AUDIO', mime: 'audio/wav', ext: 'wav' };
  if (ascii(head, 0, 3) === 'ID3') return { kind: 'AUDIO', mime: 'audio/mpeg', ext: 'mp3' };
  if (head[0] === 0xff && (head[1] & 0xf6) === 0xf0) return { kind: 'AUDIO', mime: 'audio/aac', ext: 'aac' }; // ADTS
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return { kind: 'AUDIO', mime: 'audio/mpeg', ext: 'mp3' };

  return null;
}

module.exports = { sniff };
