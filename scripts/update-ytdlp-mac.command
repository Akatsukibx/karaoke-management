#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")/.."

echo "=================================================="
echo "🔄 กำลังอัปเดต yt-dlp เป็นเวอร์ชันล่าสุด..."
echo "=================================================="

if command -v brew >/dev/null 2>&1 && brew list yt-dlp >/dev/null 2>&1; then
  brew upgrade yt-dlp || true
else
  yt-dlp -U || true
fi

echo ""
echo "✅ เวอร์ชัน yt-dlp ปัจจุบัน: $(yt-dlp --version)"
read -r -p "กด Enter เพื่อปิดหน้าต่างนี้..."
