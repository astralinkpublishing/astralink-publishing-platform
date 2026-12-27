#!/usr/bin/env bash
# Reuse the already verified local browser image. No deployment or cloud login.
set -euo pipefail
cd "$(dirname "$0")/.."
image=astralink-staging-probe
docker image inspect "$image" >/dev/null
test "$(id -u)" != 0 || { echo 'Use a non-root Cloud Shell user.'; exit 1; }
ctx=$(node scripts/prepare-staging-image.mjs --paid-test)
profile=$(mktemp)
trap 'rm -f "$profile"' EXIT
gh api repos/microsoft/playwright/git/blobs/fddc05fb520affb145404e6f6f647ca96af8087d --jq '.content' | base64 -d > "$profile"
echo "cc3e61cabda6bbc1e53e54d27ba4d55a9d3be829b6dd1a596f4a7b31b1cc7849  $profile" | sha256sum -c -
docker run --rm --network none --user "$(id -u):$(id -g)" --security-opt "seccomp=$profile" \
  --mount "type=bind,src=$ctx/staging-test,dst=/app/staging-test,readonly" \
  --mount "type=bind,src=$ctx/scripts,dst=/app/scripts,readonly" \
  --mount "type=bind,src=$ctx/server/publishing-requests,dst=/app/server/publishing-requests,readonly" \
  "$image" node scripts/check-paid-staging.mjs
echo "Staging build context ready: $ctx"
