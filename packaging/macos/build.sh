#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $(uname -s) == Darwin ]] || { echo "Build on macOS with Xcode command line tools" >&2; exit 1; }
architecture=$(node -p 'process.arch')
case "$architecture" in arm64) target=arm64;; x64) target=x86_64;; *) exit 1;; esac
[[ "$target" == "$(uname -m)" ]] || { echo "Use a native Node.js runtime for the target architecture" >&2; exit 1; }
version=$(node -p "require('./app/package.json').version")
node -e "const v=require('./app/package.json').version; for (const p of ['./package.json','./package-lock.json','./app/package-lock.json','./app/public/release-info.json']) if(require(p).version!==v) throw Error(p+' version mismatch')"
stage=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/jef-motor-test.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
bundle="$stage/JEF Motor Test.app"
resources="$bundle/Contents/Resources"
mkdir -p "$bundle/Contents/MacOS" "$resources/app/public/manual-images" "$resources/app/src" release

runtime=$(node -p 'process.execPath')
cp "$runtime" "$resources/node"
cp "$(dirname "$runtime")/../LICENSE" "$resources/Node-LICENSE.txt"
cp LICENSE NOTICE THIRD_PARTY.md "$resources/"
cp app/server.mjs app/package.json "$resources/app/"
cp app/src/{esp32,secret-store,macos-store,usb-flash}.mjs "$resources/app/src/"
cp app/public/{index.html,base.css,esp32.css,esp32.js,esp32-profile.js,startup.css,startup.js,desktop.js,release-info.json,pulse-icon.png,manual-macos.html} "$resources/app/public/"
cp app/public/manual-images/{connection,panel,wiring,motion}.png "$resources/app/public/manual-images/"

mkdir "$stage/Motor.iconset"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" app/public/pulse-icon.png --out "$stage/Motor.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size * 2))" "$((size * 2))" app/public/pulse-icon.png --out "$stage/Motor.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$stage/Motor.iconset" -o "$resources/Motor.icns"
swiftc -swift-version 5 -O -framework AppKit -framework Security \
  -target "$target-apple-macosx13.5" packaging/macos/Launcher.swift -o "$bundle/Contents/MacOS/JEF Motor Test"

cat > "$bundle/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>JEF Motor Test</string>
<key>CFBundleIdentifier</key><string>studio.jeflee.motor-test</string>
<key>CFBundleName</key><string>JEF Motor Test</string>
<key>CFBundleIconFile</key><string>Motor</string>
<key>CFBundleVersion</key><string>$version</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>13.5</string>
<key>LSUIElement</key><true/>
<key>NSLocalNetworkUsageDescription</key><string>查找并连接你在本地网络上的 ESP32 电机测试板。</string>
<key>NSBonjourServices</key><array><string>_arduino._tcp</string></array>
</dict></plist>
PLIST
plutil -lint "$bundle/Contents/Info.plist"
codesign --force --sign - "$resources/node"
codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"
[[ $(lipo -archs "$bundle/Contents/MacOS/JEF Motor Test") == "$target" ]]
[[ $("$bundle/Contents/MacOS/JEF Motor Test" --version) == "$version" ]]
bash packaging/macos/smoke.sh "$bundle" "$version"

asset="JEF-Motor-Test-$version-macos-$architecture.zip"
ditto -c -k --sequesterRsrc --keepParent "$bundle" "release/$asset"
(cd release && shasum -a 256 "$asset" > "$asset.sha256")
