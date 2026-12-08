// Migración 002: roles (EXPERT / SUPERVISOR / ANALYST), equipos, invitaciones, asignaciones,
// resultados de análisis, dispositivos (push) y mensajes de contacto.
// Es repetible: cada paso revisa antes si ya se aplicó. Conserva los datos de la versión 1
// (los peritos existentes pasan al "Equipo general"; crea su supervisor con: npm run supervisor:create).

const tableExists = async (c, name) =>
  (await c.query('SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [name]))[0].length > 0;
const columnExists = async (c, table, column) =>
  (await c.query('SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?', [table, column]))[0].length > 0;

const TABLE_OPTS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

module.exports = async function up(c) {
  // 1. Equipos
  await c.query(`CREATE TABLE IF NOT EXISTS teams (
    id          CHAR(36)    NOT NULL,
    name        VARCHAR(80) NOT NULL,
    created_by  CHAR(36)    NULL,
    created_at  DATETIME(3) NOT NULL,
    PRIMARY KEY (id)
  ) ${TABLE_OPTS}`);

  // 2. experts -> users (con rol y equipo)
  if (!(await tableExists(c, 'users')) && (await tableExists(c, 'experts'))) {
    await c.query('RENAME TABLE experts TO users');
  }
  if (!(await columnExists(c, 'users', 'role'))) {
    await c.query("ALTER TABLE users ADD COLUMN role ENUM('EXPERT','SUPERVISOR','ANALYST') NOT NULL DEFAULT 'EXPERT' AFTER password_hash");
  }
  if (!(await columnExists(c, 'users', 'team_id'))) {
    await c.query('ALTER TABLE users ADD COLUMN team_id CHAR(36) NULL AFTER role');
    await c.query('ALTER TABLE users ADD COLUMN joined_at DATETIME(3) NULL AFTER team_id');
    await c.query('ALTER TABLE users ADD KEY idx_users_team (team_id, role)');
    await c.query('ALTER TABLE users ADD CONSTRAINT fk_users_team FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE SET NULL');
    // Peritales de la versión 1: todos al "Equipo general".
    const [legacy] = await c.query('SELECT COUNT(*) AS n FROM users');
    if (legacy[0].n > 0) {
      const teamId = require('crypto').randomUUID();
      await c.query("INSERT INTO teams (id, name, created_by, created_at) VALUES (?, 'Equipo general', NULL, UTC_TIMESTAMP(3))", [teamId]);
      await c.query('UPDATE users SET team_id = ?, joined_at = created_at', [teamId]);
    }
  }

  // 3. Sesiones: se recrean con user_id (las sesiones abiertas se cierran una sola vez).
  if (await columnExists(c, 'sessions', 'expert_id')) await c.query('DROP TABLE sessions');
  await c.query(`CREATE TABLE IF NOT EXISTS sessions (
    id                 CHAR(36)    NOT NULL,
    user_id            CHAR(36)    NOT NULL,
    refresh_hash       CHAR(64)    NOT NULL,
    refresh_prev_hash  CHAR(64)    NULL,
    created_at         DATETIME(3) NOT NULL,
    rotated_at         DATETIME(3) NOT NULL,
    expires_at         DATETIME(3) NOT NULL,
    revoked_at         DATETIME(3) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_sessions_refresh (refresh_hash),
    KEY idx_sessions_prev (refresh_prev_hash),
    KEY idx_sessions_user (user_id),
    CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ${TABLE_OPTS}`);

  // 4. Expedientes: etapas nuevas, equipo y fecha de conclusión
  await c.query("ALTER TABLE forensic_cases MODIFY status ENUM('OPEN','CLOSED','IN_ANALYSIS','CONCLUDED') NOT NULL DEFAULT 'OPEN'");
  if (!(await columnExists(c, 'forensic_cases', 'team_id'))) {
    await c.query('ALTER TABLE forensic_cases ADD COLUMN team_id CHAR(36) NULL AFTER expert_id');
    await c.query('ALTER TABLE forensic_cases ADD COLUMN concluded_at DATETIME(3) NULL AFTER closed_at');
    await c.query('UPDATE forensic_cases c JOIN users u ON u.id = c.expert_id SET c.team_id = u.team_id');
    await c.query('ALTER TABLE forensic_cases ADD KEY idx_cases_team_status (team_id, status, updated_at)');
    await c.query('ALTER TABLE forensic_cases ADD CONSTRAINT fk_cases_team FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE SET NULL');
  }

  // 5. Invitaciones
  await c.query(`CREATE TABLE IF NOT EXISTS invitations (
    id          CHAR(36)    NOT NULL,
    team_id     CHAR(36)    NOT NULL,
    code        CHAR(12)    NOT NULL,
    role        ENUM('EXPERT','ANALYST') NOT NULL,
    max_uses    SMALLINT UNSIGNED NOT NULL,
    used_count  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    expires_at  DATETIME(3) NOT NULL,
    revoked_at  DATETIME(3) NULL,
    created_by  CHAR(36)    NOT NULL,
    created_at  DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_invitations_code (code),
    KEY idx_invitations_team (team_id, created_at),
    CONSTRAINT fk_invitations_team FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE CASCADE
  ) ${TABLE_OPTS}`);

  // 6. Asignaciones de analistas a expedientes
  await c.query(`CREATE TABLE IF NOT EXISTS case_assignments (
    case_id       CHAR(36)    NOT NULL,
    analyst_id    CHAR(36)    NOT NULL,
    assigned_by   CHAR(36)    NOT NULL,
    assigned_at   DATETIME(3) NOT NULL,
    delivered_at  DATETIME(3) NULL,
    PRIMARY KEY (case_id, analyst_id),
    KEY idx_assignments_analyst (analyst_id, delivered_at),
    CONSTRAINT fk_assign_case FOREIGN KEY (case_id) REFERENCES forensic_cases (id) ON DELETE CASCADE,
    CONSTRAINT fk_assign_analyst FOREIGN KEY (analyst_id) REFERENCES users (id) ON DELETE CASCADE
  ) ${TABLE_OPTS}`);

  // 7. Resultados de análisis (no se editan: cadena de custodia)
  await c.query(`CREATE TABLE IF NOT EXISTS analyses (
    id           CHAR(36)    NOT NULL,
    evidence_id  CHAR(36)    NOT NULL,
    analyst_id   CHAR(36)    NOT NULL,
    type         VARCHAR(50) NOT NULL,
    conclusions  TEXT        NOT NULL,
    created_at   DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_analyses_evidence (evidence_id, created_at),
    KEY idx_analyses_analyst (analyst_id),
    CONSTRAINT fk_analyses_evidence FOREIGN KEY (evidence_id) REFERENCES evidences (id) ON DELETE CASCADE,
    CONSTRAINT fk_analyses_analyst FOREIGN KEY (analyst_id) REFERENCES users (id) ON DELETE CASCADE
  ) ${TABLE_OPTS}`);

  // 8. Dispositivos para notificaciones push (token de FCM)
  await c.query(`CREATE TABLE IF NOT EXISTS devices (
    id          CHAR(36)     NOT NULL,
    user_id     CHAR(36)     NOT NULL,
    token       VARCHAR(512) NOT NULL,
    token_hash  CHAR(64)     NOT NULL,
    platform    VARCHAR(20)  NOT NULL DEFAULT 'ANDROID',
    created_at  DATETIME(3)  NOT NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_devices_token (token_hash),
    KEY idx_devices_user (user_id),
    CONSTRAINT fk_devices_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ${TABLE_OPTS}`);

  // 9. Mensajes de Contáctame
  await c.query(`CREATE TABLE IF NOT EXISTS contact_messages (
    id          CHAR(36)     NOT NULL,
    user_id     CHAR(36)     NULL,
    name        VARCHAR(80)  NOT NULL,
    email       VARCHAR(100) NOT NULL,
    subject     VARCHAR(100) NULL,
    message     TEXT         NOT NULL,
    created_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id),
    KEY idx_contact_created (created_at),
    CONSTRAINT fk_contact_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
  ) ${TABLE_OPTS}`);
};
