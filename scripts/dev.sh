#!/usr/bin/env bash
# `pnpm dev:serve`: the nginx dev gateway (nginx.dev.conf, http://dev.test) in
# front of `pnpm dev` (every workspace dev task through Turbo). Stopping
# `pnpm dev` (Ctrl-C) stops nginx too.
set -uo pipefail
cd "$(dirname "$0")/.."

if ! command -v nginx >/dev/null 2>&1; then
  echo "nginx is not installed (brew install nginx, apt install nginx)." >&2
  exit 1
fi
if ! grep -qE '^[^#]*[[:space:]]dev\.test([[:space:]]|$)' /etc/hosts; then
  echo "warning: dev.test is not in /etc/hosts; add: 127.0.0.1 dev.test" >&2
fi

# Port 80 taken (often another dev:serve): stop before starting a second `pnpm dev`.
if (exec 3<>/dev/tcp/127.0.0.1/80) 2>/dev/null; then
  echo "Port 80 is already in use (another pnpm dev:serve?). Stop it first." >&2
  exit 1
fi

nginx -c "$PWD/nginx.dev.conf" -g 'daemon off;' &
nginx_pid=$!

cleanup() {
  kill "$nginx_pid" >/dev/null 2>&1 || true
  wait "$nginx_pid" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# nginx exits at once when its config is wrong or port 80 is taken.
sleep 0.5
if ! kill -0 "$nginx_pid" 2>/dev/null; then
  echo "nginx did not start (port 80 in use? see /tmp/cms-nginx-dev.error.log)." >&2
  exit 1
fi
echo "Dev gateway: http://dev.test (client), http://dev.test/strapi/ (Strapi API), http://dev.test/mails/ (Mailpit)"
echo "Strapi admin: http://localhost:1337/admin"

pnpm dev
