const crypto = require('crypto');

// Sin 0/O, 1/I/L: el código se dicta o se escribe a mano y no debe confundirse.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const FORMAT = /^PF-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function generate() {
  const pick = () => ALPHABET[crypto.randomInt(ALPHABET.length)];
  const part = () => Array.from({ length: 4 }, pick).join('');
  return `PF-${part()}-${part()}`;
}

// Acepta minúsculas y espacios; devuelve null si no tiene el formato PF-XXXX-XXXX.
function normalize(raw) {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase().replace(/\s+/g, '');
  return FORMAT.test(code) ? code : null;
}

module.exports = { generate, normalize };
