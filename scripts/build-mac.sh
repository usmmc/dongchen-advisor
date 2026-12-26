#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

signing_key_file="${HOME:-}/.dongchen-release-keys/dongchen_updater.key"
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" && -f "$signing_key_file" ]]; then
    export TAURI_SIGNING_PRIVATE_KEY="$(<"$signing_key_file")"
    export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
fi
signing_key_present=0
[[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]] && signing_key_present=1

fail() { echo "Build error: $*" >&2; exit 1; }
[[ $(uname -s) == Darwin ]] || fail 'macOS is required'
for tool in node npm cargo rustc; do
    command -v "$tool" >/dev/null || fail "Missing $tool"
done
[[ -x .venv/bin/pyinstaller ]] || fail 'Install PyInstaller in .venv'
[[ -f core/backend_entry.py ]] || fail 'Missing core/backend_entry.py'
target=$(rustc -vV | awk '/^host:/ {print $2}')
name="dongchen-backend-$target"

(cd app && npm run build)
.venv/bin/pyinstaller --clean --noconfirm scripts/dongchen_backend.spec
[[ -s "dist/$name" ]] || fail "Expected dist/$name; check Python and Rust architectures"
bin=desktop/src-tauri/binaries
mkdir -p "$bin"
cp "dist/$name" "$bin/$name"
chmod +x "$bin/$name"
[[ -x "$bin/$name" ]] || fail "Cannot execute $bin/$name"

cd desktop
if [[ ! -x node_modules/.bin/tauri ]]; then
    npm install
fi
npm run build
bundle="$PWD/src-tauri/target/release/bundle"
app="$bundle/macos/Dongchen Advisor.app"
[[ -d "$app" ]] || fail "Missing $app"
shopt -s nullglob
images=("$bundle"/dmg/*.dmg)
(( ${#images[@]} )) || fail "No DMG in $bundle/dmg"

if (( signing_key_present )); then
    artifact="$bundle/macos/Dongchen Advisor.app.tar.gz"
    signature="$artifact.sig"
    [[ -s "$artifact" ]] || fail "Missing updater artifact $artifact"
    [[ -s "$signature" ]] || fail "Missing updater signature $signature"
    manifest="$bundle/latest.json"
    python3 - "$PWD/src-tauri/tauri.conf.json" "$manifest" <<'PY'
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

config_path, manifest_path = map(Path, sys.argv[1:])
version = json.loads(config_path.read_text(encoding="utf-8"))["version"]
signature_path = manifest_path.parent / "macos" / "Dongchen Advisor.app.tar.gz.sig"
manifest = {
    "version": version,
    "notes": os.environ.get("RELEASE_NOTES", ""),
    "pub_date": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    "platforms": {
        "darwin-aarch64": {
            "signature": signature_path.read_text(encoding="utf-8").strip(),
            "url": "Dongchen Advisor.app.tar.gz",
        }
    },
}
manifest_path.write_text(
    json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
)
PY
    du -sh "$app" "${images[@]}" "$artifact" "$signature" "$manifest"
else
    du -sh "$app" "${images[@]}"
    printf 'Updater artifacts not generated (signing key unavailable): %s, %s, %s\n' \
        "$bundle/macos/Dongchen Advisor.app.tar.gz" \
        "$bundle/macos/Dongchen Advisor.app.tar.gz.sig" \
        "$bundle/latest.json"
fi
