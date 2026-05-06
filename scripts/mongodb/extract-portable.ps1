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

$serverMsi = Get-ChildItem -Path ".\.installers\mongodb\winget" -Filter "MongoDB_*_wix_*.msi" -ErrorAction SilentlyContinue | Select-Object -First 1
$shellMsi = Get-ChildItem -Path ".\.installers\mongodb\winget" -Filter "MongoDB Shell_*_wix_*.msi" -ErrorAction SilentlyContinue | Select-Object -First 1

if (-not $serverMsi) {
  throw "MongoDB Server MSI not found. Run: winget download --id MongoDB.Server -e --source winget --download-directory .\.installers\mongodb\winget"
}
if (-not $shellMsi) {
  throw "MongoDB Shell MSI not found. Run: winget download --id MongoDB.Shell -e --source winget --download-directory .\.installers\mongodb\winget"
}

$serverOut = Join-Path $rootDir "portable\server"
$shellOut = Join-Path $rootDir "portable\mongosh"

New-Item -ItemType Directory -Force $serverOut | Out-Null
New-Item -ItemType Directory -Force $shellOut | Out-Null

Write-Host "Extracting MongoDB Server (portable)..." -ForegroundColor Cyan
cmd.exe /c "msiexec.exe /a `"$($serverMsi.FullName)`" /qn TARGETDIR=`"$serverOut`""

Write-Host "Extracting MongoDB Shell (portable)..." -ForegroundColor Cyan
cmd.exe /c "msiexec.exe /a `"$($shellMsi.FullName)`" /qn TARGETDIR=`"$shellOut`""

$mongod = Get-ChildItem -Path $serverOut -Recurse -Filter "mongod.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
$mongosh = Get-ChildItem -Path $shellOut -Recurse -Filter "mongosh.exe" -ErrorAction SilentlyContinue | Select-Object -First 1

if (-not $mongod) { throw "mongod.exe not found after extraction. Try re-running this script." }
if (-not $mongosh) { throw "mongosh.exe not found after extraction. Try re-running this script." }

Write-Host "OK" -ForegroundColor Green
Write-Host "mongod : $($mongod.FullName)"
Write-Host "mongosh: $($mongosh.FullName)"
Write-Host "Root  : $rootDir"
