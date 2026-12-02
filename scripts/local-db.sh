#!/usr/bin/env bash
# Guarded helper for this repository's project-local Supabase stack (SL-013).
#
# Target: project_id "backend", database 127.0.0.1:54322 (see supabase/config.toml). The id stays "backend" although the
# folder is gone: it names the local containers and volumes, so renaming it would orphan existing local data.
# It never uses hosted-project flags, never forwards arbitrary arguments, never touches other
# Docker projects (for example the separate superLeagueBackup stack on 55322), and fails fast.
#
#   scripts/local-db.sh check            verify config + running target (read-only)
#   scripts/local-db.sh status           same, then show service URLs (keys hidden)
#   scripts/local-db.sh start            inspect first, then start this project's stack
#   scripts/local-db.sh stop             stop this project's stack
#   scripts/local-db.sh reset [--yes]    DESTRUCTIVE: rebuild local DB from migrations + seed
#   scripts/local-db.sh test             run pgTAP tests against the local DB
#   scripts/local-db.sh psql             open psql on the verified local DB
#   scripts/local-db.sh inventory [file] read-only schema inventory (CSV) of the local DB
set -euo pipefail

EXPECTED_PROJECT="backend"
EXPECTED_PORT="54322"
EXPECTED_HOST="127.0.0.1"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_DIR="${LOCAL_DB_PROJECT_DIR:-$ROOT}"
read -r -a SB <<< "${LOCAL_DB_SUPABASE_CMD:-pnpm exec supabase}"

die() { echo "local-db: $*" >&2; exit 1; }

# CLI 2.x warns about INBUCKET_URL on every status and start although this config uses [local_smtp] and nothing
# here reads that name; the CLI offers no switch for it. Drop that one line, keep all other output and the exit code.
quiet_sb() {
  { "${SB[@]}" "$@" 2>&1 1>&3 | sed '/INBUCKET_URL is deprecated/d' >&2; } 3>&1
}

check_config() {
  local cfg="$PROJECT_DIR/supabase/config.toml"
  [ -f "$cfg" ] || die "missing $cfg"
  local project port
  project="$(sed -nE 's/^project_id *= *"([^"]*)".*/\1/p' "$cfg" | head -n1)"
  port="$(awk '/^\[db\]/{f=1;next} /^\[/{f=0} f && /^port *=/{gsub(/[^0-9]/,"",$0); print; exit}' "$cfg")"
  [ "$project" = "$EXPECTED_PROJECT" ] || die "config project_id is '$project', expected '$EXPECTED_PROJECT'"
  [ "$port" = "$EXPECTED_PORT" ] || die "config [db] port is '$port', expected $EXPECTED_PORT"
}

# config.toml enables Google sign-in with credentials read from the environment. Without real
# credentials the CLI still needs values, so pass harmless placeholders AND turn the provider off
# (SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=false). Left on, Auth sends Google the placeholder client
# id and the user lands on Google's "Error 401: invalid_client" page; switched off, the button shows
# the app's "Google sign-in is not set up" message and email/password sign-in keeps working. Real
# credentials (both id and secret) come from the process environment or the git-ignored
# supabase/.env, are never overridden, and leave the provider on.
#
# config.toml also enables Cloudflare Turnstile for password sign-in. Locally it defaults to
# Cloudflare's published always-pass TEST secret (a public documentation value, not a secret), so
# the stack works out of the box with the matching test site key. A real secret is read from the
# environment or supabase/.env and is never overridden.
google_env_defaults() {
  local var envfile="$PROJECT_DIR/supabase/.env"
  for var in SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET; do
    if [ -n "${!var:-}" ]; then continue; fi
    if [ -f "$envfile" ] && grep -Eq "^${var}=.+" "$envfile"; then continue; fi
    export "$var=google-not-configured"
    export SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=false
  done
  var=SUPABASE_AUTH_CAPTCHA_SECRET
  if [ -z "${!var:-}" ] && ! { [ -f "$envfile" ] && grep -Eq "^${var}=.+" "$envfile"; }; then
    export "$var=1x0000000000000000000000000000000AA"
  fi
}

# Prints the verified database URL (password hidden) or exits non-zero.
verify_target() {
  check_config
  local out url
  out="$(cd "$PROJECT_DIR" && quiet_sb status -o json)" \
    || die "cannot read local Supabase status (is Docker and the stack running?). Not guessing a target."
  url="$(printf '%s' "$out" | grep -o '"DB_URL" *: *"[^"]*"' | head -n1 | sed -E 's/^"DB_URL" *: *"//; s/"$//')"
  [ -n "$url" ] || die "status output has no DB_URL"
  case "$url" in
    postgresql://*@"$EXPECTED_HOST:$EXPECTED_PORT"/*) ;;
    *) die "database target is not $EXPECTED_HOST:$EXPECTED_PORT (refusing to continue)" ;;
  esac
  echo "target: project=$EXPECTED_PROJECT db=$EXPECTED_HOST:$EXPECTED_PORT (local)"
}

confirm_reset() {
  echo "DESTRUCTIVE: this replaces ALL rows in the local database $EXPECTED_HOST:$EXPECTED_PORT (project $EXPECTED_PROJECT)." >&2
  if [ "${1:-}" = "--yes" ]; then return 0; fi
  [ -t 0 ] || die "confirmation required: pass --yes, or run interactively"
  local reply
  read -r -p "Type 'reset $EXPECTED_PORT' to continue: " reply
  [ "$reply" = "reset $EXPECTED_PORT" ] || die "not confirmed; nothing changed"
}

cmd="${1:-}"
[ -n "$cmd" ] || die "usage: local-db.sh {check|status|start|stop|reset [--yes] [--version <timestamp>] [--no-seed]|test|psql|inventory [file]}"
shift

case "$cmd" in
  check)
    verify_target ;;
  status)
    verify_target
    (cd "$PROJECT_DIR" && quiet_sb status -o pretty) ;;
  start)
    check_config
    if (cd "$PROJECT_DIR" && quiet_sb status -o json > /dev/null); then
      verify_target
      echo "already running"
    else
      if [ -z "${LOCAL_DB_SKIP_PORT_CHECK:-}" ] && command -v lsof > /dev/null \
        && lsof -nP -iTCP:"$EXPECTED_PORT" -sTCP:LISTEN > /dev/null; then
        die "port $EXPECTED_PORT is already in use by another process; stop it yourself. Not starting."
      fi
      google_env_defaults
      (cd "$PROJECT_DIR" && quiet_sb start)
      verify_target
    fi ;;
  stop)
    check_config
    (cd "$PROJECT_DIR" && "${SB[@]}" stop) ;;
  reset)
    # reset [--yes] [--version <14-digit migration timestamp>] [--no-seed]
    # --version stops after that migration and --no-seed skips the seed: used by migration rehearsals, which load
    # an older seed and then apply the newer migrations themselves. Still local-only and still confirmed.
    yes=""; version=""; seed="yes"
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --yes) yes="--yes" ;;
        --no-seed) seed="no" ;;
        --version)
          [ "$#" -ge 2 ] || die "--version needs a migration timestamp"
          [[ "$2" =~ ^[0-9]{14}$ ]] || die "--version must be a 14-digit migration timestamp, not '$2'"
          found=""
          for f in "$PROJECT_DIR/supabase/migrations/$2"_*.sql; do [ -f "$f" ] && found="$f"; done
          [ -n "$found" ] || die "no migration $2 in supabase/migrations"
          version="$2"; shift ;;
        *) die "unexpected argument '$1'" ;;
      esac
      shift
    done
    verify_target
    confirm_reset "$yes"
    if [ -n "$version" ] && [ "$seed" = "no" ]; then
      (cd "$PROJECT_DIR" && "${SB[@]}" db reset --local --version "$version" --no-seed)
    elif [ -n "$version" ]; then
      (cd "$PROJECT_DIR" && "${SB[@]}" db reset --local --version "$version")
    elif [ "$seed" = "no" ]; then
      (cd "$PROJECT_DIR" && "${SB[@]}" db reset --local --no-seed)
    else
      (cd "$PROJECT_DIR" && "${SB[@]}" db reset --local)
    fi ;;
  test)
    [ "$#" -eq 0 ] || die "unexpected arguments"
    verify_target
    (cd "$PROJECT_DIR" && "${SB[@]}" test db --local) ;;
  psql)
    [ "$#" -eq 0 ] || die "unexpected arguments"
    verify_target
    exec psql "postgresql://postgres:postgres@$EXPECTED_HOST:$EXPECTED_PORT/postgres" ;;
  inventory)
    # Read-only schema inventory of the local database (CSV), for comparing with another database.
    [ "$#" -le 1 ] || die "unexpected arguments"
    verify_target >&2
    read -r -a PSQL <<< "${LOCAL_DB_PSQL:-psql}"
    sql="$ROOT/scripts/sql/schema-inventory.sql"
    [ -f "$sql" ] || die "missing $sql"
    url="postgresql://postgres:postgres@$EXPECTED_HOST:$EXPECTED_PORT/postgres"
    if [ -n "${1:-}" ]; then
      "${PSQL[@]}" "$url" -q --csv -v ON_ERROR_STOP=1 -f "$sql" > "$1"
      echo "inventory written to $1" >&2
    else
      "${PSQL[@]}" "$url" -q --csv -v ON_ERROR_STOP=1 -f "$sql"
    fi ;;
  *)
    die "unknown command '$cmd'" ;;
esac
