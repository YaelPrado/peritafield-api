const crypto = require('crypto');
const v = require('../utils/validation');
const errors = require('../utils/errors');
const { nowForDb, toIso } = require('../utils/dates');
const contactRepo = require('../repositories/contact.repository');

// Contáctame: se guarda el mensaje. Con sesión, nombre y correo salen de la cuenta; sin sesión se piden en el formulario.
async function send(user, data) {
  const message = v.requiredText(data.message, 'message', 2000);
  const subject = v.optionalText(data.subject, 'subject', 100);
  let name; let email;
  if (user) {
    name = user.name; email = user.email;
  } else {
    if (v.optionalText(data.name, 'name', 80) === null || v.optionalText(data.email, 'email', 100) === null) {
      throw errors.invalidData('Sin sesión, los campos name y email son obligatorios.');
    }
    name = v.requiredText(data.name, 'name', 80);
    email = v.email(data.email);
  }
  const id = crypto.randomUUID();
  const now = nowForDb();
  await contactRepo.insert({ id, userId: user ? user.id : null, name, email, subject, message, now });
  return { id, createdAt: toIso(now) };
}

module.exports = { send };
