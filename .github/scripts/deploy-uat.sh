#!/usr/bin/env bash
#
# Runs ON the UAT host. .github/workflows/deploy-uat.yaml sends it over AWS
# Systems Manager (no SSH key, no inbound port).
#
# Puts one image from ECR on the host, checks the site answers, and puts the
# previous image back if it does not. The host's compose file is the one in this
# repository (.github/scripts/docker-compose.uat.yml), sent along as COMPOSE_B64.
#
# Environment (set by the workflow):
#   IMAGE_URI    full image reference in ECR, e.g. <account>.dkr.ecr.ca-central-1.amazonaws.com/bc-buildingcode/app:interactive-a1b2c3d
#   REGISTRY     the ECR registry host name
#   REGION       AWS region of the registry
#   COMPOSE_B64  the compose file, base64 encoded
#   APP_DIR      optional: where the compose file and .env live (default /opt/bcbc)
#   APP_PORT     optional: the host port the site is published on (default 9090)
#
# Exit codes: 0 deployed, 1 failed (rolled back where possible).

set -uo pipefail

: "${IMAGE_URI:?IMAGE_URI is not set}"
: "${REGISTRY:?REGISTRY is not set}"
: "${REGION:?REGION is not set}"
: "${COMPOSE_B64:?COMPOSE_B64 is not set}"
APP_DIR="${APP_DIR:-/opt/bcbc}"
PORT="${APP_PORT:-9090}"
CONTAINER=interactive-bcbc-app
PROJECT=bcbc

log() { printf '[deploy] %s\n' "$*"; }

mkdir -p "$APP_DIR"
cd "$APP_DIR" || { log "ERROR: cannot enter $APP_DIR"; exit 1; }
log "host: $(hostname), directory: $APP_DIR"

PREVIOUS=$(docker inspect --format '{{.Config.Image}}' "$CONTAINER" 2>/dev/null || true)
log "currently running: ${PREVIOUS:-nothing}"
log "deploying:         $IMAGE_URI"

# ------------------------------------------------------------------ pull -----

aws ecr get-login-password --region "$REGION" \
  | docker login --username AWS --password-stdin "$REGISTRY" >/dev/null || {
    log "ERROR: could not log in to $REGISTRY (does the host's role allow ECR pulls?)"
    exit 1
  }
# `docker login` stores a 12-hour token in this account's ~/.docker/config.json.
# Take it out again however the script ends, so no token stays on the host.
trap 'docker logout "$REGISTRY" >/dev/null 2>&1 || true' EXIT

# Pull before changing anything, so a missing image or a network problem leaves
# the running site exactly as it was.
if ! docker pull "$IMAGE_URI"; then
  log "ERROR: could not pull $IMAGE_URI. Nothing was changed."
  exit 1
fi

# ---------------------------------------------------------------- deploy -----

STAMP=$(date +%Y%m%d-%H%M%S)
[ -f .env ] && cp -p .env ".env.bak-$STAMP"
[ -f docker-compose.yml ] && cp -p docker-compose.yml "docker-compose.yml.bak-$STAMP"

printf '%s' "$COMPOSE_B64" | base64 -d > docker-compose.yml || { log "ERROR: could not write the compose file"; exit 1; }
printf 'APP_IMAGE=%s\n' "$IMAGE_URI" > .env

HEALTHY=false
if docker compose -p "$PROJECT" up -d; then
  # The site must answer, not merely be running. curl prints 000 and exits
  # non-zero when nothing is listening, so its exit status is ignored and only
  # the printed code counts: a 2xx from /health is healthy.
  for _ in $(seq 1 36); do
    CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${PORT}/health" 2>/dev/null) || true
    case "$CODE" in
      2[0-9][0-9])
        log "health check: HTTP $CODE"
        HEALTHY=true
        break
        ;;
    esac
    sleep 5
  done
else
  log "docker compose up failed"
fi

if [ "$HEALTHY" = "true" ]; then
  docker image prune -f >/dev/null 2>&1 || true
  # Keep a few backups, not all of them.
  ls -1t .env.bak-* 2>/dev/null | tail -n +6 | xargs -r rm -f
  ls -1t docker-compose.yml.bak-* 2>/dev/null | tail -n +6 | xargs -r rm -f
  log "DEPLOY_OK $IMAGE_URI"
  exit 0
fi

# -------------------------------------------------------------- rollback -----

log "health check failed after 180 seconds"
docker compose -p "$PROJECT" logs --tail 40 "$CONTAINER" 2>&1 | sed 's/^/[site] /' || true

if [ -n "$PREVIOUS" ] && docker image inspect "$PREVIOUS" >/dev/null 2>&1; then
  log "rolling back to $PREVIOUS"
  [ -f ".env.bak-$STAMP" ] && cp -p ".env.bak-$STAMP" .env || printf 'APP_IMAGE=%s\n' "$PREVIOUS" > .env
  [ -f "docker-compose.yml.bak-$STAMP" ] && cp -p "docker-compose.yml.bak-$STAMP" docker-compose.yml
  docker compose -p "$PROJECT" up -d
  log "rolled back to $PREVIOUS"
else
  log "nothing to roll back to; the failed container is left for inspection"
fi
exit 1
