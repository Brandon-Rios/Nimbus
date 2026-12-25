#!/usr/bin/env bash
# Install, set up, reboot, upgrade and remove the packages on a real distribution image with systemd. Needs Docker.
#   packaging/linux/test.sh <image> <folder with the older packages> <folder with the new packages>
set -euo pipefail
image=$1 old=$(cd "$2" && pwd) new=$(cd "$3" && pwd)
name=nimbus-test-$$
case "$(uname -m)" in x86_64) deb=amd64 rpm=x86_64 ;; aarch64) deb=arm64 rpm=aarch64 ;; esac
case "$image" in
  debian*|ubuntu*) kind=deb glob="*_$deb.deb"
    prep='apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -yq systemd systemd-sysv curl iproute2'
    add='DEBIAN_FRONTEND=noninteractive apt-get install -yq' del='apt-get remove -yq nimbus' ;;
  fedora*) kind=fedora glob="*.$rpm.rpm"; prep='dnf install -yq systemd curl iproute util-linux' add='dnf install -yq' del='dnf remove -yq nimbus' ;;
  opensuse*) kind=suse glob="*.$rpm.rpm"; prep='zypper -nq install systemd curl iproute2 util-linux'
    add='zypper -nq install --allow-unsigned-rpm' del='zypper -nq remove nimbus' ;;
  archlinux*) kind=arch glob='*.pkg.tar.zst'; prep='pacman -Syu --noconfirm --needed systemd curl iproute2' add='pacman -U --noconfirm' del='pacman -R --noconfirm nimbus' ;;
  *) echo "unknown image $image" >&2; exit 2 ;;
esac
log=$(mktemp); exec > >(tee "$log") 2>&1
trap 'c=$?; [ $c = 0 ] || { sleep 1; echo "::error title=$image failed::$(tail -n 25 "$log" | cut -c1-300 | sed "s/%/%25/g" | awk "{printf \"%s%%0A\", \$0}")"; }; docker rm -f "$name" "$name-prep" >/dev/null 2>&1 || true' EXIT
step() { printf '\n== %s\n' "$*"; }
run() { docker exec "$name" bash -c "set -eo pipefail; $1"; }
fail() { echo "FAIL: $*"; echo "::error title=$image::$*"; run 'journalctl -u nimbus --no-pager -n 60; systemctl status --no-pager nimbus' || true; exit 1; }
up() { run 'for i in $(seq 60); do curl -fsS -o /dev/null http://127.0.0.1:8787/ && exit 0; sleep 1; done; exit 1' || fail "$1"; echo "ok: $1"; }
check() { if run "$2"; then echo "ok: $1"; else fail "$1"; fi; }

step "Prepare $image with systemd"
docker run --name "$name-prep" "$image" bash -c "$prep" >/dev/null
docker commit "$name-prep" "$name" >/dev/null
docker run -d --name "$name" --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp -v "$old:/old:ro" -v "$new:/new:ro" \
  "$name" /usr/lib/systemd/systemd >/dev/null
for _ in $(seq 60); do s=$(docker exec "$name" systemctl is-system-running 2>/dev/null || true); case "$s" in running|degraded) break ;; esac; sleep 1; done
echo "systemd: $s"

step "Install"
run "$add /old/$glob"
check "service waits for setup" '! systemctl is-active -q nimbus'
run 'nimbus setup --yes --server --email test@example.com'
up "answers after setup"
check "HTTPS answers" 'curl -fsSk -o /dev/null https://127.0.0.1:8443/'
check "runs as nimbus-server" '[ "$(stat -c %U "/proc/$(systemctl show -p MainPID --value nimbus)")" = nimbus-server ]'
check "settings are private" '[ "$(stat -c "%a %U" /etc/nimbus/nimbus.env)" = "600 root" ]'
check "data is private" '[ "$(stat -c %a /var/lib/nimbus)" = 700 ]'
check "Claude Code runs" 'cd /var/lib/nimbus && runuser -u nimbus-server -- env HOME=/var/lib/nimbus PATH=/var/lib/nimbus/.local/bin:/usr/lib/nimbus/node/bin:/usr/bin:/bin claude --version'
check "offers phones the signed Android app" 'curl -fsS -H "x-nimbus-admin: $(cat $(find /var/lib/nimbus -maxdepth 2 -name admin.token))" -o /root/app.apk http://127.0.0.1:8787/nimbus.apk && grep -q "$(sha256sum /root/app.apk | cut -c1-64)" /usr/lib/nimbus/public/nimbus-apk.json'
check "knows its version and how to update" "nimbus api GET /api/update > /root/update; cat /root/update; grep -Eq '\"version\": *\"0\.0\.1\"' /root/update && grep -Eq '\"kind\": *\"$kind\"' /root/update"
check "local API works" 'nimbus api POST /api/bots "{\"name\":\"Upgrade test\"}" && nimbus api GET /api/state | grep -q "Upgrade test"'
run 'systemctl show -p MainPID --value nimbus > /root/pid; nimbus api POST /api/admin/restart'
check "restarts from the app" 'for i in $(seq 30); do p=$(systemctl show -p MainPID --value nimbus); [ "$p" != 0 ] && [ "$p" != "$(cat /root/pid)" ] && exit 0; sleep 1; done; exit 1'
up "answers after the restart"

step "Reboot"
docker restart "$name" >/dev/null; sleep 3
up "starts at boot"

step "Upgrade"
run 'systemctl show -p MainPID --value nimbus > /root/pid'
run "$add /new/$glob"
up "answers after the upgrade"
check "the new version is running" '[ "$(systemctl show -p MainPID --value nimbus)" != "$(cat /root/pid)" ]'
check "reports the new version" "nimbus api GET /api/update > /root/update; grep -Eq '\"version\": *\"[0-9]' /root/update && ! grep -Eq '\"version\": *\"0\.0\.1\"' /root/update"
check "chats and settings kept" 'nimbus api GET /api/state | grep -q "Upgrade test" && grep -q test@example.com /etc/nimbus/nimbus.env'
run 'nimbus setup --yes --solo --local-models'
up "Solo answers"
check "Solo listens on this computer only" '! ss -Hltn | grep -E ":(8787|8443) " | grep -v "127.0.0.1:"'

check "local models only is on, without a Claude sign-in" 'nimbus api GET /api/local-models | tr -d " \n" | grep -q "\"only\":{\"on\":true"'
run 'nimbus setup --yes --solo'
check "a later setup keeps local models only" 'grep -qx NIMBUS_LOCAL_ONLY=1 /etc/nimbus/nimbus.env'

step "Remove"
run "$del"
check "service and program gone" '! systemctl is-active -q nimbus && [ ! -e /usr/bin/nimbus ] && [ ! -e /usr/lib/nimbus/server.js ]'
check "data kept" '[ -s /var/lib/nimbus/data/nimbus.db ]'
echo; echo "PASS $image"
