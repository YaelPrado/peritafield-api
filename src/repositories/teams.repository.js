const { query } = require('./database');

const create = (t, connection) =>
  query('INSERT INTO teams (id, name, created_by, created_at) VALUES (?, ?, ?, ?)', [t.id, t.name, t.createdBy ?? null, t.createdAt], connection);

const setCreator = (id, userId, connection) => query('UPDATE teams SET created_by = ? WHERE id = ?', [userId, id], connection);

const findById = async (id) => (await query('SELECT * FROM teams WHERE id = ?', [id]))[0] ?? null;

module.exports = { create, setCreator, findById };
