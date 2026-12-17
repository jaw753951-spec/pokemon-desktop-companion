# bash pair.sh <name> : captures both windows and puts them side by side
cd "$(dirname "$0")"
D=C:/Users/FORYOUCOM/AppData/Local/Temp/claude/s/819855543714/scratchpad/shots3
node d.mjs 9301 shot "$1-a" >/dev/null; node d.mjs 9302 shot "$1-b" >/dev/null
powershell -NoProfile -ExecutionPolicy Bypass -Command "& { \$s = Get-Content -Raw 'C:/Users/FORYOUCOM/AppData/Local/Temp/claude/s/819855543714/scratchpad/tools/pair.ps1'; \$f = [scriptblock]::Create(\$s); & \$f '$D/$1-a.png' '$D/$1-b.png' '$D/$1.png' }" && echo "$D/$1.png"
