# A bot's computer: an Ubuntu desktop you can watch in the browser (port 3000),
# with Claude Code, Node and Chromium installed. Build from the repo root:
#   docker build -f deploy/computer/Dockerfile -t nimbus-computer .
# This exact version, not the newest: later ones (December 2026) lock the screen with a key and drop the tools that Nimbus
# uses for the bot's browser and the pictures of its screen. Try a newer one with both before changing this line.
FROM lscr.io/linuxserver/webtop:ubuntu-xfce-6a490bde-ls8@sha256:432475b977d9ff06f8f8adfb9608541bbde51a566ac0cbe62af44f33265e1a37

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates git \
 && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*

# The look of the desktop: wallpaper, windows and the dock. Nimbus's own page has the buttons, so the viewer's stay hidden.
COPY deploy/computer/desktop.sh /tmp/desktop.sh
RUN bash /tmp/desktop.sh && rm /tmp/desktop.sh
ENV SELKIES_UI_SHOW_SIDEBAR=false

# Changes on every 'Update computers', so Claude Code and Chromium are always fetched fresh.
ARG CACHEBUST=0
RUN echo "build $CACHEBUST" && npm install -g @anthropic-ai/claude-code@latest

# Chromium for the Browser plugin. It opens on the bot's desktop, so you can watch it.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright
RUN npx -y playwright@latest install --with-deps chromium && chmod -R a+rX /opt/ms-playwright

COPY hooks/approval-hook.js /opt/nimbus/approval-hook.js
