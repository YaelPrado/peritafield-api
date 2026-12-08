const mysql = require('mysql2/promise');
const config = require('../config');

const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.name,
  connectionLimit: config.db.connectionLimit,
  waitForConnections: true,
  charset: 'utf8mb4',
  timezone: 'Z',
  dateStrings: true,
});

// Ejecuta una consulta; si recibe una conexión (dentro de una transacción) la usa.
async function query(sql, params = [], connection = pool) {
  const [rows] = await connection.query(sql, params);
  return rows;
}

// Ejecuta varias operaciones como una sola: o se guardan todas o ninguna.
async function withTransaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

const isDuplicate = (error) => error && error.code === 'ER_DUP_ENTRY';

module.exports = { pool, query, withTransaction, isDuplicate };
