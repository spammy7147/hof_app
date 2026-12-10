#!/usr/bin/env bash
set -Eeuo pipefail

export PATH="$HOME/.local/bin:$PATH"

artifact="$WORKSPACE/dist/$EXTENSION_ARTIFACT_NAME"
test -s "$artifact"
digest="$(sha256sum "$artifact" | awk '{print $1}')"

work_dir="$(mktemp -d)"
docker_config="${work_dir}/docker-config"
mkdir -p "$docker_config"
chmod 700 "$docker_config"
trap 'rm -rf "$work_dir"' EXIT

registry_config="${docker_config}/config.json"
printf '%s' "$ZOT_PASS" | oras login "$REGISTRY" \
    -u "$ZOT_USER" \
    --password-stdin \
    --registry-config "$registry_config"

(
    cd "$WORKSPACE/dist"
    oras push "${EXTENSION_OCI_REPO}:${VERSION_NAME}" \
        --registry-config "$registry_config" \
        --artifact-type application/zip \
        --annotation "org.opencontainers.image.revision=${GIT_REVISION}" \
        --annotation "app.jenkins.build=${BUILD_NUMBER}" \
        "${EXTENSION_ARTIFACT_NAME}:application/zip"
)
oras tag "${EXTENSION_OCI_REPO}:${VERSION_NAME}" latest \
    --registry-config "$registry_config"

download_digest="$(curl --fail --silent --show-error --max-time 60 \
    "$EXTENSION_DOWNLOAD_URL" | sha256sum | awk '{print $1}')"
test "$download_digest" = "$digest"
printf 'Published Chrome extension to Zot: %s (%s:%s)\nDownload: %s\n' \
    "$EXTENSION_ARTIFACT_NAME" "$EXTENSION_OCI_REPO" "$VERSION_NAME" "$EXTENSION_DOWNLOAD_URL"
