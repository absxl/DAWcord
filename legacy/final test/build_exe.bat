@echo off
setlocal

cd /d "%~dp0"

echo Installing build dependencies...
python -m pip install --upgrade pyinstaller pypresence pystray Pillow pywin32 keyboard psutil
if errorlevel 1 (
    echo.
    echo Failed to install build dependencies.
    pause
    exit /b 1
)

echo Building FLDiscordRPC.exe...
set "ASSET_ARGS="
if exist "fl_logo.png" set "ASSET_ARGS=--add-data fl_logo.png;."
set "BUILD_NAME=FLDiscordRPC_build"
if exist "dist\%BUILD_NAME%.exe" del /f /q "dist\%BUILD_NAME%.exe" >nul 2>&1
if exist "icon.ico" (
    python -m PyInstaller --noconfirm --clean --onefile --noconsole --name %BUILD_NAME% --icon=icon.ico %ASSET_ARGS% fl_discord_rpc.py
) else (
    python -m PyInstaller --noconfirm --clean --onefile --noconsole --name %BUILD_NAME% %ASSET_ARGS% fl_discord_rpc.py
)
if errorlevel 1 (
    echo.
    echo Build failed.
    pause
    exit /b 1
)

if exist "dist\FLDiscordRPC.exe" del /f /q "dist\FLDiscordRPC.exe" >nul 2>&1
if exist "dist\FLDiscordRPC.exe" (
    ren "dist\%BUILD_NAME%.exe" "FLDiscordRPC-1.3.24c.exe"
    set "OUTPUT_NAME=FLDiscordRPC-1.3.24c.exe"
    echo Existing FLDiscordRPC.exe is locked. New build saved as %OUTPUT_NAME%.
) else (
    ren "dist\%BUILD_NAME%.exe" "FLDiscordRPC.exe"
    set "OUTPUT_NAME=FLDiscordRPC.exe"
)

echo.
echo Build complete: %CD%\dist\%OUTPUT_NAME%
pause