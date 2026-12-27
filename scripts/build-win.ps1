$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repo

if (-not $env:TAURI_SIGNING_PRIVATE_KEY) {
    $keyFile = Join-Path $HOME ".dongchen-release-keys\dongchen_updater.key"
    if (Test-Path $keyFile) {
        $env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content -Raw $keyFile).Trim()
    }
}
$signingKeyPresent = -not [string]::IsNullOrWhiteSpace($env:TAURI_SIGNING_PRIVATE_KEY)

foreach ($tool in @("node", "npm", "cargo", "rustc")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Missing required tool: $tool"
    }
}

$pyinstaller = Join-Path $repo ".venv\Scripts\pyinstaller.exe"
if (-not (Test-Path $pyinstaller)) {
    $command = Get-Command "pyinstaller" -ErrorAction SilentlyContinue
    if (-not $command) {
        throw "Missing .venv\Scripts\pyinstaller.exe or pyinstaller in PATH"
    }
    $pyinstaller = $command.Source
}

$rustInfo = (& rustc -vV | Out-String)
if ($LASTEXITCODE -ne 0) {
    throw "rustc -vV failed"
}
$hostLine = [regex]::Match($rustInfo, "(?m)^host:\s*(\S+)\s*$")
if (-not $hostLine.Success) {
    throw "Could not detect the Rust host triple"
}
$target = $hostLine.Groups[1].Value
if ($target -notin @("x86_64-pc-windows-msvc", "aarch64-pc-windows-msvc")) {
    throw "Unsupported Windows Rust host: $target"
}
$arch = if ($target.StartsWith("aarch64-")) { "aarch64" } else { "x86_64" }
$sidecarName = "dongchen-backend-$target.exe"
$bundle = Join-Path $repo "desktop\src-tauri\target\release\bundle"
$oldManifest = Join-Path $bundle "latest-windows.json"
if (Test-Path $oldManifest) {
    Remove-Item -Force $oldManifest
}

$app = Join-Path $repo "app"
if (-not (Test-Path (Join-Path $app "node_modules\.bin\vite.cmd"))) {
    Push-Location $app
    try {
        & npm install
        if ($LASTEXITCODE -ne 0) { throw "Frontend npm dependency installation failed" }
    }
    finally {
        Pop-Location
    }
}
Push-Location (Join-Path $repo "app")
try {
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
}
finally {
    Pop-Location
}

& $pyinstaller --clean --noconfirm (Join-Path $repo "scripts\dongchen_backend.spec")
if ($LASTEXITCODE -ne 0) { throw "PyInstaller sidecar build failed" }
$sidecar = Join-Path $repo "dist\$sidecarName"
if (-not (Test-Path $sidecar)) {
    throw "Missing expected PyInstaller sidecar: $sidecar"
}

$binaries = Join-Path $repo "desktop\src-tauri\binaries"
New-Item -ItemType Directory -Force -Path $binaries | Out-Null
Copy-Item -Force $sidecar (Join-Path $binaries $sidecarName)

$desktop = Join-Path $repo "desktop"
if (-not (Test-Path (Join-Path $desktop "node_modules\@tauri-apps\cli"))) {
    Push-Location $desktop
    try {
        & npm ci
        if ($LASTEXITCODE -ne 0) { throw "Desktop npm dependency installation failed" }
    }
    finally {
        Pop-Location
    }
}

Push-Location $desktop
try {
    & npm run build:win
    if ($LASTEXITCODE -ne 0) { throw "Tauri Windows bundle build failed" }
}
finally {
    Pop-Location
}

if (-not (Test-Path $bundle)) {
    throw "Missing Tauri bundle directory: $bundle"
}
$nsisInstaller = Get-ChildItem $bundle -File -Recurse |
    Where-Object { $_.Name -like "*-setup.exe" } |
    Select-Object -First 1
$msiInstaller = Get-ChildItem $bundle -File -Recurse |
    Where-Object { $_.Extension -eq ".msi" } |
    Select-Object -First 1
if (-not $nsisInstaller) { throw "No NSIS *-setup.exe installer was generated" }
if (-not $msiInstaller) { throw "No MSI installer was generated" }

$updaterArtifact = Get-ChildItem $bundle -File -Recurse |
    Where-Object { $_.Name.EndsWith(".nsis.zip") } |
    Select-Object -First 1
if (-not $updaterArtifact) {
    $updaterArtifact = $nsisInstaller
}
$signatureFile = Get-Item ($updaterArtifact.FullName + ".sig") -ErrorAction SilentlyContinue
if (-not $signatureFile) {
    $signatureFile = Get-ChildItem $bundle -File -Recurse |
        Where-Object {
            $_.Name -eq ($updaterArtifact.Name + ".sig") -or
            $_.Name -eq ($updaterArtifact.BaseName + ".sig")
        } |
        Select-Object -First 1
}

if ($signingKeyPresent) {
    if (-not $signatureFile) {
        throw "Signing key was supplied, but no signature was generated for $($updaterArtifact.Name)"
    }
    $config = Get-Content (Join-Path $repo "desktop\src-tauri\tauri.conf.json") -Raw |
        ConvertFrom-Json
    $signature = (Get-Content -Raw $signatureFile.FullName).Trim()
    if ([string]::IsNullOrWhiteSpace($signature)) {
        throw "Updater signature is empty: $($signatureFile.FullName)"
    }
    $releaseNotes = if ($env:RELEASE_NOTES) { $env:RELEASE_NOTES } else { "" }
    $manifest = [ordered]@{
        version = $config.version
        notes = $releaseNotes
        pub_date = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
        platforms = @{
            "windows-$arch" = @{
                signature = $signature
                url = $updaterArtifact.Name
            }
        }
    }
    $manifestPath = Join-Path $bundle "latest-windows.json"
    $json = $manifest | ConvertTo-Json -Depth 8
    [System.IO.File]::WriteAllText(
        $manifestPath,
        $json + [Environment]::NewLine,
        [System.Text.UTF8Encoding]::new($false)
    )
    Write-Host "Generated signed updater manifest: $manifestPath"
}
else {
    Write-Host "Updater manifest skipped because TAURI_SIGNING_PRIVATE_KEY is not configured."
}

Write-Host "Windows NSIS installer: $($nsisInstaller.FullName)"
Write-Host "Windows MSI installer: $($msiInstaller.FullName)"
if ($signatureFile) {
    Write-Host "Windows updater signature: $($signatureFile.FullName)"
}
