#!/bin/sh
set -eu
cd /root/lms-system-build
umask 077
dc() { docker compose --env-file .env -f docker-compose.npm.yml "$@"; }
check_window() {
    active=$(dc exec -T db sh -c 'exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At' < "$1")
    printf 'Active or ambiguous exam attempts: %s\n' "$active"
    test "$active" = 0
}
exam_sql=${1:?exam SQL required}
check_window "$exam_sql"
backup=$(mktemp -d /root/fenomen-release-backup.XXXXXXXX)
dc exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup/database.dump"
dc exec -T backend tar -C /app/uploads -czf - . > "$backup/uploads.tar.gz"
(cd "$backup" && sha256sum database.dump uploads.tar.gz > SHA256SUMS && sha256sum -c SHA256SUMS)
tar -tzf "$backup/uploads.tar.gz" >/dev/null
image=$(docker inspect --format '{{.Config.Image}}' "$(dc ps -q db)")
restore=$(docker run -d --network none --tmpfs /var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust "$image")
trap 'docker rm -f "$restore" >/dev/null 2>&1 || true' EXIT
tries=0
until docker exec "$restore" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do
    tries=$((tries+1)); test "$tries" -lt 45; sleep 1
done
docker exec -i "$restore" pg_restore -h 127.0.0.1 -U postgres -d postgres --no-owner --no-privileges --exit-on-error < "$backup/database.dump"
docker exec "$restore" psql -h 127.0.0.1 -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c 'SELECT stored_name FROM files' > "$backup/references.txt"
tar -tzf "$backup/uploads.tar.gz" | sed 's#^\./##' > "$backup/archive-files.txt"
while IFS= read -r file; do grep -Fx -- "$file" "$backup/archive-files.txt" >/dev/null; done < "$backup/references.txt"
rm "$backup/references.txt" "$backup/archive-files.txt"
printf 'Verified backup: %s\n' "$backup"
check_window "$exam_sql"
