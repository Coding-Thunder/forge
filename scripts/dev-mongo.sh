#!/usr/bin/env bash
# dev-mongo.sh: start, stop or report a project-local MongoDB single-node replica set for FORGE development.
# Inputs: one argument start|stop|status; optional env FORGE_MONGO_PORT (default 27018) and FORGE_MONGO_DIR (default .data/mongo).
# Outputs: mongod on 127.0.0.1:$PORT with replica set "rs0" (so transactions work); log and pid files under .data/.
set -euo pipefail

cd "$(dirname "$0")/.."

PORT="${FORGE_MONGO_PORT:-27018}"
DIR="${FORGE_MONGO_DIR:-.data/mongo}"
RS="rs0"
LOG=".data/mongo-${PORT}.log"
PIDFILE="$(pwd)/.data/mongo-${PORT}.pid"

need() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "error: '$1' not found on PATH. Install MongoDB Community Server and mongosh (e.g. 'brew install mongodb-community mongosh')." >&2
    exit 1
  }
}

is_running() {
  [[ -f "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null
}

start() {
  need mongod
  need mongosh
  mkdir -p "$DIR" .data
  if is_running; then
    echo "mongod already running on port ${PORT} (pid $(cat "$PIDFILE"))"
  else
    # mongod's --fork is not supported on macOS, so detach it with nohup instead.
    nohup mongod --dbpath "$DIR" --port "$PORT" --bind_ip 127.0.0.1 --replSet "$RS" \
      --logpath "$LOG" --logappend >/dev/null 2>&1 &
    echo $! >"$PIDFILE"
    disown || true
    echo "mongod started on port ${PORT} (data: ${DIR}, log: ${LOG})"
  fi
  # Initiate the replica set once, then wait until this node is primary.
  mongosh --quiet --port "$PORT" --eval "
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) {
      try { db.adminCommand({ ping: 1 }); ok = true; } catch (e) { sleep(250); }
    }
    if (!ok) { print('mongod did not answer pings'); quit(1); }
    try { rs.status(); } catch (e) {
      rs.initiate({ _id: '${RS}', members: [{ _id: 0, host: '127.0.0.1:${PORT}' }] });
      print('replica set ${RS} initiated');
    }
    let primary = false;
    for (let i = 0; i < 80 && !primary; i++) {
      primary = db.hello().isWritablePrimary === true;
      if (!primary) sleep(250);
    }
    if (!primary) { print('node did not become primary'); quit(1); }
    print('ready: mongodb://127.0.0.1:${PORT}/forge?replicaSet=${RS}');
  "
}

stop() {
  if is_running; then
    mongosh --quiet --port "$PORT" admin --eval "db.shutdownServer()" >/dev/null 2>&1 || kill "$(cat "$PIDFILE")"
    rm -f "$PIDFILE"
    echo "mongod on port ${PORT} stopped"
  else
    echo "mongod on port ${PORT} is not running"
  fi
}

status() {
  if is_running; then
    echo "running on port ${PORT} (pid $(cat "$PIDFILE"))"
    mongosh --quiet --port "$PORT" --eval "const h = db.hello(); print('replica set: ' + h.setName + ', primary: ' + h.isWritablePrimary)"
  else
    echo "not running"
  fi
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  status) status ;;
  *) echo "usage: $0 start|stop|status" >&2; exit 2 ;;
esac
