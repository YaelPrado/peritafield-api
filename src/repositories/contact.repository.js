const { query } = require('./database');

const insert = (m) =>
  query('INSERT INTO contact_messages (id, user_id, name, email, subject, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [m.id, m.userId, m.name, m.email, m.subject, m.message, m.now]);

module.exports = { insert };
