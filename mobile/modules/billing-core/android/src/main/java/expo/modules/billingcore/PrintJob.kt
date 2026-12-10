package expo.modules.billingcore

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Turns a print job from the app into ESC/POS bytes. Raw segments pass through; text segments
 * (Gujarati, Hindi, anything the printer's font lacks) are drawn with Android's system fonts
 * and sent as a GS v 0 raster image, one line or paragraph at a time.
 */
object PrintJob {
  private const val MAX_DOTS = 832 // widest common thermal head (104 mm)

  fun encode(segmentsJson: String, dots: Int): ByteArray {
    if (dots < 128 || dots > MAX_DOTS) throw PrinterException("ERR_PRINT_JOB", "Unsupported paper width ($dots dots).")
    val segments = try {
      JSONArray(segmentsJson)
    } catch (e: Exception) {
      throw PrinterException("ERR_PRINT_JOB", "The print job could not be read.")
    }
    val out = ByteArrayOutputStream()
    for (i in 0 until segments.length()) {
      val s = segments.getJSONObject(i)
      when (s.optString("kind")) {
        "bytes" -> out.write(Base64.decode(s.getString("data"), Base64.DEFAULT))
        "text" -> out.write(raster(render(s, dots)))
        else -> throw PrinterException("ERR_PRINT_JOB", "Unknown print segment.")
      }
    }
    return out.toByteArray()
  }

  private fun render(s: JSONObject, dots: Int): Bitmap {
    val big = s.optBoolean("big")
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.BLACK
      // the printer's own font is 24 dots tall; double size for headings
      textSize = if (big) 44f else 24f
      typeface = if (s.optBoolean("bold")) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }
    val text = s.optString("text")
    val right = s.optString("right")
    val rightWidth = if (right.isEmpty()) 0 else paint.measureText(right).toInt() + 12
    val align = when (s.optString("align")) {
      "center" -> Layout.Alignment.ALIGN_CENTER
      "right" -> Layout.Alignment.ALIGN_OPPOSITE
      else -> Layout.Alignment.ALIGN_NORMAL
    }
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint, (dots - rightWidth).coerceAtLeast(64))
      .setAlignment(align)
      .setIncludePad(true)
      .build()
    val height = maxOf(layout.height, 1)
    val bmp = Bitmap.createBitmap(dots, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    canvas.drawColor(Color.WHITE)
    layout.draw(canvas)
    if (right.isNotEmpty()) {
      // amount on the first line's baseline, flush right
      canvas.drawText(right, dots - paint.measureText(right), layout.getLineBaseline(0).toFloat(), paint)
    }
    return bmp
  }

  /** GS v 0: 1 bit per dot, rows of ceil(width/8) bytes, dark pixels set. */
  private fun raster(bmp: Bitmap): ByteArray {
    val w = bmp.width
    val h = bmp.height
    val rowBytes = (w + 7) / 8
    val out = ByteArrayOutputStream(8 + rowBytes * h)
    out.write(byteArrayOf(0x1d, 0x76, 0x30, 0x00, (rowBytes and 0xff).toByte(), (rowBytes shr 8).toByte(), (h and 0xff).toByte(), (h shr 8).toByte()))
    val pixels = IntArray(w)
    val row = ByteArray(rowBytes)
    for (y in 0 until h) {
      bmp.getPixels(pixels, 0, w, 0, y, w, 1)
      row.fill(0)
      for (x in 0 until w) {
        val p = pixels[x]
        val lum = (Color.red(p) * 299 + Color.green(p) * 587 + Color.blue(p) * 114) / 1000
        if (lum < 128) row[x shr 3] = (row[x shr 3].toInt() or (0x80 ushr (x and 7))).toByte()
      }
      out.write(row)
    }
    bmp.recycle()
    return out.toByteArray()
  }
}
