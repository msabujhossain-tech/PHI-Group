#!/bin/bash
set -e
cd "$(dirname "$0")"
clear

echo ""
echo "  ============================================================"
echo "   PHI GROUP ERP  |  Finance Management System"
echo "  ============================================================"
echo ""

if ! command -v node &> /dev/null; then
  echo "  [ERROR] Node.js not installed. Download from https://nodejs.org"
  exit 1
fi

NODE_VER=$(node -v)
echo "  Node.js $NODE_VER detected."

if [ -f "node_modules/.bin/electron" ]; then
  echo "  Electron detected — launching desktop app..."
  node_modules/.bin/electron . &
  exit 0
fi

echo "  Launching in browser mode..."
echo ""
echo "  ============================================================"
echo "   Open browser at:  http://localhost:4173"
echo "  ============================================================"
echo ""
echo "  Login: admin/admin123 (CFO) | acct/acct123 (Accountant)"
echo "  Keep this window OPEN while using the app."
echo "  Press Ctrl+C to stop."
echo ""

( sleep 2 && {
  command -v open    &>/dev/null && open    "http://localhost:4173" || \
  command -v xdg-open &>/dev/null && xdg-open "http://localhost:4173" || true
} ) &

node server/index.js
