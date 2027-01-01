# Smart Prepress Desktop App Build Script (Windows)
# Produces:
#   1) desktop\dist\SmartPrepress-Portable-Windows.zip
#   2) desktop\dist\SmartPrepress-Setup.exe (GUI Setup Wizard + Desktop shortcut icon)

param(
    [string]$AppVersion = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$DesktopDir = Join-Path $RepoRoot "desktop"
$AssetsDir = Join-Path $DesktopDir "assets"
$BuildDir = Join-Path $DesktopDir "build"
$DistDir = Join-Path $DesktopDir "dist"
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"
$PyInstallerExe = Join-Path $BackendDir ".venv\Scripts\pyinstaller.exe"

if (-not (Test-Path $PythonExe)) { throw "Python venv not found at $PythonExe" }
if (-not (Test-Path $PyInstallerExe)) {
    throw "PyInstaller not installed in backend\.venv. Run: pip install -r desktop\requirements-desktop.txt"
}

New-Item -ItemType Directory -Force -Path $BuildDir, $DistDir, $AssetsDir | Out-Null

if ($AppVersion -and $AppVersion.Trim().Length -gt 0) {
    Write-Host "[0/5] Syncing application version to $AppVersion..." -ForegroundColor Cyan
    & $PythonExe (Join-Path $DesktopDir "sync_version.py") --apply $AppVersion
    if ($LASTEXITCODE -ne 0) { throw "Version sync failed for $AppVersion" }
}

Write-Host "[1/5] Generating Smart Prepress Windows icon (.ico)..." -ForegroundColor Cyan
& $PythonExe (Join-Path $DesktopDir "generate_icon.py")
if ($LASTEXITCODE -ne 0) { throw "Icon generation failed" }
$IconPath = Join-Path $AssetsDir "smart-prepress.ico"

Write-Host "[2/5] Building static Frontend bundle (frontend/out)..." -ForegroundColor Cyan
$env:DESKTOP_STATIC_EXPORT = "1"
$env:NEXT_PUBLIC_API_URL = "same-origin"
try {
    & pnpm --dir $FrontendDir run build
    if ($LASTEXITCODE -ne 0) { throw "Next.js static export build failed" }
} finally {
    Remove-Item Env:DESKTOP_STATIC_EXPORT -ErrorAction SilentlyContinue
    Remove-Item Env:NEXT_PUBLIC_API_URL -ErrorAction SilentlyContinue
}
$FrontendOut = Join-Path $FrontendDir "out"
if (-not (Test-Path (Join-Path $FrontendOut "index.html"))) {
    throw "frontend/out/index.html missing after static export!"
}

Write-Host "[3/5] Packaging SmartPrepress.exe with PyInstaller (--onedir)..." -ForegroundColor Cyan
$AppWorkDir = Join-Path $BuildDir "work-app"
$AppOutDir = Join-Path $BuildDir "pyinstaller"
$AppBundleDir = Join-Path $AppOutDir "SmartPrepress"
if (Test-Path $AppBundleDir) { Remove-Item -Recurse -Force $AppBundleDir }

& $PyInstallerExe `
    --noconfirm `
    --clean `
    --onedir `
    --noconsole `
    --name SmartPrepress `
    --icon $IconPath `
    --paths $BackendDir `
    --workpath $AppWorkDir `
    --distpath $AppOutDir `
    --specpath $BuildDir `
    --add-data "$FrontendOut;frontend_dist" `
    --add-data "$IconPath;assets" `
    --collect-submodules uvicorn `
    --collect-submodules fastapi `
    --collect-submodules starlette `
    --collect-submodules webview `
    --collect-submodules rembg `
    --collect-submodules pymatting `
    --collect-data rembg `
    --collect-data pymatting `
    --collect-data onnxruntime `
    --collect-data webview `
    --hidden-import clr `
    --hidden-import pythonnet `
    --hidden-import vtracer `
    --hidden-import pyclipper `
    --hidden-import shapely `
    --hidden-import cv2 `
    --hidden-import pymupdf `
    --hidden-import app.main `
    (Join-Path $DesktopDir "launcher.py")
if ($LASTEXITCODE -ne 0) { throw "PyInstaller app build failed" }

Write-Host "[4/5] Compressing portable app archive..." -ForegroundColor Cyan
$ZipPath = Join-Path $DistDir "SmartPrepress-Portable-Windows.zip"
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
if (Get-Command 7z -ErrorAction SilentlyContinue) {
    Push-Location $AppOutDir
    try {
        & 7z a -tzip -mx=5 $ZipPath "SmartPrepress" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "7z compression failed" }
    } finally {
        Pop-Location
    }
} else {
    Compress-Archive -Path $AppBundleDir -DestinationPath $ZipPath -CompressionLevel Optimal
}

Write-Host "[5/5] Packaging SmartPrepress-Setup.exe (Single-file GUI Setup Wizard)..." -ForegroundColor Cyan
$SetupWorkDir = Join-Path $BuildDir "work-setup"
& $PyInstallerExe `
    --noconfirm `
    --clean `
    --onefile `
    --noconsole `
    --name SmartPrepress-Setup `
    --icon $IconPath `
    --workpath $SetupWorkDir `
    --distpath $DistDir `
    --specpath $BuildDir `
    --add-data "$ZipPath;." `
    --add-data "$IconPath;." `
    (Join-Path $DesktopDir "installer_gui.py")
if ($LASTEXITCODE -ne 0) { throw "PyInstaller setup build failed" }

Write-Host ""
Write-Host "BUILD COMPLETE!" -ForegroundColor Green
Get-ChildItem $DistDir | Select-Object Name, @{Name="SizeMB";Expression={[math]::Round($_.Length/1MB,2)}}
