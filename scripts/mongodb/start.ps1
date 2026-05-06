param(
  [Parameter(Mandatory = $false)]
  [string]$Root
)

$ErrorActionPreference = 'Stop'

function Resolve-MongoRoot {
  param([string]$ExplicitRoot)
  if ($ExplicitRoot) { return $ExplicitRoot }
  if ($env:PINGO_MONGO_ROOT) { return $env:PINGO_MONGO_ROOT }

  $dDrive = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='D:'" -ErrorAction SilentlyContinue
  if ($dDrive -and $dDrive.FreeSpace -ge 5GB) { return "D:\MongoDB" }

  return (Join-Path $env:LOCALAPPDATA "PingoMongoDB")
}

$rootDir = Resolve-MongoRoot -ExplicitRoot $Root

$dataDir = Join-Path $rootDir "data"
$logDir = Join-Path $rootDir "log"
$logFile = Join-Path $logDir "mongod.log"

New-Item -ItemType Directory -Force $dataDir | Out-Null
New-Item -ItemType Directory -Force $logDir | Out-Null

$mongod = Get-ChildItem -Path (Join-Path $rootDir "portable") -Recurse -Filter "mongod.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $mongod) {
  throw "mongod.exe not found. Run: powershell -ExecutionPolicy Bypass -File .\scripts\mongodb\extract-portable.ps1"
}

if (Get-Process -Name mongod -ErrorAction SilentlyContinue) {
  Write-Host "mongod is already running." -ForegroundColor Yellow
  exit 0
}

$args = @(
  "--dbpath", $dataDir,
  "--logpath", $logFile,
  "--logappend",
  "--bind_ip", "127.0.0.1",
  "--port", "27017"
)

Start-Process -FilePath $mongod.FullName -ArgumentList $args -WindowStyle Hidden | Out-Null
Start-Sleep -Seconds 1

Write-Host "MongoDB started (portable)." -ForegroundColor Green
Write-Host "Data: $dataDir"
Write-Host "Log : $logFile"
Write-Host "URI : mongodb://127.0.0.1:27017"
Write-Host "Root: $rootDir"
