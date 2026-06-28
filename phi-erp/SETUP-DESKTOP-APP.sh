#!/bin/bash
set -e
cd "$(dirname "$0")"

echo "============================================"
echo "  PHI Group ERP - Desktop App Setup"
echo "============================================"
echo
echo "This will download Electron so PHI Group ERP"
echo "can run as a real desktop app (no browser)."
echo "It only needs to be run ONCE, and requires"
echo "an internet connection."
echo
read -p "Press Enter to continue..."

npm install

echo
echo "============================================"
echo "  Setup complete!"
echo "  Run ./START.sh to launch the desktop app."
echo "============================================"
