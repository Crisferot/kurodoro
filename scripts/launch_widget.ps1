$ErrorActionPreference = "Stop"

$widgetDir = Split-Path -Parent $PSScriptRoot
$electronExe = Join-Path $widgetDir "node_modules\electron\dist\electron.exe"

if (-not (Test-Path $electronExe)) {
    throw "No se encuentra $electronExe. Ejecuta npm install en $widgetDir."
}

Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Start-Process -FilePath $electronExe -ArgumentList "`"$widgetDir`"" -WorkingDirectory $widgetDir
