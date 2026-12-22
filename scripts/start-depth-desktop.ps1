<#
.SYNOPSIS
  Starts the local DEPTH API (live PG 16/17 catalog + BGE-small dense embeddings) and launches the desktop workbench.
.DESCRIPTION
  Uses development-only loopback HTTP (http://127.0.0.1:8080) per operations/SECURITY.md.
  Pass -EnableTeamApi to also expose the isolated /team/v1 listener backed by var/team.sqlite.
  Stops all spawned server processes cleanly when the desktop window exits.
#>
param(
  [switch]$EnableTeamApi,
  [switch]$UseReleaseApi,
  [string]$BindAddr = "127.0.0.1:8080",
  [string]$TeamBindAddr = "127.0.0.1:8091"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"

$ApiBin = if ($UseReleaseApi) {
  Join-Path $RepoRoot "target\release\depth_api.exe"
} else {
  $rel = Join-Path $RepoRoot "target\release\depth_api.exe"
  if (Test-Path $rel) { $rel } else { Join-Path $RepoRoot "target\debug\depth_api.exe" }
}

if (-not (Test-Path $ApiBin)) {
  throw "Missing depth_api.exe. Run: cargo build --release -p depth_api --features fastembed-onnx-dynamic"
}

$OrtCandidates = @(
  $env:ORT_DYLIB_PATH,
  "$env:APPDATA\Python\Python314\site-packages\onnxruntime\capi\onnxruntime.dll",
  "$env:APPDATA\Python\Python313\site-packages\onnxruntime\capi\onnxruntime.dll",
  "$env:APPDATA\Python\Python312\site-packages\onnxruntime\capi\onnxruntime.dll"
) | Where-Object { $_ -and (Test-Path $_) }

$env:DEPTH_CATALOG_ROOT = Join-Path $RepoRoot "var\catalog"
$env:DEPTH_MODEL_DIR = Join-Path $RepoRoot "var\models"
$env:DEPTH_BUILD_CHANNEL = "development"
$env:DEPTH_BIND_ADDR = $BindAddr
if ($OrtCandidates.Count -gt 0) {
  $env:ORT_DYLIB_PATH = $OrtCandidates[0]
}
if ($EnableTeamApi) {
  $env:DEPTH_TEAM_BIND_ADDR = $TeamBindAddr
  $env:DEPTH_TEAM_DB = Join-Path $RepoRoot "var\team.sqlite"
}

$apiProc = $null
try {
  Write-Host "Starting DEPTH API ($ApiBin) on http://$BindAddr ..."
  $apiProc = Start-Process -FilePath $ApiBin -WorkingDirectory $RepoRoot -PassThru -NoNewWindow

  $deadline = (Get-Date).AddSeconds(30)
  $ready = $false
  while ((Get-Date) -lt $deadline) {
    try {
      $resp = Invoke-RestMethod -Uri "http://$BindAddr/healthz" -TimeoutSec 2
      if ($resp.ready -eq $true) {
        $ready = $true
        break
      }
    } catch {
      Start-Sleep -Milliseconds 350
    }
  }
  if (-not $ready) {
    throw "Timed out waiting for http://$BindAddr/healthz"
  }

  Write-Host "DEPTH API ready ($($resp.snapshots) snapshots mounted)."
  $env:DEPTH_API_ORIGIN = "http://$BindAddr"
  $env:VITE_DEPTH_API_ORIGIN = "http://$BindAddr"
  Push-Location $RepoRoot
  try {
    pnpm --filter @depth/mobile tauri dev
  } finally {
    Pop-Location
  }
} finally {
  if ($apiProc -and -not $apiProc.HasExited) {
    Write-Host "Stopping DEPTH API (PID $($apiProc.Id))..."
    Stop-Process -Id $apiProc.Id -Force -ErrorAction SilentlyContinue
  }
}
