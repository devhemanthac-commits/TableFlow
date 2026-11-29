#!/bin/sh
set -eu
[ "$APP_ENV" = development ] || { echo 'Compose requires APP_ENV=development'; exit 1; }
umask 077
node scripts/local-env.mjs
npm run migrate
npm run seed
staff_file=$(mktemp --suffix=.sql /tmp/staff.XXXXXXXX)
trap 'rm -f "$staff_file"' EXIT
node scripts/seed-staff.mjs > "$staff_file"
./node_modules/.bin/wrangler d1 execute DB --local --persist-to /state/d1 --file "$staff_file"
rm -f "$staff_file"
exec ./node_modules/.bin/wrangler dev --local --ip 0.0.0.0 --port 8787 --persist-to /state/d1
