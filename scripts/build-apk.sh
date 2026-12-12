#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
android_jar="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
output_apk="${1:-/tmp/shiti.apk}"
signing_key="$project_dir/android/debug.keystore"
build_dir="$(mktemp -d /tmp/shiti-android-build.XXXXXX)"

if [[ ! -f "$android_jar" ]]; then
  echo "找不到 Android SDK Platform 23: $android_jar" >&2
  exit 1
fi
for command_name in aapt javac zipalign apksigner keytool; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "缺少构建工具: $command_name" >&2
    exit 1
  fi
done
dx_command="${DX_COMMAND:-$(command -v dx || true)}"
if [[ -z "$dx_command" && -x /usr/lib/android-sdk/build-tools/debian/dx ]]; then
  dx_command=/usr/lib/android-sdk/build-tools/debian/dx
fi
if [[ -z "$dx_command" ]]; then
  echo "缺少构建工具: dx" >&2
  exit 1
fi

mkdir -p "$build_dir/assets" "$build_dir/classes"
cp -a "$project_dir/static" "$build_dir/assets/static"

aapt package -f \
  -M "$project_dir/android/AndroidManifest.xml" \
  -S "$project_dir/android/res" \
  -A "$build_dir/assets" \
  -I "$android_jar" \
  -F "$build_dir/unsigned.apk"

javac -source 8 -target 8 \
  -classpath "$android_jar" \
  -d "$build_dir/classes" \
  "$project_dir/android/src/com/shiti/app/MainActivity.java"

"$dx_command" --dex --output="$build_dir/classes.dex" "$build_dir/classes"
(
  cd "$build_dir"
  aapt add unsigned.apk classes.dex
)
zipalign -f 4 "$build_dir/unsigned.apk" "$build_dir/aligned.apk"

if [[ ! -f "$signing_key" ]]; then
  keytool -genkeypair -noprompt \
    -keystore "$signing_key" -storepass android -keypass android \
    -alias shiti-test -dname 'CN=Shiti Test,O=Local,C=CN' \
    -keyalg RSA -keysize 2048 -validity 3650
fi

apksigner sign --ks "$signing_key" --ks-key-alias shiti-test \
  --ks-pass pass:android --key-pass pass:android \
  --out "$output_apk" "$build_dir/aligned.apk"
apksigner verify --verbose "$output_apk"
echo "APK 已生成: $output_apk"
