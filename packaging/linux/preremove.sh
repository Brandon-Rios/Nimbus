#!/bin/sh
# deb passes "upgrade", rpm passes 1 when a newer version replaces this one: keep running then.
case "${1:-}" in upgrade|failed-upgrade|1) exit 0 ;; esac
if [ -d /run/systemd/system ] && [ ! -e /etc/systemd/system/nimbus.service ]; then
  systemctl disable --now nimbus.service >/dev/null 2>&1 || true
fi
exit 0
