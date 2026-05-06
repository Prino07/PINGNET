param(
  [Parameter(Mandatory = $false)]
  [string]$DbName = "pingo",

  [Parameter(Mandatory = $false)]
  [string]$Username = "pingo_app",

  [Parameter(Mandatory = $false)]
  [string]$Password,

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

if (-not (Get-Process -Name mongod -ErrorAction SilentlyContinue)) {
  throw "mongod is not running. Start it first: powershell -ExecutionPolicy Bypass -File .\scripts\mongodb\start.ps1"
}

$mongosh = Get-ChildItem -Path (Join-Path $rootDir "portable") -Recurse -Filter "mongosh.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $mongosh) {
  throw "mongosh.exe not found. Run: powershell -ExecutionPolicy Bypass -File .\scripts\mongodb\extract-portable.ps1"
}

if (-not $Password) {
  $Password = ([guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")).Substring(0, 24)
}

$dbNameJson = $DbName | ConvertTo-Json -Compress
$userJson = $Username | ConvertTo-Json -Compress
$pwdJson = $Password | ConvertTo-Json -Compress

$js = @"
const dbName = $dbNameJson;
const user = $userJson;
const pwd = $pwdJson;
const target = db.getSiblingDB(dbName);
try {
  target.createUser({ user, pwd, roles: [{ role: "readWrite", db: dbName }] });
  print("created-user");
} catch (e) {
  // If user already exists, set/update password + roles.
  try {
    target.updateUser(user, { pwd, roles: [{ role: "readWrite", db: dbName }] });
    print("updated-user");
  } catch (e2) {
    print("user-error:" + e2);
    quit(1);
  }
}
target.getCollection("healthcheck").insertOne({ ok: true, ts: new Date() });
print("ok");
"@

$tmp = Join-Path $env:TEMP ("pingo-mongo-init-" + [guid]::NewGuid().ToString("N") + ".js")
Set-Content -Path $tmp -Value $js -Encoding utf8
try {
  & $mongosh.FullName "mongodb://127.0.0.1:27017/admin" --quiet --file $tmp | Out-Null
} finally {
  Remove-Item -Path $tmp -Force -ErrorAction SilentlyContinue
}
if ($LASTEXITCODE -ne 0) {
  throw "mongosh failed (exit code $LASTEXITCODE). Check that mongod is running and try again."
}

Write-Host "Done." -ForegroundColor Green
Write-Host "DB: $DbName"
Write-Host "User: $Username"
Write-Host "Password: $Password"
Write-Host "Connection string:"
Write-Host "mongodb://${Username}:${Password}@127.0.0.1:27017/${DbName}?authSource=${DbName}"
Write-Host "Root: $rootDir"
