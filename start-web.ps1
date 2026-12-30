# Starts the web app on this computer only and opens it. Ctrl+C stops it.
Start-Process 'http://127.0.0.1:8888/web/paste.html'
python -m http.server 8888 --bind 127.0.0.1 --directory $PSScriptRoot
