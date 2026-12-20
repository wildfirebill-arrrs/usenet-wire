#!/bin/sh
set -eu

# When started as root (the Unraid default), fix ownership of the data folder
# and drop to PUID:PGID, like other Unraid containers. When started as a
# non-root user, run as-is.
if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  DATA_DIR="${WIRE_DATA_DIR:-/data}"
  mkdir -p "$DATA_DIR"
  chown -R "$PUID:$PGID" "$DATA_DIR"
  exec gosu "$PUID:$PGID" "$@"
fi

exec "$@"
