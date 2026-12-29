#!/bin/zsh
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  echo "Voxline needs Node.js 22.18 or newer."
  read -r "?Press Return to exit."
  exit 1
fi
port="$(node -e 'if(require("node:fs").existsSync(".env")) process.loadEnvFile(".env"); console.log(Number(process.env.PORT || 4173))')"
url="http://127.0.0.1:$port"
running() {
  curl --silent --fail --max-time 1 "$url/api/config" | grep -q '"zone":'
}
if running; then
  open "$url"
  exit 0
fi
if [[ ! -d node_modules ]]; then npm ci; fi
if [[ ! -f dist/index.html ]]; then npm run build; fi
(
  for i in {1..80}; do
    if running; then open "$url"; break; fi
    sleep .25
  done
) &
echo "Keep this window open while using Voxline. Press Control-C to stop."
exec node server/main.js
