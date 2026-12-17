#!/bin/sh
set -eu
# Restart contract: bring the preview server back after a revive.
# The Freebuff preview proxies this chat's dev server on port 3000, so Vite
# listens there (vite.config.ts keeps 8080 for the template contract).
# `scripts/with-app-env.mjs` keeps .grok/app-env.json in the environment, the
# same way `npm run dev` does.
cd "$(dirname "$0")"
if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:3000/; then
  exit 0
fi
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.freebuff.site,.agent37.app \
  node scripts/with-app-env.mjs ./node_modules/.bin/vite dev \
  --host 0.0.0.0 --port 3000 --strictPort >>/tmp/app-startup.log 2>&1 &
