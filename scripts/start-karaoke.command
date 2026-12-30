#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")/.."

echo "=================================================="
echo "🎤  กำลังเปิด KaraokeTube พร้อม Cloudflare Tunnel..."
echo "💡 MacBook จะไม่พักหน้าจออัตโนมัติระหว่างเปิดเซิร์ฟเวอร์ (caffeinate)"
echo "   กด Ctrl+C หรือปิดหน้าต่างนี้เมื่อเลิกใช้งาน"
echo "=================================================="
echo ""

if [ ! -d node_modules ]; then
  echo "📦 ยังไม่พบ node_modules กำลังรัน npm install ให้อัตโนมัติ..."
  npm install
fi

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  RANDOM_PIN=$(node -e "const c=require('crypto'); console.log(c.randomInt(1000,10000));")
  if [[ "$OSTYPE" == "darwin"* ]]; then
    sed -i '' "s/^ROOM_PIN=$/ROOM_PIN=${RANDOM_PIN}/" .env
  else
    sed -i "s/^ROOM_PIN=$/ROOM_PIN=${RANDOM_PIN}/" .env
  fi
fi

if command -v caffeinate >/dev/null 2>&1; then
  exec caffeinate -i node server/index.js --tunnel
else
  exec node server/index.js --tunnel
fi
