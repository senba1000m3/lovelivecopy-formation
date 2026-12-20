@echo off
setlocal
cd /d "%~dp0"

if exist "web\startLocal.mjs" goto have_repo

set "APP_DIR=%LOCALAPPDATA%\LoveLiveFormation"
if exist "%APP_DIR%\web\startLocal.mjs" (
  cd /d "%APP_DIR%"
  goto have_repo
)

echo Downloading LoveLive! Formation Studio...
if not exist "%APP_DIR%" mkdir "%APP_DIR%"
set "ZIP_FILE=%TEMP%\lovelivecopy-formation.zip"
set "STAGE_DIR=%TEMP%\lovelivecopy-formation-extract"
if exist "%ZIP_FILE%" del /f /q "%ZIP_FILE%"
if exist "%STAGE_DIR%" rmdir /s /q "%STAGE_DIR%"
curl.exe -fsSL "https://github.com/senba1000m3/lovelivecopy-formation/archive/refs/heads/main.zip" -o "%ZIP_FILE%"
if errorlevel 1 (
  echo Failed to download repository archive. Please check your internet connection.
  pause
  exit /b 1
)
powershell.exe -NoProfile -Command "Expand-Archive -LiteralPath '%ZIP_FILE%' -DestinationPath '%STAGE_DIR%' -Force"
if errorlevel 1 (
  echo Failed to extract archive.
  pause
  exit /b 1
)
robocopy "%STAGE_DIR%\lovelivecopy-formation-main" "%APP_DIR%" /E /NFL /NDL /NJH /NJS /NC /NS >nul
del /f /q "%ZIP_FILE%" >nul 2>&1
rmdir /s /q "%STAGE_DIR%" >nul 2>&1
cd /d "%APP_DIR%"

:have_repo
set "PATH=%ProgramFiles%\nodejs;%LOCALAPPDATA%\Programs\nodejs;%USERPROFILE%\.local\bin;%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"

where node.exe >nul 2>&1
if not errorlevel 1 goto check_uv

where fnm.exe >nul 2>&1
if not errorlevel 1 (
  set "USE_FNM=1"
  goto check_uv
)

echo Node.js not found. Installing Node.js LTS via winget...
where winget.exe >nul 2>&1
if errorlevel 1 (
  echo winget is not available. Please install Node.js LTS manually: https://nodejs.org/
  pause
  exit /b 1
)
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
if errorlevel 1 (
  echo Failed to install Node.js LTS. Please install it manually: https://nodejs.org/
  pause
  exit /b 1
)
set "PATH=%ProgramFiles%\nodejs;%LOCALAPPDATA%\Programs\nodejs;%PATH%"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js was installed. Please close this window and run StartFormation.cmd again.
  pause
  exit /b 0
)

:check_uv
if exist "pipeline\.venv\Scripts\python.exe" goto run_app
if exist "pipeline\.venv-sync\Scripts\python.exe" goto run_app
where uv.exe >nul 2>&1
if not errorlevel 1 goto run_app

echo uv not found. Installing uv via winget...
where winget.exe >nul 2>&1
if errorlevel 1 (
  echo winget is not available. Please install uv manually: https://docs.astral.sh/uv/
  pause
  exit /b 1
)
winget install -e --id astral-sh.uv --accept-package-agreements --accept-source-agreements
if errorlevel 1 (
  echo Failed to install uv. Please install it manually: https://docs.astral.sh/uv/
  pause
  exit /b 1
)
set "PATH=%USERPROFILE%\.local\bin;%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"

:run_app
if defined USE_FNM (
  fnm exec --using=default node web/startLocal.mjs %*
) else (
  node web/startLocal.mjs %*
)
if errorlevel 1 (
  echo Startup failed. See the error above.
  pause
  exit /b 1
)
