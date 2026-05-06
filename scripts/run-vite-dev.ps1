Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Stop-DevPortIfOwnedByNode {
  param([int]$Port = 1420)

  $lines = cmd.exe /c "netstat -ano -p TCP | findstr LISTENING | findstr :$Port" 2>$null
  if (-not $lines) { return }

  $pids = @()
  foreach ($line in $lines) {
    $parts = ($line -split '\s+') | Where-Object { $_ -ne '' }
    $processId = $parts[-1]
    if ($processId -match '^\d+$') { $pids += [int]$processId }
  }
  $pids = $pids | Sort-Object -Unique

  foreach ($processId in $pids) {
    $proc = Get-Process -Id $processId -ErrorAction SilentlyContinue
    if (-not $proc) { continue }

    if ($proc.ProcessName -in @('node', 'cmd')) {
      Write-Host "Stopping $($proc.ProcessName) (PID $processId) using port $Port..." -ForegroundColor Yellow
      Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
    } else {
      throw "Port $Port is already in use by '$($proc.ProcessName)' (PID $processId). Close it and retry."
    }
  }
}

$viteCmd = Join-Path $PWD 'node_modules\.bin\vite.cmd'
if (-not (Test-Path $viteCmd)) {
  throw "Vite CLI not found at $viteCmd. Run npm install first."
}

$port = if ($env:VITE_PORT) { [int]$env:VITE_PORT } else { 1420 }
Stop-DevPortIfOwnedByNode -Port $port

& $viteCmd --configLoader native --host 0.0.0.0 --port $port
exit $LASTEXITCODE
