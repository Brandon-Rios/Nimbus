#!/usr/bin/env bash
# Sets up the asset folder on a Linux server. Nimbus shows the exact command in Settings → Asset storage.
#   share-assets.sh <folder> --owner <user>                               create the folder and let Nimbus use it
#   share-assets.sh <folder> --owner <user> --share [--read-only-user]    also share it as "Assets" (Windows file sharing)
#   share-assets.sh <folder> --unshare                                    stop sharing; the files stay
# Only the asset folder is shared, only with a password, and only to home-network and VPN addresses.
set -euo pipefail
say() { printf '%s\n' "$*"; }
stop() { printf 'Stopped: %s\n' "$*" >&2; exit 1; }
FOLDER="" OWNER="" SHARE=0 VIEWER=0 UNSHARE=0
while [ $# -gt 0 ]; do case "$1" in
  --owner) OWNER="${2:-}"; shift 2 ;; --share) SHARE=1; shift ;; --read-only-user) VIEWER=1; shift ;; --unshare) UNSHARE=1; shift ;;
  -*) stop "unknown option $1" ;; *) [ -z "$FOLDER" ] || stop "give one folder"; FOLDER="$1"; shift ;; esac; done
[ "$(id -u)" = 0 ] || stop "run this as root, or with sudo in front"
SMB=/etc/samba/smb.conf CONF=/etc/samba/nimbus-assets.conf LINE="include = /etc/samba/nimbus-assets.conf" USER_RW=nimbus-files USER_RO=nimbus-view
service_do() { command -v systemctl >/dev/null || return 0; for s in smbd smb; do if systemctl cat "$s.service" >/dev/null 2>&1; then systemctl "$@" "$s"; return; fi; done; }

if [ "$UNSHARE" = 1 ]; then
  if [ -f "$SMB" ]; then grep -vxF "$LINE" "$SMB" > "$SMB.nimbus-new" || true; cat "$SMB.nimbus-new" > "$SMB"; rm -f "$SMB.nimbus-new"; fi
  rm -f "$CONF"; for u in "$USER_RW" "$USER_RO"; do command -v smbpasswd >/dev/null && smbpasswd -x "$u" >/dev/null 2>&1 || true; done
  service_do restart || true; say "The asset folder isn't shared any more. Its files are still there."; exit 0
fi

case "$FOLDER" in /*) ;; *) stop "give the full path of the folder, such as /mnt/assets" ;; esac
case "$FOLDER" in *[$'\n\r"%']*) stop "that folder name has characters file sharing can't use" ;; esac
[ -n "$OWNER" ] && id "$OWNER" >/dev/null 2>&1 || stop "there is no user called '$OWNER' on this server"
FOLDER="$(realpath -m -- "$FOLDER")"
case "$FOLDER/" in //|/bin/*|/boot/*|/dev/*|/etc/*|/lib*/*|/proc/*|/root/*|/run/*|/sbin/*|/sys/*|/usr/*|/var/lib/*|/home/|/mnt/|/media/|/srv/|/opt/|/var/|/tmp/) stop "$FOLDER is a system folder. Choose a folder of its own." ;; esac
[ "$FOLDER" != "$(getent passwd "$OWNER" | cut -d: -f6)" ] || stop "that is the home folder of $OWNER. Choose a folder of its own."
mkdir -p -- "$FOLDER"
if ! su -s /bin/sh "$OWNER" -c 'p="$1/.nimbus-test-$$"; : > "$p" && rm -f "$p"' sh "$FOLDER" 2>/dev/null; then
  # Only an empty folder is handed over: one with files in it may belong to something else.
  if [ -z "$(find "$FOLDER" -mindepth 1 -maxdepth 1 ! -name lost+found -print -quit)" ]; then chown "$OWNER:" -- "$FOLDER"
  else stop "$OWNER can't save in $FOLDER, and it already has files in it. Give $OWNER access to it, or choose an empty folder."; fi
  su -s /bin/sh "$OWNER" -c 'p="$1/.nimbus-test-$$"; : > "$p" && rm -f "$p"' sh "$FOLDER" 2>/dev/null || stop "$OWNER still can't save in $FOLDER. If it is on a NAS or a Proxmox bind mount, allow it there."
fi
say "Nimbus can use $FOLDER."
[ "$SHARE" = 1 ] || { say "Go back to Nimbus and press “Use this folder”."; exit 0; }

if ! command -v smbd >/dev/null || ! command -v smbpasswd >/dev/null; then
  say "Installing Samba (Windows file sharing)…"
  if command -v apt-get >/dev/null; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq samba samba-vfs-modules >/dev/null
  elif command -v dnf >/dev/null; then dnf install -y -q samba
  elif command -v zypper >/dev/null; then zypper -n -q install samba
  elif command -v pacman >/dev/null; then pacman -S --noconfirm --needed samba
  else stop "install Samba with your system's package manager, then run this again"; fi
fi
[ -f "$SMB" ] || { mkdir -p /etc/samba; printf '[global]\n   server role = standalone server\n   map to guest = never\n' > "$SMB"; }
GROUP="$(id -gn "$OWNER")"
user() { id "$1" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell "$(command -v nologin || echo /usr/sbin/nologin)" "$1"; }
password() { # asks on the terminal; kept by Samba only, as a hash
  local a b; if pdbedit -L 2>/dev/null | grep -q "^$1:"; then read -r -p "$1 already has a password. Choose a new one? [y/N] " a </dev/tty; case "$a" in y|Y) ;; *) return ;; esac; fi
  while :; do read -r -s -p "Choose a password for $1 (10 characters or more): " a </dev/tty; echo; [ "${#a}" -ge 10 ] || { say "That's too short."; continue; }; read -r -s -p "Type it again: " b </dev/tty; echo; [ "$a" = "$b" ] && break; say "They don't match."; done
  printf '%s\n%s\n' "$a" "$a" | smbpasswd -s -a "$1" >/dev/null; smbpasswd -e "$1" >/dev/null
}
user "$USER_RW"; password "$USER_RW"; READERS=""
if [ "$VIEWER" = 1 ]; then user "$USER_RO"; password "$USER_RO"; fi
if pdbedit -L 2>/dev/null | grep -q "^$USER_RO:"; then READERS="$USER_RO"; fi
if grep -qiE '^[[:space:]]*\[assets\]' "$SMB"; then stop "this server already shares something called Assets. Rename that share in $SMB first."; fi
OLD="$(mktemp)"; cp "$SMB" "$OLD"
cat > "$CONF" <<CONF_END
# Written by Nimbus (bin/share-assets.sh). Run that again to change it.
[Assets]
   comment = Nimbus asset library
   path = $FOLDER
   browseable = yes
   guest ok = no
   valid users = $USER_RW $READERS
   read only = yes
   write list = $USER_RW
   force user = $OWNER
   force group = $GROUP
   create mask = 0664
   directory mask = 0775
   follow symlinks = no
   wide links = no
   hosts allow = 127. 10. 172.16.0.0/255.240.0.0 192.168. 169.254. 100.64.0.0/255.192.0.0 ::1 fe80::/10 fc00::/7
   hosts deny = ALL
   smb encrypt = desired
   veto files = /.nimbus/
   vfs objects = recycle
   recycle:repository = .nimbus/recycle/shared
   recycle:keeptree = yes
   recycle:versions = yes
   recycle:touch = yes
   recycle:directory_mode = 0775
   recycle:exclude = *.tmp ~\$* *.nimbus-part *.blend@
CONF_END
grep -qxF "$LINE" "$SMB" || printf '\n%s\n' "$LINE" >> "$SMB"
if ! testparm -s "$SMB" >/dev/null 2>&1 || ! testparm -s "$SMB" 2>/dev/null | grep -qx '\[Assets\]'; then cat "$OLD" > "$SMB"; rm -f "$CONF" "$OLD"; stop "Samba didn't accept the settings, so they were put back"; fi
rm -f "$OLD"; service_do enable --now || true; service_do restart || true
command -v setsebool >/dev/null && getenforce 2>/dev/null | grep -q Enforcing && say "SELinux is on. If the drive is empty, run: semanage fcontext -a -t samba_share_t '$FOLDER(/.*)?' && restorecon -R '$FOLDER'"
command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active' && say "Your firewall is on. To allow your home network, run something like: ufw allow from 192.168.0.0/16 to any port 445 proto tcp"
command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1 && say "Your firewall is on. To allow it, run: firewall-cmd --permanent --add-service=samba && firewall-cmd --reload"
say ""; say "Done. The folder is shared as “Assets”. Sign in as $USER_RW with the password you chose."; say "Don't open port 445 to the internet. Away from home, use a VPN."
