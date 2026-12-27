#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${DONGCHEN_APP_VERSION:-0.5.2}"
NOTES="${NOTES:-Mobile PWA update}"
if [[ "${1:-}" != "--skip-build" ]]; then
  (cd "$ROOT/app" && npm run build)
fi
mkdir -p "$ROOT/dist"
ARCHIVE="$ROOT/dist/dongchen-mobile-web-${VERSION}.zip"
(cd "$ROOT/app/dist" && zip -qr "$ARCHIVE" .)
SHA="$(shasum -a 256 "$ARCHIVE" | awk '{print $1}')"
: "${CLOUD_PUSH_URL:?CLOUD_PUSH_URL is required}"
curl --fail-with-body -X POST "${CLOUD_PUSH_URL%/}/api/admin/releases" \
  -H "Authorization: Bearer ${CLOUD_ADMIN_TOKEN:-}" \
  -F "file=@${ARCHIVE}" -F "platform=mobile-web" -F "version=${VERSION}" \
  -F "notes=${NOTES}" -F "signature=sha256:${SHA}"
