@echo off
rem Doraemon Monopoly (English remake) — double-click to play on Windows (needs Python 3).
cd /d "%~dp0"
start "" http://localhost:8765/
python -m http.server 8765
