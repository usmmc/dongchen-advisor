param(
    [string]$Url = $env:CLOUD_PUSH_URL,
    [string]$Token = $env:CLOUD_ADMIN_TOKEN,
    [string]$Notes = $env:RELEASE_NOTES,
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repo
if ([string]::IsNullOrWhiteSpace($Url)) { throw "Pass -Url or set CLOUD_PUSH_URL" }
if ([string]::IsNullOrWhiteSpace($Token)) { throw "Pass -Token or set CLOUD_ADMIN_TOKEN" }
if (-not (Get-Command "curl.exe" -ErrorAction SilentlyContinue)) {
    throw "curl.exe is required"
}

if (-not $SkipBuild) {
    $env:RELEASE_NOTES = $Notes
    & (Join-Path $PSScriptRoot "build-win.ps1")
    if ($LASTEXITCODE -ne 0) { throw "Windows build failed" }
}

$bundle = Join-Path $repo "desktop\src-tauri\target\release\bundle"
$config = Get-Content (Join-Path $repo "desktop\src-tauri\tauri.conf.json") -Raw |
    ConvertFrom-Json
$manifestPath = Join-Path $bundle "latest-windows.json"
$manifest = $null
if (Test-Path $manifestPath) {
    $manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
}

$updaterArtifact = $null
$signatureFile = $null
if ($manifest -and $manifest.platforms) {
    $platformEntry = $manifest.platforms.PSObject.Properties |
        Where-Object { $_.Name -like "windows-*" } |
        Select-Object -First 1
    if ($platformEntry) {
        $candidate = Get-ChildItem $bundle -File -Recurse |
            Where-Object { $_.Name -eq [IO.Path]::GetFileName($platformEntry.Value.url) } |
            Select-Object -First 1
        if ($candidate) {
            $candidateSignature = Get-Item ($candidate.FullName + ".sig") -ErrorAction SilentlyContinue
            if ($candidateSignature) {
                $updaterArtifact = $candidate
                $signatureFile = $candidateSignature
            }
        }
    }
}
if (-not $updaterArtifact) {
    $updaterArtifact = Get-ChildItem $bundle -File -Recurse |
        Where-Object { $_.Name.EndsWith(".nsis.zip") } |
        Select-Object -First 1
    if (-not $updaterArtifact) {
        $updaterArtifact = Get-ChildItem $bundle -File -Recurse |
            Where-Object { $_.Name -like "*-setup.exe" } |
            Select-Object -First 1
    }
    if ($updaterArtifact) {
        $signatureFile = Get-Item ($updaterArtifact.FullName + ".sig") -ErrorAction SilentlyContinue
    }
}
if (-not $updaterArtifact -or -not $signatureFile) {
    throw "A signed NSIS updater artifact (.nsis.zip or *-setup.exe with .sig) is required"
}

$platform = $null
if ($manifest -and $manifest.platforms) {
    $platformEntry = $manifest.platforms.PSObject.Properties |
        Where-Object { $_.Name -like "windows-*" } |
        Select-Object -First 1
    if ($platformEntry) { $platform = $platformEntry.Name }
}
if (-not $platform) {
    $rustInfo = (& rustc -vV | Out-String)
    if ($LASTEXITCODE -ne 0) { throw "rustc -vV failed while detecting Windows target" }
    $targetMatch = [regex]::Match($rustInfo, "(?m)^host:\s*(\S+)\s*$")
    if (-not $targetMatch.Success) { throw "Could not detect the Rust host triple" }
    $arch = if ($targetMatch.Groups[1].Value.StartsWith("aarch64-")) {
        "aarch64"
    } else {
        "x86_64"
    }
    $platform = "windows-$arch"
}
$signature = (Get-Content -Raw $signatureFile.FullName).Trim()
$response = & curl.exe -fsS -X POST "$($Url.TrimEnd('/'))/api/admin/releases" `
    -H "Authorization: Bearer $Token" `
    -F "file=@$($updaterArtifact.FullName)" `
    --form-string "version=$($config.version)" `
    --form-string "signature=$signature" `
    --form-string "notes=$Notes" `
    --form-string "platform=$platform"
if ($LASTEXITCODE -ne 0) {
    throw "Release upload failed"
}
$response
