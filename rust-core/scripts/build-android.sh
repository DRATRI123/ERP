#!/usr/bin/env bash
# Build libbilling_core.so for Android and place it where the Expo module packages it:
#   mobile/modules/billing-core/android/src/main/jniLibs/<abi>/libbilling_core.so
#
# Needs: Rust (rustup), cargo-ndk (`cargo install cargo-ndk`), the Android NDK
# (ANDROID_NDK_HOME or ANDROID_NDK_LATEST_HOME), and perl + make for the vendored OpenSSL
# that SQLCipher uses.
#
# Usage: rust-core/scripts/build-android.sh [abi ...]   (default: arm64-v8a armeabi-v7a x86_64)
set -euo pipefail
cd "$(dirname "$0")/.."

ABIS=("$@")
if [ ${#ABIS[@]} -eq 0 ]; then ABIS=(arm64-v8a armeabi-v7a x86_64); fi
MIN_SDK=26
OUT=../mobile/modules/billing-core/android/src/main/jniLibs

export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-${ANDROID_NDK_LATEST_HOME:-}}"
if [ -z "$ANDROID_NDK_HOME" ] || [ ! -d "$ANDROID_NDK_HOME" ]; then
  echo "Set ANDROID_NDK_HOME to an installed Android NDK" >&2
  exit 1
fi
command -v cargo-ndk >/dev/null || { echo "Install cargo-ndk: cargo install cargo-ndk" >&2; exit 1; }

declare -A TRIPLE=([arm64-v8a]=aarch64-linux-android [armeabi-v7a]=armv7-linux-androideabi [x86_64]=x86_64-linux-android [x86]=i686-linux-android)
for abi in "${ABIS[@]}"; do rustup target add "${TRIPLE[$abi]}" >/dev/null; done

TARGETS=()
for abi in "${ABIS[@]}"; do TARGETS+=(-t "$abi"); done

export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-target/android}"
cargo ndk --platform "$MIN_SDK" "${TARGETS[@]}" -o "$OUT" build --release --features jni --lib

for abi in "${ABIS[@]}"; do
  f="$OUT/$abi/libbilling_core.so"
  test -s "$f" || { echo "missing $f" >&2; exit 1; }
  echo "$abi: $(du -h "$f" | cut -f1)"
done
