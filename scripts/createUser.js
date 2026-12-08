// Da de alta a un usuario desde la terminal (útil para el primer supervisor de una base de la versión 1).
// Uso:
//   npm run supervisor:create -- "Nombre Apellido" correo@dominio.com "Nombre del equipo"
//   npm run user:create -- EXPERT|ANALYST|SUPERVISOR "Nombre Apellido" correo@dominio.com <id-o-nombre-de-equipo-existente>
// La contraseña se pide por teclado (no se muestra). También se puede pasar en EXPERT_PASSWORD (para automatizar).
// En la app normal NO se usa: el supervisor se registra solo ("Crear un equipo") y los demás con código de invitación.
require('dotenv').config();
const crypto = require('crypto');
const readline = require('readline');
const bcrypt = require('bcryptjs');
const v = require('../src/utils/validation');
const { nowForDb } = require('../src/utils/dates');
const usersRepo = require('../src/repositories/users.repository');
const teamsRepo = require('../src/repositories/teams.repository');
const { pool, query, withTransaction, isDuplicate } = require('../src/repositories/database');

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (text) => { if (text.includes(question)) process.stdout.write(text); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const supervisorShortcut = process.env.npm_lifecycle_event === 'supervisor:create';
  const [role, name, emailArg, team] = supervisorShortcut ? ['SUPERVISOR', ...args] : args;
  if (!v.ROLES.includes(role) || !name || !emailArg || !team) {
    throw new Error('Uso: npm run supervisor:create -- "Nombre" correo "Equipo"  |  npm run user:create -- ROL "Nombre" correo "Equipo"');
  }
  const email = v.email(emailArg);
  const cleanName = v.requiredText(name, 'nombre', 80);
  const password = process.env.EXPERT_PASSWORD || (await askHidden('Contraseña (mínimo 8 caracteres): '));
  if (password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
  v.passwordPresent(password);

  const userId = crypto.randomUUID();
  const now = nowForDb();
  const passwordHash = await bcrypt.hash(password, 10);
  try {
    await withTransaction(async (connection) => {
      const existing = (await query('SELECT id FROM teams WHERE id = ? OR name = ? LIMIT 1', [team, team], connection))[0];
      let teamId = existing?.id;
      if (!teamId) {
        if (role !== 'SUPERVISOR') throw new Error(`No existe el equipo "${team}". Créalo con un supervisor primero.`);
        teamId = crypto.randomUUID();
        await teamsRepo.create({ id: teamId, name: v.requiredText(team, 'equipo', 80), createdBy: userId, createdAt: now }, connection);
      } else if (role === 'SUPERVISOR') {
        // Un equipo del que venían peritos (migración): el supervisor nuevo queda como su dueño si no tenía.
        await query('UPDATE teams SET created_by = COALESCE(created_by, ?) WHERE id = ?', [userId, teamId], connection);
      }
      await usersRepo.create({ id: userId, name: cleanName, email, passwordHash, role, teamId, createdAt: now }, connection);
    });
    console.log(`${role} creado: ${cleanName} <${email}>`);
  } catch (error) {
    if (isDuplicate(error)) throw new Error('Ya existe un usuario con ese correo.');
    throw error;
  }
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
