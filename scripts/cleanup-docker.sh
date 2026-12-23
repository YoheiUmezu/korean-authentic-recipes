#!/usr/bin/env bash
# Remove ONLY this project's Docker leftovers (compose project "korean-recipes"). Dry-run by default.
#
#   scripts/cleanup-docker.sh                 # dry-run: print what would be removed
#   scripts/cleanup-docker.sh --apply         # actually remove (explicit names only)
#   scripts/cleanup-docker.sh --list-targets  # print the name/label scope and exit (never calls docker)
#
# Scope (by exact name / label only — no prune commands, ever):
#   containers : label com.docker.compose.project=korean-recipes  or name korean-recipes-*
#   image      : korean-recipes-collector:local
#   volumes    : korean-recipes_*  (compose-created)
#   networks   : korean-recipes_*  (compose-created)
# Never touched: shared base images (node, mcr.microsoft.com/playwright …), qmcgaw/gluetun, other projects.
set -euo pipefail

PROJECT="korean-recipes"
IMAGE="korean-recipes-collector:local"
APPLY=0
for a in "$@"; do
  case "$a" in
    --apply) APPLY=1 ;;
    --dry-run) APPLY=0 ;;
    --list-targets)
      echo "label=com.docker.compose.project=${PROJECT}"
      echo "container-name=${PROJECT}-*"
      echo "image=${IMAGE}"
      echo "volume-name=${PROJECT}_*"
      echo "network-name=${PROJECT}_*"
      echo "never-removed=qmcgaw/gluetun (and any shared base image)"
      exit 0 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done

command -v docker >/dev/null 2>&1 || { echo "docker CLI not found — nothing to do."; exit 0; }
mode="DRY-RUN (use --apply to remove)"; (( APPLY )) && mode="APPLY"
echo "cleanup-docker [$mode] project=${PROJECT}"

# Keep only names that carry this project's prefix; anything else is dropped even if docker returned it.
only_ours() { grep -E "^${PROJECT}[-_]" || true; }

containers="$( { docker ps -a --filter "label=com.docker.compose.project=${PROJECT}" --format '{{.Names}}'; docker ps -a --filter "name=^${PROJECT}-" --format '{{.Names}}'; } | sort -u | only_ours )"
volumes="$(docker volume ls --filter "name=^${PROJECT}_" --format '{{.Name}}' | only_ours)"
networks="$(docker network ls --filter "name=^${PROJECT}_" --format '{{.Name}}' | only_ours)"
images="$(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -Fx "${IMAGE}" || true)"

act() { # act <label> <cmd...> -- names on stdin
  local label="$1"; shift
  local n=0
  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    n=$((n+1))
    if (( APPLY )); then echo "  removing ${label}: ${name}"; "$@" "$name"; else echo "  would remove ${label}: ${name}"; fi
  done
  (( n )) || echo "  (no ${label} found)"
}
echo "containers:"; printf '%s\n' "$containers" | act container docker rm -f
echo "networks:";   printf '%s\n' "$networks"   | act network   docker network rm
echo "volumes:";    printf '%s\n' "$volumes"    | act volume    docker volume rm
echo "image:";      printf '%s\n' "$images"     | act image     docker rmi
echo "done. (shared base images and qmcgaw/gluetun are never removed)"
