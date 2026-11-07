#!/bin/bash
# Doraemon Monopoly (English remake) — double-click to play on macOS.
# Starts a tiny web server in this folder (the game loads its data with fetch, so file:// will not work) and opens the browser.
cd "$(dirname "$0")"
PORT=8765
if ! lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  (python3 -m http.server $PORT >/dev/null 2>&1 &)
  sleep 1
fi
open "http://localhost:$PORT/"
echo "Doraemon Monopoly is running at http://localhost:$PORT/ — close this window to keep playing; the server stops when you log out."
