# Turns the app off and deletes the copy inside Spicetify. Restarts Spotify.
$ErrorActionPreference = 'Stop'

spicetify config custom_apps spotify-swipe-
spicetify apply
if ($LASTEXITCODE -ne 0) { throw 'spicetify apply failed' }
Remove-Item -Recurse -Force (Join-Path $env:APPDATA 'spicetify\CustomApps\spotify-swipe') -ErrorAction SilentlyContinue
