# Run once in an elevated PowerShell:  powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js 20+ LTS is required. Install it from https://nodejs.org then re-run." }
if ([int](node -p "process.versions.node.split('.')[0]") -lt 20) { throw "Node.js 20 or newer is required." }

if (-not (Test-Path "$root\.env")) { Copy-Item "$root\.env.example" "$root\.env"; Write-Host "Created .env - edit it (API_KEY, PRINTER_NAME, ALLOWED_ORIGINS) then re-run this script."; notepad "$root\.env"; exit 0 }

npm ci --omit=dev
if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }

$name = 'PrintMiddleware'
Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
$action  = New-ScheduledTaskAction -Execute $node -Argument "--env-file=.env src\server.js" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -RunLevel Limited | Out-Null
Start-ScheduledTask -TaskName $name
Write-Host "Installed. Service runs at every logon. Test: curl http://127.0.0.1:17777/health"
