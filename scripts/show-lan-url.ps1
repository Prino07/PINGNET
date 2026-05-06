$ErrorActionPreference = "Stop"

$port = if ($env:VITE_PORT) { [int]$env:VITE_PORT } else { 1420 }
$filePort = if ($env:PINGO_FILE_PORT) { [int]$env:PINGO_FILE_PORT } else { 18080 }

$blocks = (ipconfig) -join "`n" -split "`n(?=\S.*adapter )"
$addresses = foreach ($block in $blocks) {
  if ($block -match "Virtual|vEthernet|VMware|Loopback|Bluetooth") { continue }
  if ($block -notmatch "Default Gateway[\s\S]*?(\d{1,3}(?:\.\d{1,3}){3})") { continue }
  if ($block -match "IPv4 Address[^\n]*:\s*(\d{1,3}(?:\.\d{1,3}){3})") {
    $Matches[1]
  }
}

if (-not $addresses) {
  try {
    $addresses = Get-NetIPAddress -AddressFamily IPv4 |
      Where-Object {
        $_.IPAddress -notlike "127.*" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.InterfaceAlias -notmatch "Virtual|vEthernet|VMware|Loopback|Bluetooth" -and
        $_.PrefixOrigin -ne "WellKnown"
      } |
      Sort-Object InterfaceMetric |
      Select-Object -ExpandProperty IPAddress
  } catch {
    $addresses = @()
  }
}

if (-not $addresses) {
  $addresses = ipconfig |
    Select-String "IPv4 Address|IPv4" |
    ForEach-Object {
      if ($_.Line -match "(\d{1,3}(?:\.\d{1,3}){3})") { $Matches[1] }
    } |
    Where-Object {
      $_ -notlike "127.*" -and
      $_ -notlike "169.254.*"
    }
}

if (-not $addresses) {
  Write-Host "No LAN IPv4 address was detected. Connect to Wi-Fi/hotspot and try again."
  exit 1
}

$ip = @($addresses)[0]

Write-Host "LAN IPv4:       $ip"
Write-Host "Frontend URL:   http://$ip`:$port"
Write-Host "File server:    http://$ip`:$filePort"
Write-Host ""
Write-Host "Open Windows Firewall for TCP $port, TCP $filePort, and UDP 15353/45678 if another device cannot connect."
