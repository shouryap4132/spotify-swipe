# Copies the app into Spicetify and turns it on. Restarts Spotify.
$ErrorActionPreference = 'Stop'

$target = Join-Path $env:APPDATA 'spicetify\CustomApps\spotify-swipe'
New-Item -ItemType Directory -Force $target | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'app\*') $target -Force

spicetify config custom_apps spotify-swipe
if ($LASTEXITCODE -ne 0) { throw 'spicetify config failed' }
spicetify apply
if ($LASTEXITCODE -ne 0) { throw 'spicetify apply failed. If Spotify updated recently, run: spicetify backup apply' }
