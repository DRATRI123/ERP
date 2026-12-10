# The Rust library finds this class and method by name (JNI symbol
# Java_expo_modules_billingcore_RustBridge_nativeCall): never rename or remove them.
-keep class expo.modules.billingcore.RustBridge { *; }
-keepclasseswithmembernames class * { native <methods>; }
