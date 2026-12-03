#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
export GSETTINGS_SCHEMA_DIR="${GSETTINGS_SCHEMA_DIR:-$PWD/schemas}"

echo "==> Checking required tooling"
required_tools=(
  node yarn
  gjs gnome-extensions
  glib-compile-schemas xgettext msgfmt msgmerge
  make git zip
)
missing_tools=()
for tool in "${required_tools[@]}"; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    missing_tools+=("$tool")
  fi
done
if (( ${#missing_tools[@]} > 0 )); then
  echo "ERROR: missing required tools: ${missing_tools[*]}" >&2
  echo "Install them in .devcontainer/Dockerfile and rebuild the container." >&2
  exit 1
fi

echo "==> Installing JavaScript dependencies"
# No dependency needs lifecycle scripts; skipping them limits supply-chain exposure.
if [[ -f yarn.lock ]]; then
  yarn install --frozen-lockfile --non-interactive --ignore-scripts
else
  yarn install --non-interactive --ignore-scripts
fi

echo "==> Compiling GSettings schema"
glib-compile-schemas --strict schemas/

schema_id="$(grep -oP '(?<=<schema id=")[^"]+' schemas/*.gschema.xml | head -n 1 || true)"
if [[ -z "$schema_id" ]] || ! gsettings list-schemas | grep -qx "$schema_id"; then
  echo "ERROR: GSettings schema not visible (GSETTINGS_SCHEMA_DIR=${GSETTINGS_SCHEMA_DIR})" >&2
  exit 1
fi

echo "==> Security posture"
echo "user: $(id -un) (uid $(id -u))"
if [[ "$(id -u)" -eq 0 ]]; then
  echo "ERROR: expected to run as an unprivileged user, not root." >&2
  exit 1
fi
# `no-new-privileges` alone blocks sudo, so check the image-level hardening separately.
if [[ -e /etc/sudoers.d/node ]]; then
  echo "warning: /etc/sudoers.d/node exists (passwordless sudo grant not removed from image)" >&2
elif sudo -n true 2>/dev/null; then
  echo "warning: passwordless sudo is available (expected: disabled)" >&2
else
  echo "sudo: disabled (as intended)"
fi

echo "==> Tool versions"
node --version
yarn --version
gjs --version
gnome-extensions --version
glib-compile-schemas --version
xgettext --version | head -n 1
