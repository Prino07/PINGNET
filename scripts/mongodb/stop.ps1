param(
  [Parameter(Mandatory = $false)]
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$procs = Get-Process -Name mongod -ErrorAction SilentlyContinue
if (-not $procs) {
  Write-Host "mongod is not running." -ForegroundColor Yellow
  exit 0
}

if ($Force) {
  $procs | Stop-Process -Force
} else {
  $procs | Stop-Process
}

Write-Host "MongoDB stopped." -ForegroundColor Green

