@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Method Options -Uri 'http://127.0.0.1:18762/sync' -Headers @{Origin='http://127.0.0.1:5173'} -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
  echo Sync service is already running.
  exit /b 0
)
echo Starting Formation Studio Sync on 127.0.0.1:18762
pipeline\.venv\Scripts\python.exe pipeline\sync_server.py
if errorlevel 1 pause
