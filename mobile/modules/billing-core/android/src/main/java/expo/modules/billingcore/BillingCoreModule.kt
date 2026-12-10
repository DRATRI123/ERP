package expo.modules.billingcore

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BillingCoreModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BillingCore")

    // Absolute app-private directories (no file:// prefix) for the database and backups.
    Constant("filesDir") {
      appContext.reactContext?.filesDir?.absolutePath ?: ""
    }

    Constant("cacheDir") {
      appContext.reactContext?.cacheDir?.absolutePath ?: ""
    }

    // Runs off the JS thread; heavy reports never block the UI.
    AsyncFunction("call") { method: String, payload: String ->
      RustBridge.nativeCall(method, payload)
    }
  }
}
