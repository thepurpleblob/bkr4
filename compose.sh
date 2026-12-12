#!/bin/sh
set -eu

cd "$(dirname "$0")"
if [ "$#" -eq 0 ]; then
    set -- up -d --build bkrailway social-previews
fi
exec docker compose --env-file .env --env-file .env.directus "$@"
