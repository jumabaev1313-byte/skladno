#!/usr/bin/env sh
# Резервная копия базы Складно из docker-тома.
# Использование на сервере:  sh ./deploy/backup.sh [папка-назначения]
# По умолчанию складывает архивы в ./backups рядом с проектом.
set -eu

OUT_DIR="${1:-./backups}"
PROJECT="${COMPOSE_PROJECT_NAME:-skladno}"
VOLUME="${PROJECT}_data"
STAMP="$(date +%F_%H-%M)"
mkdir -p "$OUT_DIR"

# Копируем саму базу и служебные файлы SQLite, если они есть.
docker run --rm \
  -v "$VOLUME":/data:ro \
  -v "$(cd "$OUT_DIR" && pwd)":/backup \
  alpine sh -c "
    set -e
    FILES='prod.db'
    for f in prod.db-journal prod.db-wal prod.db-shm; do
      [ -f \"/data/\$f\" ] && FILES=\"\$FILES \$f\"
    done
    tar czf \"/backup/skladno-$STAMP.tgz\" -C /data \$FILES
  "

echo "Готово: $OUT_DIR/skladno-$STAMP.tgz"
# Оставляем последние 14 архивов, остальные удаляем.
ls -1t "$OUT_DIR"/skladno-*.tgz 2>/dev/null | tail -n +15 | xargs -r rm -f
