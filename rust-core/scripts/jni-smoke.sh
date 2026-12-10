#!/usr/bin/env bash
# Build the JNI library for this machine and drive it from a JVM — the same native entry
# point the Android app calls. Needs a JDK (javac/java).
set -euo pipefail
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-target/jni}"
cargo build --release --features jni --lib
LIB_DIR="$CARGO_TARGET_DIR/release"
WORK="$(mktemp -d)"
javac -d "$WORK" tests/jni/expo/modules/billingcore/RustBridge.java tests/jni/JniSmoke.java
java -Djava.library.path="$LIB_DIR" -cp "$WORK" JniSmoke "$WORK/smoke.db"
rm -rf "$WORK"
