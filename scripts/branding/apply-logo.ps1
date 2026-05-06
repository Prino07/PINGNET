param(
  [Parameter(Mandatory = $true)]
  [string]$LogoPath
)

$ErrorActionPreference = 'Stop'

$root = (Resolve-Path ".").Path
$logo = (Resolve-Path $LogoPath).Path

$publicIcon = Join-Path $root "public\\icon.png"
Write-Host "Copying logo to $publicIcon" -ForegroundColor Cyan
Copy-Item -Path $logo -Destination $publicIcon -Force

$tauriCli = Join-Path $root "node_modules\\.bin\\tauri.cmd"
if (-not (Test-Path $tauriCli)) {
  throw "Tauri CLI not found at $tauriCli. Run npm install first."
}

Write-Host "Generating Tauri icons into src-tauri\\icons" -ForegroundColor Cyan
$cmd = "`"$tauriCli`" icon `"$logo`" --output `"$root\\src-tauri\\icons`""
cmd.exe /c $cmd
if ($LASTEXITCODE -ne 0) {
  throw "Failed generating Tauri icons (exit code $LASTEXITCODE)."
}

Write-Host "Done." -ForegroundColor Green
Write-Host "Updated: public\\icon.png"
Write-Host "Updated: src-tauri\\icons\\*"

