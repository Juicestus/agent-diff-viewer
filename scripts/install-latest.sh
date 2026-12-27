#!/bin/bash
# Installs the latest release from GitHub into VS Code
set -euo pipefail
cd "$(dirname "$0")/.."

platform=$(node -p 'process.platform + "-" + process.arch')
folder=$(mktemp -d)
trap 'rm -r "$folder"' EXIT

gh release download --pattern "*-$platform-*.vsix" --dir "$folder"
code --install-extension "$folder"/*.vsix
echo "Run Developer: Reload Window in any open VS Code windows"
