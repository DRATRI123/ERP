package expo.modules.billingcore

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BillingCoreModule : Module() {
  private fun context(): Context =
    appContext.reactContext ?: throw PrinterException("ERR_NO_CONTEXT", "The app is not ready yet. Try again.")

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

    // Bluetooth thermal printing (blocking I/O, so also off the JS thread).
    AsyncFunction("bluetoothPrinters") {
      BluetoothPrinter.paired(context())
    }

    AsyncFunction("bluetoothPrint") { address: String, segmentsJson: String, dots: Int ->
      BluetoothPrinter.print(context(), address, segmentsJson, dots)
    }
  }
}
