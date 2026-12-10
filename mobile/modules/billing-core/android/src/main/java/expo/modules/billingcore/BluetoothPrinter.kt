package expo.modules.billingcore

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.exception.CodedException
import java.io.IOException
import java.util.UUID

class PrinterException(code: String, message: String) : CodedException(code, message, null)

/**
 * Prints ESC/POS print jobs to a paired Bluetooth printer over the Serial Port Profile, which
 * is what nearly all 58/80 mm thermal printers speak. Only paired devices are offered: no
 * scanning, so no location permission is needed.
 */
object BluetoothPrinter {
  private val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
  private const val CHUNK = 512

  private fun adapter(ctx: Context): BluetoothAdapter {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      ctx.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
    ) {
      throw PrinterException("ERR_PRINTER_PERMISSION", "Allow the Nearby devices permission to use a Bluetooth printer.")
    }
    val adapter = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
      ?: throw PrinterException("ERR_NO_BLUETOOTH", "This phone has no Bluetooth.")
    if (!adapter.isEnabled) throw PrinterException("ERR_BLUETOOTH_OFF", "Bluetooth is off. Turn it on and try again.")
    return adapter
  }

  @SuppressLint("MissingPermission") // checked in adapter()
  fun paired(ctx: Context): List<Map<String, Any>> =
    adapter(ctx).bondedDevices.map { d ->
      mapOf(
        "name" to (d.name ?: d.address),
        "address" to d.address,
        // printers usually report the "imaging" class; others are still listed
        "likelyPrinter" to (d.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.IMAGING),
      )
    }.sortedByDescending { it["likelyPrinter"] as Boolean }

  @SuppressLint("MissingPermission") // checked in adapter()
  fun print(ctx: Context, address: String, segmentsJson: String, dots: Int): Int {
    val adapter = adapter(ctx)
    if (!BluetoothAdapter.checkBluetoothAddress(address)) {
      throw PrinterException("ERR_PRINTER_ADDRESS", "The saved printer address is not valid. Choose the printer again.")
    }
    val device = adapter.bondedDevices.firstOrNull { it.address == address }
      ?: throw PrinterException("ERR_PRINTER_NOT_PAIRED", "The printer is no longer paired. Pair it in Bluetooth settings and choose it again.")
    val bytes = PrintJob.encode(segmentsJson, dots)
    adapter.cancelDiscovery() // discovery slows down connecting
    var socket: BluetoothSocket? = null
    try {
      socket = device.createRfcommSocketToServiceRecord(SPP)
      socket.connect()
      val out = socket.outputStream
      var i = 0
      while (i < bytes.size) {
        val n = minOf(CHUNK, bytes.size - i)
        out.write(bytes, i, n)
        out.flush()
        i += n
        Thread.sleep(15) // small printers have small buffers
      }
      Thread.sleep(400) // let the printer take the last bytes before the link closes
      return bytes.size
    } catch (e: IOException) {
      throw PrinterException(
        "ERR_PRINTER_CONNECT",
        "Could not print to ${device.name ?: address}. Check it is on, in range and has paper. (${e.message ?: "connection failed"})",
      )
    } finally {
      try {
        socket?.close()
      } catch (_: IOException) {
      }
    }
  }
}
