#!/bin/sh
# Runs after install and after upgrade, on every distribution.
set -e
home=/var/lib/nimbus
shell=$(command -v nologin || echo /bin/false)
getent group nimbus-server >/dev/null || groupadd --system nimbus-server
getent passwd nimbus-server >/dev/null ||
  useradd --system --gid nimbus-server --home-dir "$home" --no-create-home --shell "$shell" --comment "Nimbus server" nimbus-server
[ -d "$home" ] || install -d -o nimbus-server -g nimbus-server -m 0700 "$home"
if [ -d /run/systemd/system ]; then
  systemctl daemon-reload || true
  # An older unit in /etc belongs to install.sh or the owner: leave that one running.
  [ -e /etc/systemd/system/nimbus.service ] || systemctl try-restart nimbus.service || true
fi
[ -e /etc/nimbus/nimbus.env ] || echo "Nimbus is installed. Finish with: sudo nimbus setup"
exit 0
