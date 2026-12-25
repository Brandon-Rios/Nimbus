#!/bin/sh
[ -d /run/systemd/system ] && systemctl daemon-reload || true
# apt purge removes the settings. Chats and bot files are never deleted by the package.
if [ "${1:-}" = purge ]; then rm -rf /etc/nimbus; fi
if [ "${1:-}" != upgrade ] && [ "${1:-}" != 1 ] && [ -d /var/lib/nimbus ]; then
  echo "Your Nimbus data is still in /var/lib/nimbus. Delete that folder yourself if you no longer need it."
fi
exit 0
