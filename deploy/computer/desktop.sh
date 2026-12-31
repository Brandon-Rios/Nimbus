#!/bin/bash
# The look of a bot's computer: a quiet wallpaper, clean windows, and a dock with the browser, files and terminal.
# Runs once, while the image is built (see Dockerfile). Everything is in this one file on purpose: Nimbus sends it to
# computer machines inside the Dockerfile, and helpers that were installed earlier pass on nothing else.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends xfce4-docklike-plugin arc-theme papirus-icon-theme fonts-inter fonts-jetbrains-mono wmctrl >/dev/null
rm -rf /var/lib/apt/lists/*
D=/opt/nimbus/desktop; mkdir -p "$D/seed/xfce4/xfconf/xfce-perchannel-xml" "$D/seed/xfce4/panel" "$D/seed/gtk-3.0"
X=$D/seed/xfce4/xfconf/xfce-perchannel-xml

# ---------- wallpaper and icons ----------
cat > "$D/wallpaper.svg" <<'EOF'
<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1200" viewBox="0 0 1920 1200">
<defs><linearGradient id="s" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#1d2547"/><stop offset=".5" stop-color="#4b5796"/><stop offset="1" stop-color="#b9a7d6"/></linearGradient>
<radialGradient id="g" cx=".78" cy=".2" r=".6"><stop offset="0" stop-color="#8fb2ff" stop-opacity=".55"/><stop offset="1" stop-color="#8fb2ff" stop-opacity="0"/></radialGradient></defs>
<rect width="1920" height="1200" fill="url(#s)"/><rect width="1920" height="1200" fill="url(#g)"/>
<g fill="#fff"><g opacity=".07"><circle cx="260" cy="1010" r="330"/><circle cx="700" cy="1090" r="380"/><circle cx="1180" cy="1060" r="340"/><circle cx="1680" cy="1000" r="400"/></g>
<g opacity=".1"><circle cx="80" cy="1190" r="280"/><circle cx="480" cy="1230" r="300"/><circle cx="960" cy="1250" r="330"/><circle cx="1420" cy="1220" r="300"/><circle cx="1850" cy="1210" r="300"/></g></g></svg>
EOF
icon() { cat > "$D/$1.svg" <<EOF
<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect x="6" y="6" width="84" height="84" rx="21" fill="$2"/>$3</svg>
EOF
}
icon browser '#3b82f6' '<g fill="none" stroke="#fff" stroke-width="5"><circle cx="48" cy="48" r="24"/><ellipse cx="48" cy="48" rx="10" ry="24"/><path d="M24.500 48h47"/></g>'
icon files '#f2b33d' '<path d="M24 34a5 5 0 0 1 5-5h12l6 7h20a5 5 0 0 1 5 5v23a5 5 0 0 1-5 5H29a5 5 0 0 1-5-5z" fill="#fff"/>'
icon terminal '#23262f' '<path d="M31 35l13 13-13 13M50 62h17" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'
/usr/bin/python3 - "$D" <<'EOF'
import sys, gi
gi.require_version('GdkPixbuf', '2.0')
from gi.repository import GdkPixbuf
d = sys.argv[1]
GdkPixbuf.Pixbuf.new_from_file_at_size(d + '/wallpaper.svg', 1920, 1200).savev(d + '/wallpaper.png', 'png', [], [])
EOF

# ---------- the bot's own browser ----------
# The same one the bot works in, with the same sign-ins (src/runner.ts starts it through this script too).
cat > /usr/local/bin/nimbus-browser <<'EOF'
#!/bin/bash
export DISPLAY=${DISPLAY:-:1}
up() { curl -s -m 2 http://127.0.0.1:9222/json/version >/dev/null; }
if up; then
  if [ -n "${1:-}" ] || ! wmctrl -lx | grep -q nimbus-browser; then curl -s -m 5 -X PUT "http://127.0.0.1:9222/json/new?${1:-about:blank}" >/dev/null; fi
  exec wmctrl -xa nimbus-browser
fi
# Left by a browser that was cut off when the computer went to sleep; it would keep this one from starting.
pgrep -f user-data-dir=/config/browser-profile >/dev/null || rm -f /config/browser-profile/Singleton*
C=$(ls -d /opt/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | sort -V | tail -1)
exec setsid "$C" --no-sandbox --remote-debugging-port=9222 --user-data-dir=/config/browser-profile --no-first-run --no-default-browser-check --start-maximized --test-type --disable-infobars --hide-crash-restore-bubble --class=nimbus-browser "${1:-about:blank}" >/tmp/nimbus-chrome.log 2>&1 </dev/null
EOF
chmod 755 /usr/local/bin/nimbus-browser
# --test-type hides Chromium's warning bars. No browser account either: it would sync the bot's sign-ins elsewhere.
for d in chrome chrome_for_testing; do mkdir -p "/etc/opt/$d/policies/managed"; echo '{"BrowserSignin":0,"SyncDisabled":true,"DefaultBrowserSettingEnabled":false,"PromotionsEnabled":false,"MetricsReportingEnabled":false}' > "/etc/opt/$d/policies/managed/nimbus.json"; done
app() { printf '[Desktop Entry]\nType=Application\nName=%s\nExec=%s\nIcon=%s\nStartupWMClass=%s\nCategories=%s\nMimeType=%s\n' "$2" "$3" "$D/$4.svg" "$5" "$6" "${7:-}" > "/usr/share/applications/$1.desktop"; }
app nimbus-browser Browser 'nimbus-browser %u' browser nimbus-browser 'Network;WebBrowser;' 'text/html;x-scheme-handler/http;x-scheme-handler/https;'
app thunar Files 'thunar %U' files Thunar-real 'System;FileManager;' 'inode/directory;'
app xfce4-terminal Terminal xfce4-terminal terminal Xfce4-terminal 'System;TerminalEmulator;'
# The desktop's second browser would have sign-ins of its own, which the bot never sees.
[ -f /usr/share/applications/chromium.desktop ] && echo 'NoDisplay=true' >> /usr/share/applications/chromium.desktop
mkdir -p /etc/xdg; printf '[Default Applications]\ntext/html=nimbus-browser.desktop\nx-scheme-handler/http=nimbus-browser.desktop\nx-scheme-handler/https=nimbus-browser.desktop\ninode/directory=thunar.desktop\n' > /etc/xdg/mimeapps.list

# ---------- settings ----------
conf() { printf '<?xml version="1.0" encoding="UTF-8"?>\n<channel name="%s" version="1.0">\n%s\n</channel>\n' "$1" "$(cat)" > "$X/$1.xml"; }
conf xsettings <<'EOF'
<property name="Net" type="empty"><property name="ThemeName" type="string" value="Arc-Dark"/><property name="IconThemeName" type="string" value="Papirus-Dark"/><property name="EnableEventSounds" type="bool" value="false"/></property>
<property name="Gtk" type="empty"><property name="FontName" type="string" value="Inter 10"/><property name="MonospaceFontName" type="string" value="JetBrains Mono 10"/><property name="CursorThemeName" type="string" value="breeze_cursors"/><property name="DecorationLayout" type="string" value=":minimize,maximize,close"/></property>
<property name="Xft" type="empty"><property name="Antialias" type="int" value="1"/><property name="Hinting" type="int" value="1"/><property name="HintStyle" type="string" value="hintslight"/><property name="RGBA" type="string" value="none"/></property>
EOF
conf xfwm4 <<'EOF'
<property name="general" type="empty">
<property name="theme" type="string" value="Arc-Dark"/><property name="title_font" type="string" value="Inter Medium 10"/><property name="button_layout" type="string" value="|HMC"/><property name="title_alignment" type="string" value="center"/>
<property name="use_compositing" type="bool" value="true"/><property name="show_dock_shadow" type="bool" value="false"/><property name="vblank_mode" type="string" value="off"/><property name="sync_to_vblank" type="bool" value="false"/>
<property name="workspace_count" type="int" value="1"/><property name="placement_mode" type="string" value="center"/><property name="placement_ratio" type="int" value="100"/><property name="box_move" type="bool" value="false"/><property name="wrap_windows" type="bool" value="false"/><property name="zoom_desktop" type="bool" value="false"/>
</property>
EOF
conf xfce4-panel <<'EOF'
<property name="configver" type="int" value="2"/>
<property name="panels" type="array"><value type="int" value="1"/><property name="dark-mode" type="bool" value="true"/>
<property name="panel-1" type="empty"><property name="position" type="string" value="p=10;x=0;y=0"/><property name="position-locked" type="bool" value="true"/><property name="length" type="double" value="1"/><property name="length-adjust" type="bool" value="true"/><property name="size" type="uint" value="58"/><property name="icon-size" type="uint" value="44"/><property name="plugin-ids" type="array"><value type="int" value="1"/></property></property></property>
<property name="plugins" type="empty"><property name="plugin-1" type="string" value="docklike"/></property>
EOF
conf xfce4-desktop <<EOF
<property name="desktop-icons" type="empty"><property name="style" type="int" value="0"/></property>
<property name="desktop-menu" type="empty"><property name="show" type="bool" value="false"/></property><property name="windowlist-menu" type="empty"><property name="show" type="bool" value="false"/></property>
<property name="backdrop" type="empty"><property name="screen0" type="empty"><property name="monitorscreen" type="empty"><property name="workspace0" type="empty"><property name="color-style" type="int" value="0"/><property name="image-style" type="int" value="5"/><property name="last-image" type="string" value="$D/wallpaper.png"/></property></property></property></property>
EOF
conf xfce4-terminal <<'EOF'
<property name="font-name" type="string" value="JetBrains Mono 11"/><property name="color-background" type="string" value="#14161d"/><property name="color-foreground" type="string" value="#e6e8ef"/><property name="misc-menubar-default" type="bool" value="false"/><property name="scrolling-bar" type="string" value="TERMINAL_SCROLLBAR_NONE"/><property name="misc-default-geometry" type="string" value="96x26"/>
EOF
printf '[user]\npinned=/usr/share/applications/nimbus-browser.desktop;/usr/share/applications/thunar.desktop;/usr/share/applications/xfce4-terminal.desktop;\nshowPreviews=false\nnoWindowsListIfSingle=true\nindicatorStyle=2\nindicatorOrientation=0\nindicatorColorFromTheme=false\nindicatorColor=rgb(255,255,255)\ninactiveColor=rgb(170,178,205)\nforceIconSize=true\niconSize=44\n' > "$D/seed/xfce4/panel/docklike-1.rc"
cat > "$D/seed/gtk-3.0/gtk.css" <<'EOF'
.xfce4-panel.background { background-color: rgba(22, 25, 38, .82); border-radius: 18px 18px 0 0; border: 0; padding: 0 7px; }
.xfce4-panel button { background: transparent; border: 0; box-shadow: none; border-radius: 12px; padding: 0 4px; }
.xfce4-panel button:hover { background: rgba(255, 255, 255, .12); }
EOF

# ---------- starting it ----------
# Only the parts on show, instead of a whole desktop session: less memory, and up sooner. Each starts again if it stops.
cat > /defaults/startwm.sh <<'EOF'
#!/bin/bash
S=/opt/nimbus/desktop/seed C=$HOME/.config LOOK=1
# A home from before this look keeps its old settings beside it. Settings you change later stay.
if [ "$(cat "$C/xfce4/.nimbus-look" 2>/dev/null)" != "$LOOK" ]; then
  mkdir -p "$C/gtk-3.0"
  [ -d "$C/xfce4" ] && { rm -rf "$C/xfce4.old"; mv "$C/xfce4" "$C/xfce4.old"; }
  cp -r "$S/xfce4" "$C/xfce4"; [ -f "$C/gtk-3.0/gtk.css" ] || cp "$S/gtk-3.0/gtk.css" "$C/gtk-3.0/gtk.css"; echo "$LOOK" > "$C/xfce4/.nimbus-look"
fi
# The size Nimbus shows it at, so nothing moves when you look.
M=$(cvt 1280 800 | sed -n 's/^Modeline //p' | tr -d '"'); xrandr --newmode $M 2>/dev/null; xrandr --addmode screen "${M%% *}" 2>/dev/null; xrandr --output screen --mode "${M%% *}" 2>/dev/null
exec dbus-launch --exit-with-session /opt/nimbus/desktop/run > /dev/null 2>&1
EOF
cat > "$D/run" <<'EOF'
#!/bin/bash
export XDG_CURRENT_DESKTOP=XFCE GTK_CSD=0 NO_AT_BRIDGE=1
keep() { while :; do "$@"; sleep 1; done; }
keep xfsettingsd --no-daemon --replace &
keep xfdesktop &
keep xfce4-panel &
keep xfwm4 --replace
EOF
chmod 755 /defaults/startwm.sh "$D/run"
