$ErrorActionPreference = "Stop"

$startupDir = [Environment]::GetFolderPath("Startup")
$removed = $false

foreach ($name in @("GatitoPomodoro.lnk", "Kurodoro.lnk")) {
    $shortcutPath = Join-Path $startupDir $name
    if (Test-Path $shortcutPath) {
        Remove-Item -Path $shortcutPath -Force
        Write-Output "Autoarranque eliminado: $shortcutPath"
        $removed = $true
    }
}

if (-not $removed) {
    Write-Output "No existia acceso directo de autoarranque en $startupDir."
}
