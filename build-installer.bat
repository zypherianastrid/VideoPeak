@echo off
setlocal
cd /d "%~dp0"

echo ==========================================
echo   MediaPeak - Build Windows Installer
echo ==========================================
echo.

if not exist "node_modules" (
    echo [1/2] Installing npm dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] npm install failed with exit code %errorlevel%.
        goto :fail
    )
) else (
    echo [1/2] node_modules found, skipping npm install.
)

echo.
echo [2/2] Running Tauri build (NSIS ^& MSI)...
call npm run tauri build
if %errorlevel% neq 0 (
    echo [ERROR] Tauri build failed with exit code %errorlevel%.
    goto :fail
)

echo.
echo ==========================================
echo   Build completed successfully!
echo ==========================================
echo Outputs:
echo   - src-tauri\target\release\bundle\nsis\MediaPeak_0.2.2_x64-setup.exe
echo   - src-tauri\target\release\bundle\msi\MediaPeak_0.2.2_x64_en-US.msi
echo.
if /i not "%~1"=="--no-pause" pause
exit /b 0

:fail
echo.
if /i not "%~1"=="--no-pause" pause
exit /b 1
