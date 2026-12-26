#!/bin/bash
# Builds one installable file per platform into dist
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf dist out
npx tsc

package() {
    local target=$1 os=$2 arch=$3 program=$4
    local stage="$PWD/dist/$target"

    # Copies only what the extension needs
    mkdir -p "$stage/bin"
    cp -R package.json README.md media out "$stage"
    if [ -f LICENSE ]; then cp LICENSE "$stage"; fi

    (cd recorder && CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -ldflags="-s -w" -o "$stage/bin/$program" .)
    (cd "$stage" && "$OLDPWD/node_modules/.bin/vsce" package --target "$target" --no-dependencies --skip-license --out ..)
    rm -r "$stage"
}

package darwin-arm64 darwin arm64 recorder
package darwin-x64 darwin amd64 recorder
package linux-x64 linux amd64 recorder
package linux-arm64 linux arm64 recorder
package win32-x64 windows amd64 recorder.exe
package win32-arm64 windows arm64 recorder.exe
