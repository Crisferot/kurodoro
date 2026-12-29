$ErrorActionPreference = "Stop"

$widgetDir = Split-Path -Parent $PSScriptRoot
$electronExe = Join-Path $widgetDir "node_modules\electron\dist\electron.exe"
$iconPath = Join-Path $widgetDir "assets\cat-app.ico"

if (-not (Test-Path $electronExe)) {
    throw "No se encuentra $electronExe. Ejecuta npm install en $widgetDir."
}

$startupDir = [Environment]::GetFolderPath("Startup")
$legacyPath = Join-Path $startupDir "GatitoPomodoro.lnk"
if (Test-Path $legacyPath) {
    Remove-Item -Path $legacyPath -Force
}

$shortcutPath = Join-Path $startupDir "Kurodoro.lnk"

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $electronExe
$shortcut.Arguments = "`"$widgetDir`""
$shortcut.WorkingDirectory = $widgetDir
$shortcut.Description = "Kurodoro"
if (Test-Path $iconPath) {
    $shortcut.IconLocation = $iconPath
}
$shortcut.Save()

Write-Output "Autoarranque activado en: $shortcutPath"
