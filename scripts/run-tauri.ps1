Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Ensure-CargoOnPath {
  $cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
  $cargoExe = Join-Path $cargoBin 'cargo.exe'
  if (-not (Test-Path $cargoExe)) {
    throw "cargo.exe not found at $cargoExe. Install Rust (rustup) first."
  }
  if ($env:Path -notlike "*$cargoBin*") {
    $env:Path = "$cargoBin;$env:Path"
  }
  return $cargoExe
}

function Stop-DevPortIfOwnedByNode {
  param([int]$Port = 1420)

  $lines = cmd.exe /c "netstat -ano -p TCP | findstr LISTENING | findstr :$Port" 2>$null
  if (-not $lines) { return }

  $pids = @()
  foreach ($line in $lines) {
    $parts = ($line -split '\s+') | Where-Object { $_ -ne '' }
    $pid = $parts[-1]
    if ($pid -match '^\d+$') { $pids += [int]$pid }
  }
  $pids = $pids | Sort-Object -Unique

  foreach ($pid in $pids) {
    $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
    if (-not $proc) { continue }

    if ($proc.ProcessName -in @('node', 'cmd')) {
      Write-Host "Stopping $($proc.ProcessName) (PID $pid) using port $Port..." -ForegroundColor Yellow
      Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue
    } else {
      throw "Port $Port is already in use by '$($proc.ProcessName)' (PID $pid). Close it and retry."
    }
  }
}

$cargoExe = Ensure-CargoOnPath
$tauriCmd = Join-Path $PWD 'node_modules\.bin\tauri.cmd'
if (-not (Test-Path $tauriCmd)) {
  throw "Tauri CLI not found at $tauriCmd. Run npm install first."
}

if ($args.Count -gt 0 -and $args[0] -eq 'dev') {
  Stop-DevPortIfOwnedByNode -Port 1420
}

Write-Host "Using cargo from: $cargoExe" -ForegroundColor Cyan
Write-Host "Running: tauri $($args -join ' ')" -ForegroundColor Cyan

& $tauriCmd @args
exit $LASTEXITCODE

