-- Esquema de la base de datos de PeritaField.
-- Con "npm run db:init" se crea la base y se ejecuta este archivo (es repetible).
-- Todas las fechas con hora están en UTC y usan DATETIME(3) (milisegundos).
--
-- Notas de diseño:
--  * Los expedientes y los indicios usan UUID generados por la app, para poder trabajar sin
--    conexión y reintentar una sincronización sin duplicar registros.
--  * Los archivos se guardan en disco; aquí solo van su ruta relativa, tipo, tamaño y huella SHA-256.

CREATE TABLE IF NOT EXISTS experts (
  id             CHAR(36)     NOT NULL,
  name           VARCHAR(80)  NOT NULL,
  email          VARCHAR(100) NOT NULL,
  password_hash  VARCHAR(100) NOT NULL,
  created_at     DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_experts_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Una fila por inicio de sesión (por dispositivo). Guarda solo el hash del refresh token.
CREATE TABLE IF NOT EXISTS sessions (
  id                 CHAR(36)    NOT NULL,
  expert_id          CHAR(36)    NOT NULL,
  refresh_hash       CHAR(64)    NOT NULL,
  refresh_prev_hash  CHAR(64)    NULL,
  created_at         DATETIME(3) NOT NULL,
  rotated_at         DATETIME(3) NOT NULL,
  expires_at         DATETIME(3) NOT NULL,
  revoked_at         DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_refresh (refresh_hash),
  KEY idx_sessions_prev (refresh_prev_hash),
  KEY idx_sessions_expert (expert_id),
  CONSTRAINT fk_sessions_expert FOREIGN KEY (expert_id) REFERENCES experts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS forensic_cases (
  id           CHAR(36)     NOT NULL,
  expert_id    CHAR(36)     NOT NULL,
  folio        VARCHAR(30)  NOT NULL,
  title        VARCHAR(150) NOT NULL,
  description  TEXT         NULL,
  status       ENUM('OPEN', 'CLOSED') NOT NULL DEFAULT 'OPEN',
  opened_at    DATETIME(3)  NOT NULL,
  closed_at    DATETIME(3)  NULL,
  latitude     DOUBLE       NULL,
  longitude    DOUBLE       NULL,
  accuracy_m   DOUBLE       NULL,
  created_at   DATETIME(3)  NOT NULL,
  updated_at   DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cases_expert_folio (expert_id, folio),
  KEY idx_cases_expert_opened (expert_id, opened_at),
  KEY idx_cases_expert_updated (expert_id, updated_at),
  CONSTRAINT fk_cases_expert FOREIGN KEY (expert_id) REFERENCES experts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS evidences (
  id                 CHAR(36)    NOT NULL,
  case_id            CHAR(36)    NOT NULL,
  captured_at        DATETIME(3) NOT NULL,
  latitude           DOUBLE      NULL,
  longitude          DOUBLE      NULL,
  accuracy_m         DOUBLE      NULL,
  heading_deg        DOUBLE      NULL,
  description        TEXT        NULL,
  audio_duration_ms  INT UNSIGNED NULL,
  created_at         DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_evidences_case_captured (case_id, captured_at),
  CONSTRAINT fk_evidences_case FOREIGN KEY (case_id) REFERENCES forensic_cases (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS evidence_files (
  id            CHAR(36)     NOT NULL,
  evidence_id   CHAR(36)     NOT NULL,
  kind          ENUM('PHOTO', 'AUDIO') NOT NULL,
  position      SMALLINT UNSIGNED NOT NULL,
  storage_path  VARCHAR(255) NOT NULL,
  mime_type     VARCHAR(50)  NOT NULL,
  size_bytes    INT UNSIGNED NOT NULL,
  sha256        CHAR(64)     NOT NULL,
  PRIMARY KEY (id),
  KEY idx_files_evidence (evidence_id, kind, position),
  CONSTRAINT fk_files_evidence FOREIGN KEY (evidence_id) REFERENCES evidences (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
