#!/usr/bin/env bash
# Boot smoke test of the image of app.getpili.be (hub/), run by CI. It needs a Docker daemon, nothing else:
#
#   scripts/ci-smoke-hub.sh <image>
#
# Starts the container locked down as in service (read-only, no capability) with throw-away keys and one invented
# restaurant, then checks that the server answers, that it hands out the interface and its script, and that nobody
# gets in without signing in.
set -euo pipefail

image="${1:?usage: ci-smoke-hub.sh <image>}"
name="smoke-hub-$$"
work=$(mktemp -d)

cleanup() {
  local rc=$?
  [ "$rc" -eq 0 ] || docker logs "$name" 2>&1 | tail -n 40 || true
  docker rm -fv "$name" >/dev/null 2>&1 || true
  rm -rf "$work"
  exit "$rc"
}
trap cleanup EXIT

docker run --rm "$image" keys >"$work/env"
cat >"$work/restaurants.json" <<'JSON'
[{"slug":"a","name":"A","urls":{"shop":"https://a.example.test","api":"https://api.example.test","images":"https://i.example.test"}}]
JSON
chmod 755 "$work"
chmod 644 "$work/restaurants.json"
docker run -d --name "$name" --read-only --cap-drop ALL -p 127.0.0.1::8080 --env-file "$work/env" \
  -e HUB_PUBLIC_URL=https://app.example.test -e HUB_MAIL=log -e HUB_SUPER_ADMINS=pili@example.test \
  -v "$work/restaurants.json:/etc/hub/restaurants.json:ro" "$image" >/dev/null
base="http://$(docker port "$name" 8080/tcp | head -n 1)"

get() { curl --noproxy 127.0.0.1 --silent --show-error --max-time 5 "$@"; }
for _ in $(seq 30); do
  [ "$(get "$base/healthz" 2>/dev/null)" = ok ] && break
  sleep 0.5
done
[ "$(get "$base/healthz")" = ok ] || { echo "::error::/healthz does not answer"; exit 1; }

script=$(get "$base/" | grep -oE '/assets/[^"]+\.js' | head -n 1)
[ -n "$script" ] || { echo "::error::the page names no script"; exit 1; }
get -o /dev/null -w '%{content_type}' "$base$script" | grep -q javascript || { echo "::error::$script is not a script"; exit 1; }
for request in "GET /api/people" "POST /r/a/api/v1/graphql"; do
  code=$(get -o /dev/null -w '%{http_code}' -X "${request%% *}" "$base${request#* }")
  case "$code" in 4??) ;; *) echo "::error::$request answers $code to a stranger"; exit 1 ;; esac
done
echo "The image answers, serves the interface and keeps strangers out."
