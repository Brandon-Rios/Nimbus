#!/usr/bin/env bash
# Sets up bot computers on this Linux machine: Docker, the desktop image and the helper that starts them.
#   sudo bash deploy/computer/setup.sh                      asks for what it needs
#   sudo bash deploy/computer/setup.sh --nimbus http://10.0.0.20:8787 --yes
# Options:
#   --nimbus <url>    where Nimbus runs, as this machine reaches it
#   --address <ip>    this machine's address for Nimbus to use (default: the one it reaches Nimbus from)
#   --port <n>        port of the helper (default 8788)
#   --yes             install Docker and Node without asking
# The Claude token can come from CLAUDE_CODE_OAUTH_TOKEN. Run it again any time: it keeps tokens and bots' files.
set -euo pipefail
say() { printf '%s\n' "$*"; }
# With the command from Settings → Bot computers, Nimbus shows how far this is, and gets the result by itself.
CONNECT="${NIMBUS_CONNECT:-}" PIN="${NIMBUS_PIN:-}" SAID=""
tell() { # sends one line of JSON and prints Nimbus's answer
  [ -n "$CONNECT" ] || return 0
  { printf 'url = "%s"\n' "$CONNECT"; if [ -n "$PIN" ]; then printf 'insecure\npinnedpubkey = "sha256//%s"\n' "$PIN"; fi; printf 'data = "%s"\n' "$(printf '%s' "$1" | sed 's/[\\"]/\\&/g')"; } |
    curl -sS -m 20 -H 'content-type: application/json' -K - 2>/dev/null || true; }
step() { tell "{\"step\":\"$1\"}" >/dev/null; }
stop() { SAID=1; tell "{\"error\":\"$(printf '%s' "$*" | tr -d '\\"' | tr '\n\t' '  ')\"}" >/dev/null; printf 'Stopped: %s\n' "$*" >&2; exit 1; }
TMP=""; finish() { local rc=$?; [ -z "$TMP" ] || rm -rf "$TMP"; if [ "$rc" != 0 ] && [ -z "$SAID" ]; then SAID=1; tell '{"error":"the setup broke off. The terminal shows why."}' >/dev/null; fi; }
trap finish EXIT
NIMBUS="" ADDRESS="" PORT="" YES=0
while [ $# -gt 0 ]; do case "$1" in
  --nimbus|--address|--port) [ -n "${2:-}" ] || stop "$1 needs a value"
    case "$1" in --nimbus) NIMBUS="$2" ;; --address) ADDRESS="$2" ;; --port) PORT="$2" ;; esac; shift 2 ;;
  --yes) YES=1; shift ;;
  -h|--help) sed -n '2,11s/^# \{0,1\}//p' "$0"; exit 0 ;;
  *) stop "unknown option $1" ;; esac; done

HERE="$(cd "$(dirname "$0")" && pwd)" ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APP=/opt/nimbus-computers ENV_FILE=/etc/nimbus-computers.env UNIT=/etc/systemd/system/nimbus-agent.service
OLD_ENV=/opt/nimbus/deploy/computer/agent.env RUN_AS=nimbus-agent IMAGE=nimbus-computer
TTY=0; if { : </dev/tty; } 2>/dev/null; then TTY=1; fi
ask() { local a=""; if [ "$TTY" = 1 ]; then read -r -p "$1" a </dev/tty || true; fi; printf '%s' "$a"; }
agree() { [ "$YES" = 1 ] && return 0; [ "$TTY" = 1 ] || return 1; case "$(ask "$1 [y/N] ")" in y|Y|yes) return 0 ;; *) return 1 ;; esac; }

[ "$(id -u)" = 0 ] || stop "run this with sudo in front"
[ "$(uname -s)" = Linux ] || stop "this script is for Linux. On Windows or a Mac, run it inside a Linux VM."
[ -d /run/systemd/system ] || stop "this machine doesn't use systemd, which keeps the helper running"
case "$(uname -m)" in x86_64|aarch64|arm64) ;; *) stop "the desktop image needs a 64-bit Intel, AMD or ARM processor" ;; esac
for f in "$HERE/agent.mjs" "$HERE/Dockerfile" "$HERE/desktop.sh" "$HERE/nimbus-agent.service" "$ROOT/hooks/approval-hook.js"; do
  [ -f "$f" ] || stop "$f is missing. Copy the whole Nimbus folder to this machine and run the script from there."; done
for c in curl ip runuser; do command -v "$c" >/dev/null || stop "install $c first"; done

# Settings from an earlier setup, by this script or by hand.
KEEP=""; for f in "$ENV_FILE" "$OLD_ENV"; do if [ -f "$f" ]; then KEEP="$f"; break; fi; done
saved() { [ -n "$KEEP" ] || return 0; sed -n "s/^$1=//p" "$KEEP" | tail -n 1 | sed "s/^\([\"']\)\(.*\)\1\$/\2/"; }

# ---------- addresses ----------
main_ip() { ip -4 route get "$1" 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1; }
PORT="${PORT:-$(saved AGENT_PORT)}"; PORT="${PORT:-8788}"
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ] || stop "the port must be a number from 1024 to 65535"
NIMBUS="${NIMBUS:-$(saved NIMBUS_CALLBACK_URL)}"
if [ -z "$NIMBUS" ]; then
  GUESS=""; if curl -s -o /dev/null -m 3 http://127.0.0.1:8787/login; then GUESS="http://$(main_ip 1.1.1.1):8787"; fi
  NIMBUS="$(ask "Address of Nimbus${GUESS:+ (Enter for $GUESS)}, such as http://10.0.0.20:8787: ")"; NIMBUS="${NIMBUS:-$GUESS}"
  [ -n "$NIMBUS" ] || stop "say where Nimbus runs, with --nimbus http://<address>:8787"
fi
NIMBUS="${NIMBUS%/}"
[[ "$NIMBUS" =~ ^https?://([A-Za-z0-9.-]+)(:[0-9]{1,5})?$ ]] || stop "the Nimbus address should look like http://10.0.0.20:8787"
NIMBUS_HOST="${BASH_REMATCH[1]}"
case "$NIMBUS_HOST" in localhost|127.*) stop "inside a bot computer, $NIMBUS_HOST means the bot computer itself. Use this machine's network address." ;; esac
NIMBUS_IP="$(getent ahostsv4 "$NIMBUS_HOST" | awk 'NR==1{print $1}' || true)"; [ -n "$NIMBUS_IP" ] || stop "can't find $NIMBUS_HOST on the network"
ADDRESS="${ADDRESS:-$(main_ip "$NIMBUS_IP")}"
# On the same machine, the route to its own address can start at 127.0.0.1.
case "$ADDRESS" in 127.*) ADDRESS="$NIMBUS_IP" ;; esac
ip -4 -o addr show | awk '{sub(/\/.*/,"",$4); print $4}' | grep -qxF -- "$ADDRESS" || stop "$ADDRESS isn't an address of this machine. Choose one with --address."
# Bots' screens and the helper must not face the internet; Docker's ports skip ufw, so a firewall rule there wouldn't help.
[[ "$ADDRESS" =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]] ||
  stop "$ADDRESS is a public address. Use a private network such as Tailscale between Nimbus and this machine, and give its addresses with --nimbus and --address."

# ---------- Docker and Node ----------
TMP="$(mktemp -d)"; step docker
if ! command -v docker >/dev/null; then
  agree "Docker isn't installed. Install it from get.docker.com?" || stop "install Docker, then run this again (or add --yes)"
  say "Installing Docker…"; curl -fsSL https://get.docker.com -o "$TMP/docker.sh"
  sh "$TMP/docker.sh" || stop "Docker's installer failed. Install Docker with your system's own steps, then run this again."
fi
systemctl enable --now docker >/dev/null 2>&1 || true
docker info >/dev/null 2>&1 || stop "Docker doesn't run here. Check: systemctl status docker. In a Proxmox container, turn on nesting first; a VM is simpler."
getent group docker >/dev/null || stop "there is no docker group. This needs the normal Docker install, not rootless Docker or Podman."

# The helper has its own user. The docker group is as strong as root, so Nimbus's user, which bots run as, must not get it.
id "$RUN_AS" >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/nimbus-agent --shell "$(command -v nologin || echo /usr/sbin/nologin)" "$RUN_AS"
usermod -aG docker "$RUN_AS"
step node; NODE=""
find_node() { # one the helper's user can run too: a Node inside someone's home folder doesn't count
  local n; for n in "$(command -v node || true)" /usr/bin/node /usr/local/bin/node; do
    if [ -n "$n" ] && (cd / && runuser -u "$RUN_AS" -- "$n" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)') >/dev/null 2>&1; then NODE="$n"; return 0; fi; done; return 1; }
if ! find_node; then
  command -v apt-get >/dev/null || stop "install Node 22 or newer for all users, then run this again"
  agree "Node 22 isn't installed for all users. Install it from nodesource.com?" || stop "install Node 22 or newer, then run this again (or add --yes)"
  say "Installing Node 22…"; curl -fsSL https://deb.nodesource.com/setup_22.x -o "$TMP/node.sh"; bash "$TMP/node.sh"; apt-get install -y nodejs
  hash -r; find_node || stop "Node 22 still doesn't run for the user $RUN_AS"
fi

# ---------- tokens ----------
TOKEN="$(saved AGENT_TOKEN)"; [ "${#TOKEN}" -ge 16 ] || TOKEN="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
CLAUDE="${CLAUDE_CODE_OAUTH_TOKEN:-$(saved CLAUDE_CODE_OAUTH_TOKEN)}"
if [ -z "$CLAUDE" ] && [ "$TTY" = 1 ] && [ -z "$CONNECT" ]; then
  say "Bots sign in with the Claude token saved in Nimbus (Settings → Claude account). If there is none, make one with: claude setup-token"
  read -r -s -p "Paste a Claude token, or press Enter to use the one in Nimbus: " CLAUDE </dev/tty || true; echo
fi
for t in "$TOKEN" "$CLAUDE"; do [[ "$t" =~ ^[A-Za-z0-9._~+/=-]*$ ]] || stop "a token has characters that don't belong in it. Paste it again, without spaces or quotes."; done
ZONE="$(saved TZ)"; [ -n "$ZONE" ] || ZONE="$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || true)"

# ---------- the desktop image ----------
# Only the three files it needs go to Docker, never the Nimbus folder with its data and settings.
mkdir -p "$TMP/image/deploy/computer" "$TMP/image/hooks"
cp "$HERE/Dockerfile" "$HERE/desktop.sh" "$TMP/image/deploy/computer/"; cp "$ROOT/hooks/approval-hook.js" "$TMP/image/hooks/"
step image; say "Building the desktop image. The first time, this downloads a few GB and takes several minutes…"
docker build -f "$TMP/image/deploy/computer/Dockerfile" -t "$IMAGE" "$TMP/image" || stop "the image didn't build. The error is above."

# ---------- the helper ----------
step helper
install -d -m 755 "$APP"; install -m 644 "$HERE/agent.mjs" "$APP/agent.mjs"
{ if [ -n "$KEEP" ]; then grep -E '^[A-Z_]+=' "$KEEP" | grep -vE '^(AGENT_TOKEN|AGENT_PORT|AGENT_HOST|CLAUDE_CODE_OAUTH_TOKEN|NIMBUS_CALLBACK_URL|TZ)=' || true; fi
  printf '%s\n' "AGENT_TOKEN=$TOKEN" "AGENT_PORT=$PORT" "AGENT_HOST=$ADDRESS" "NIMBUS_CALLBACK_URL=$NIMBUS" "TZ=${ZONE:-Etc/UTC}"
  if [ -n "$CLAUDE" ]; then printf '%s\n' "CLAUDE_CODE_OAUTH_TOKEN=$CLAUDE"; fi; } > "$TMP/env"
install -m 600 "$TMP/env" "$ENV_FILE"
sed "s|^ExecStart=.*|ExecStart=$NODE agent.mjs|" "$HERE/nimbus-agent.service" > "$TMP/unit"
if [ -f "$UNIT" ] && ! cmp -s "$TMP/unit" "$UNIT"; then cp "$UNIT" "$UNIT.before-setup"; fi
install -m 644 "$TMP/unit" "$UNIT"
systemctl daemon-reload; systemctl enable nimbus-agent >/dev/null 2>&1; systemctl restart nimbus-agent

URL="http://$ADDRESS:$PORT" OK=0
printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" > "$TMP/curl"; chmod 600 "$TMP/curl"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS -m 5 -K "$TMP/curl" "$URL/health" 2>/dev/null | grep -q '"docker":"'; then OK=1; break; fi; sleep 1; done
[ "$OK" = 1 ] || stop "the helper didn't start, or can't use Docker. See why with: journalctl -u nimbus-agent -n 30"

# From inside a container, because that is where bots ask for approval.
if ! docker run --rm --entrypoint curl "$IMAGE" -s -o /dev/null -m 10 "$NIMBUS/login"; then
  say ""; say "Warning: a bot computer can't reach Nimbus at $NIMBUS yet, so its bots would be refused every action."
  if ip -4 -o addr show | awk '{sub(/\/.*/,"",$4); print $4}' | grep -qxF -- "$NIMBUS_IP"; then
    NET="$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Subnet}}' 2>/dev/null || true)"
    say "Check that Nimbus is running and that this machine's firewall lets Docker (${NET:-its network}) reach its port."
  else say "Check that Nimbus is running and that its firewall lets $ADDRESS reach its port."; fi
  case "$NIMBUS" in https:*) say "An https address needs a certificate that bot computers trust; Nimbus's own one isn't. The http address works." ;; esac
fi

if [ -n "$CONNECT" ]; then
  step connecting; ANSWER="$(tell "{\"url\":\"$URL\",\"token\":\"$TOKEN\"}")"
  case "$ANSWER" in *'"ok":true'*) say ""; say "Done. Bot computers are connected to Nimbus. You can close this window."; exit 0 ;; esac
  SAID=1; say ""; say "Nimbus couldn't connect by itself: $(printf '%s' "${ANSWER:-no answer}" | sed 's/.*"error":"\(.*\)".*/\1/')"
fi
say ""; say "Bot computers are ready. In Nimbus, open Settings → Bot computers and paste:"
say "  Agent URL      $URL"; say "  Agent token    $TOKEN"; say "  Callback URL   $NIMBUS"
say "They go under Connect by hand. Then turn on Own computer in a bot's settings."
say "Keep the token private: with it, someone on your network can control the bot computers."
