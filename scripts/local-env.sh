#!/bin/sh
# Writes .env.local for the local Supabase. Keeps provider keys that are already there.
set -eu
cd "$(dirname "$0")/.."
touch .env.local
value() { npx supabase status -o env 2>/dev/null | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p"; }
put() { grep -v "^$1=" .env.local > .env.local.tmp || true; printf '%s=%s\n' "$1" "$2" >> .env.local.tmp; mv .env.local.tmp .env.local; }
put NEXT_PUBLIC_APP_URL http://localhost:3060
put NEXT_PUBLIC_SUPABASE_URL "$(value API_URL)"
put NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY "$(value PUBLISHABLE_KEY)"
put SUPABASE_SECRET_KEY "$(value SECRET_KEY)"
put DATABASE_URL "$(value DB_URL)"
grep -q '^DEMO_PASSWORD=' .env.local || put DEMO_PASSWORD "$(openssl rand -hex 12)"
grep -q '^DEMO_EMAIL=' .env.local || put DEMO_EMAIL demo@vendor-screening.test
chmod 600 .env.local
