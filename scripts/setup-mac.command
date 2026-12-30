#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")/.."

echo "=================================================="
echo "🎤  KaraokeTube — ติดตั้งสำหรับ MacBook"
echo "=================================================="

if ! command -v brew >/dev/null 2>&1; then
  echo ""
  echo "⚠️  ยังไม่พบ Homebrew บน MacBook เครื่องนี้"
  echo "กรุณารันคำสั่งติดตั้ง Homebrew ด้านล่างใน Terminal แล้วค่อยเปิดไฟล์นี้ใหม่อีกครั้ง:"
  echo ""
  echo '  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
  echo ""
  read -r -p "กด Enter เพื่อปิดหน้าต่างนี้..."
  exit 1
fi

echo "📦 กำลังติดตั้ง/ตรวจสอบ node, yt-dlp, ffmpeg, cloudflared..."
brew install node yt-dlp ffmpeg cloudflared || true

echo ""
echo "📦 กำลังติดตั้งแพ็กเกจ Node.js (npm install)..."
npm install

if [ ! -f .env ]; then
  echo ""
  echo "🔐 กำลังสร้างไฟล์ .env พร้อมสุ่มรหัสห้อง (ROOM_PIN) 4 หลัก..."
  cp .env.example .env
  RANDOM_PIN=$(node -e "const c=require('crypto'); console.log(c.randomInt(1000,10000));")
  if [[ "$OSTYPE" == "darwin"* ]]; then
    sed -i '' "s/^ROOM_PIN=$/ROOM_PIN=${RANDOM_PIN}/" .env
  else
    sed -i "s/^ROOM_PIN=$/ROOM_PIN=${RANDOM_PIN}/" .env
  fi
  echo "✅ สร้าง .env เรียบร้อย! รหัสห้องของคุณคือ: ${RANDOM_PIN}"
else
  echo "✅ พบไฟล์ .env เดิมแล้ว (คงค่าเดิมไว้)"
fi

echo ""
echo "=================================================="
echo "🎉 ติดตั้งเสร็จสมบูรณ์!"
echo "ขั้นต่อไป: ดับเบิลคลิกไฟล์ scripts/start-karaoke.command เพื่อเริ่มร้องเพลงได้เลย"
echo "=================================================="
read -r -p "กด Enter เพื่อปิดหน้าต่างนี้..."
