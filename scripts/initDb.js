// Crea la base de datos (si no existe), las tablas y aplica las migraciones pendientes. Es repetible.
// Uso: npm run db:init   (también sirve para actualizar una base de la versión 1)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function main() {
  const name = process.env.DB_NAME || 'peritafield_db';
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('DB_NAME solo puede tener letras, números y guion bajo.');

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });
  try {
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await connection.query(`USE \`${name}\``);

    // Base de la versión 1 (solo crea lo que no existe).
    await connection.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

    // Migraciones: archivos db/migrations/NNN_nombre.js, en orden, cada una una sola vez.
    await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(100) NOT NULL, applied_at DATETIME(3) NOT NULL, PRIMARY KEY (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    const [applied] = await connection.query('SELECT name FROM schema_migrations');
    const done = new Set(applied.map((r) => r.name));
    const dir = path.join(__dirname, '..', 'db', 'migrations');
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
      if (done.has(file)) continue;
      console.log(`Aplicando ${file}...`);
      await require(path.join(dir, file))(connection);
      await connection.query('INSERT INTO schema_migrations (name, applied_at) VALUES (?, UTC_TIMESTAMP(3))', [file]);
    }
    console.log(`Base de datos "${name}" lista.`);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('No se pudo inicializar la base de datos:', error.message);
  process.exit(1);
});
