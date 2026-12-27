# Source this to run the API, worker or tests on the host against the compose services.
#   docker compose up -d --wait postgres storage temporal && source backend/scripts/dev-env.sh
_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
set -a
source "$_root/.env"
OFFCUT_DATABASE_URL="postgresql://offcut_app:${OFFCUT_DB_APP_PASSWORD}@localhost:5432/offcut"
OFFCUT_DATABASE_OWNER_URL="postgresql://offcut_owner:${POSTGRES_PASSWORD}@localhost:5432/offcut"
OFFCUT_S3_ENDPOINT=http://localhost:8333
OFFCUT_S3_PUBLIC_ENDPOINT=http://localhost:8333
OFFCUT_S3_ACCESS_KEY="$S3_ACCESS_KEY"
OFFCUT_S3_SECRET_KEY="$S3_SECRET_KEY"
OFFCUT_API_URL=http://localhost:8000
set +a
unset _root
