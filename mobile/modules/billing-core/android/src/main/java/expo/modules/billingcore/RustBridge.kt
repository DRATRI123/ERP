package expo.modules.billingcore

/**
 * The JNI boundary. `nativeCall` is implemented in rust-core/src/ffi/mod.rs as
 * `Java_expo_modules_billingcore_RustBridge_nativeCall`. It takes a method name and a JSON
 * payload and always returns a JSON envelope: {"ok":true,"data":…} or {"ok":false,"error":…}.
 * Calls are serialised inside Rust, so the engine is the database's single writer.
 */
object RustBridge {
  init {
    System.loadLibrary("billing_core")
  }

  @JvmStatic
  external fun nativeCall(method: String, payload: String): String
}
