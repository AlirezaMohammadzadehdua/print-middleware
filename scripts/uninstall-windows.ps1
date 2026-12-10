Stop-ScheduledTask -TaskName PrintMiddleware -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName PrintMiddleware -Confirm:$false
Write-Host "Removed."
