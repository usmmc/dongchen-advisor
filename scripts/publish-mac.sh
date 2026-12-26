#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "Publish error: $*" >&2; exit 1; }
usage() {
    cat <<'USAGE'
Usage: scripts/publish-mac.sh [--url URL] [--token TOKEN] [--notes NOTES] [--skip-build]
USAGE
}

cloud_url="${CLOUD_PUSH_URL:-}"
admin_token="${CLOUD_ADMIN_TOKEN:-}"
notes="${RELEASE_NOTES:-}"
skip_build=0
while (($#)); do
    case "$1" in
        --url)
            (($# >= 2)) || fail '--url requires a value'
            cloud_url="$2"
            shift 2
            ;;
        --token)
            (($# >= 2)) || fail '--token requires a value'
            admin_token="$2"
            shift 2
            ;;
        --notes)
            (($# >= 2)) || fail '--notes requires a value'
            notes="$2"
            shift 2
            ;;
        --skip-build)
            skip_build=1
            shift
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            fail "unknown argument: $1"
            ;;
    esac
done

[[ -n "$cloud_url" ]] || fail 'Set CLOUD_PUSH_URL or pass --url'
[[ -n "$admin_token" ]] || fail 'Set CLOUD_ADMIN_TOKEN or pass --token'
command -v curl >/dev/null || fail 'Missing curl'
command -v python3 >/dev/null || fail 'Missing python3'

if (( ! skip_build )); then
    RELEASE_NOTES="$notes" ./scripts/build-mac.sh
fi

bundle="$PWD/desktop/src-tauri/target/release/bundle"
artifact="$bundle/macos/Dongchen Advisor.app.tar.gz"
signature_file="$artifact.sig"
[[ -s "$artifact" ]] || fail "Missing updater artifact $artifact"
[[ -s "$signature_file" ]] || fail "Missing updater signature $signature_file"

version="$(python3 - "$PWD/desktop/src-tauri/tauri.conf.json" <<'PY'
import json
import sys
with open(sys.argv[1], encoding="utf-8") as config_file:
    print(json.load(config_file)["version"])
PY
)"
signature="$(<"$signature_file")"
response="$(
    curl -fsS -X POST "${cloud_url%/}/api/admin/releases" \
        -H "Authorization: Bearer ${admin_token}" \
        -F "file=@${artifact}" \
        --form-string "version=${version}" \
        --form-string "signature=${signature}" \
        --form-string "notes=${notes}" \
        --form-string "platform=darwin-aarch64"
)" || fail 'Release upload failed'

python3 -c '
import json
import sys

result = json.loads(sys.stdin.read())
if isinstance(result, dict):
    notified = next(
        (result[key] for key in (
            "notified_clients",
            "notified_client_count",
            "notified_clients_count",
            "notified_count",
            "clients_notified",
            "notified",
        )
         if key in result),
        None,
    )
    if notified is not None:
        result["notified_clients"] = notified
print(json.dumps(result, ensure_ascii=False, indent=2))
' <<<"$response"
