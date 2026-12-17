# Stops the local relay this session started (matched by its folder), and waits until it is gone.
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { \$_.Name -match 'workerd|node' -and \$_.CommandLine -match 'pokemon-desktop-companion-1.0.5-plus-src.relay' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }"
for i in $(seq 1 10); do curl -s -m 1 http://127.0.0.1:8787/health >/dev/null || { echo "relay down"; exit 0; }; sleep 1; done; echo "still up"
