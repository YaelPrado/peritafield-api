#!/usr/bin/env bash
# Respaldo de la base de datos y del directorio de evidencias.
# Uso:  ./scripts/backup.sh            (lee .env del directorio del proyecto)
# Cron diario (3:15 a. m.):  15 3 * * * /home/ubuntu/peritafield-api/scripts/backup.sh >> /home/ubuntu/peritafield-backups.log 2>&1
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"
set -a; source ./.env; set +a

BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
UPLOADS="${UPLOADS_DIR:-./uploads}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
umask 077

# 1) Base de datos (consistente, sin bloquear las escrituras)
MYSQL_PWD="${DB_PASSWORD:-}" mysqldump --single-transaction --routines \
  -h "${DB_HOST:-127.0.0.1}" -P "${DB_PORT:-3306}" -u "${DB_USER}" "${DB_NAME}" \
  | gzip > "$BACKUP_DIR/db-$STAMP.sql.gz"

# 2) Evidencias (sin la carpeta temporal)
tar -czf "$BACKUP_DIR/evidencias-$STAMP.tar.gz" --exclude='tmp' -C "$UPLOADS" .

# 3) Rotación: borra respaldos con más de KEEP_DAYS días
find "$BACKUP_DIR" -type f \( -name 'db-*.sql.gz' -o -name 'evidencias-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete

echo "$(date -Is) respaldo listo: db-$STAMP.sql.gz, evidencias-$STAMP.tar.gz"
