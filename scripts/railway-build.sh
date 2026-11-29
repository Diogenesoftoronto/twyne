#!/usr/bin/env bash
# Railway build step: deploy Convex backend (when key is configured), then
# build the Qwik City frontend + SSR server.
#
# Gating: when CONVEX_DEPLOY_KEY is unset (frontend-only deploys, preview
# environments, local re-runs) we still build the frontend but skip the
# backend push.

set -euo pipefail

# Media (video/audio/large images) lives in the twyne-media bucket, not git.
# Vite copies public/ into dist/, and src/utils/live-voice-local-benchmark.ts
# imports src/assets/live-voice-benchmark.wav?inline, so restore both first.
echo "==> Restoring media from bucket"
# The Railway package-manager pin can lag Bun's S3 client.
for attempt in 1 2 3; do
  if npx --yes bun@1.4.4 scripts/media.ts pull public/assets/ src/assets/; then
    break
  fi
  if [ "$attempt" = 3 ]; then
    exit 1
  fi
done

if [ -n "${CONVEX_DEPLOY_KEY:-}" ]; then
  echo "==> Deploying Convex backend"
  # 1.46 fixes index-removal review with deploy-only keys. Keep CI deployment
  # tooling explicit even when the app's lockfile pins an older client.
  npx --yes convex@1.46.0 deploy --cmd 'bun run build.client && bun run build.server'
else
  echo "==> CONVEX_DEPLOY_KEY not set — building frontend only, skipping convex deploy"
  bun run build.client
  bun run build.server
fi
