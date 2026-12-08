const fs = require('fs/promises');
const path = require('path');
const config = require('./config');
const app = require('./app');
const { pool } = require('./repositories/database');
const { cleanExpiredSessions } = require('./services/auth.service');

const TMP_DIR = path.join(config.uploads.dir, 'tmp');

// Borra restos de subidas interrumpidas (más de una hora).
async function cleanTmp() {
  for (const name of await fs.readdir(TMP_DIR).catch(() => [])) {
    const file = path.join(TMP_DIR, name);
    const stat = await fs.stat(file).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > 3_600_000) await fs.rm(file, { force: true });
  }
}

async function main() {
  await fs.mkdir(TMP_DIR, { recursive: true });
  await pool.query('SELECT 1'); // si la base no responde, se falla desde el arranque
  const server = app.listen(config.port, () => console.log(`PeritaField API escuchando en el puerto ${config.port}`));

  const maintenance = setInterval(() => {
    cleanExpiredSessions().catch((e) => console.error('Limpieza de sesiones:', e.message));
    cleanTmp().catch((e) => console.error('Limpieza de tmp:', e.message));
  }, 3_600_000);
  maintenance.unref();

  const shutdown = () => {
    console.log('Cerrando...');
    clearInterval(maintenance);
    server.close(async () => { await pool.end().catch(() => {}); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error) => {
  console.error('No se pudo iniciar la API:', error.message);
  process.exit(1);
});
