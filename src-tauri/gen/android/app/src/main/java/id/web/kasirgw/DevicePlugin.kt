package id.web.kasirgw

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothManager
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.util.Base64
import android.view.WindowManager
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

@InvokeArg
class PrintArgs {
  lateinit var address: String
  lateinit var data: String
}

@InvokeArg
class ShareArgs {
  lateinit var text: String
}

@InvokeArg
class ShareImageArgs {
  lateinit var data: String
}

@InvokeArg
class BarsArgs {
  var dark: Boolean = false
  var color: String = "#faf7ef"
}

@InvokeArg
class AwakeArgs {
  var on: Boolean = false
}

@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.BLUETOOTH_CONNECT], alias = "bluetooth")])
class DevicePlugin(private val activity: Activity) : Plugin(activity) {
  // Satu antrean: dua struk tidak pernah tercetak bertumpuk.
  private val queue = Executors.newSingleThreadExecutor()
  private val serialPort = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

  private fun adapter() = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager?)?.adapter

  private fun allowed() =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S || getPermissionState("bluetooth") == PermissionState.GRANTED

  @Command
  fun listPrinters(invoke: Invoke) {
    if (allowed()) sendDevices(invoke) else requestPermissionForAlias("bluetooth", invoke, "afterPermission")
  }

  @PermissionCallback
  fun afterPermission(invoke: Invoke) {
    if (allowed()) sendDevices(invoke)
    else invoke.reject("Izin Perangkat di sekitar belum diberikan. Aktifkan lewat pengaturan HP")
  }

  @SuppressLint("MissingPermission")
  private fun sendDevices(invoke: Invoke) {
    val bt = adapter() ?: return invoke.reject("Perangkat ini tidak punya Bluetooth")
    if (!bt.isEnabled) return invoke.reject("Bluetooth mati. Nyalakan dulu, lalu coba lagi")
    val list = JSArray()
    for (d in bt.bondedDevices) {
      list.put(JSObject().apply {
        put("name", d.name ?: d.address)
        put("address", d.address)
      })
    }
    invoke.resolve(JSObject().apply { put("devices", list) })
  }

  @SuppressLint("MissingPermission")
  @Command
  fun print(invoke: Invoke) {
    val args = invoke.parseArgs(PrintArgs::class.java)
    if (!allowed()) return invoke.reject("Izin Bluetooth dicabut. Pilih ulang printer di Pengaturan")
    val bt = adapter()
    if (bt == null || !bt.isEnabled) return invoke.reject("Bluetooth mati. Nyalakan dulu, lalu coba lagi")
    queue.execute {
      try {
        val bytes = Base64.decode(args.data, Base64.DEFAULT)
        bt.getRemoteDevice(args.address).createRfcommSocketToServiceRecord(serialPort).use { socket ->
          socket.connect()
          // Memori printer kecil, jadi dikirim sedikit demi sedikit.
          for (start in bytes.indices step 256) {
            socket.outputStream.write(bytes, start, minOf(256, bytes.size - start))
            Thread.sleep(15)
          }
          socket.outputStream.flush()
          // Sambungan yang ditutup terlalu cepat memotong akhir struk.
          Thread.sleep(600)
        }
        invoke.resolve()
      } catch (e: Exception) {
        invoke.reject("Printer tidak menjawab. Pastikan menyala dan dekat")
      }
    }
  }

  @Command
  fun share(invoke: Invoke) {
    val args = invoke.parseArgs(ShareArgs::class.java)
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, args.text)
    activity.startActivity(Intent.createChooser(send, "Bagikan struk"))
    invoke.resolve()
  }

  @Command
  fun shareImage(invoke: Invoke) {
    val args = invoke.parseArgs(ShareImageArgs::class.java)
    try {
      val dir = File(activity.cacheDir, "struk").apply { mkdirs() }
      // Struk baru mungkin masih dibaca aplikasi tujuan, jadi hanya yang lama dihapus.
      val yesterday = System.currentTimeMillis() - 86_400_000
      dir.listFiles()?.filter { it.lastModified() < yesterday }?.forEach { it.delete() }
      val file = File(dir, "struk-${System.currentTimeMillis()}.png")
      file.writeBytes(Base64.decode(args.data, Base64.DEFAULT))
      val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
      val send = Intent(Intent.ACTION_SEND).setType("image/png")
        .putExtra(Intent.EXTRA_STREAM, uri)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      send.clipData = ClipData.newRawUri("Struk", uri)
      activity.startActivity(Intent.createChooser(send, "Bagikan struk"))
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject("Gambar struk tidak bisa dibagikan. Periksa ruang penyimpanan HP")
    }
  }

  @Command
  fun setBars(invoke: Invoke) {
    val args = invoke.parseArgs(BarsArgs::class.java)
    val dark = args.dark
    activity.runOnUiThread {
      val w = activity.window
      w.setBackgroundDrawable(ColorDrawable(Color.parseColor(args.color)))
      WindowCompat.getInsetsController(w, w.decorView).apply {
        isAppearanceLightStatusBars = !dark
        isAppearanceLightNavigationBars = !dark
      }
      invoke.resolve()
    }
  }

  @Command
  fun keepAwake(invoke: Invoke) {
    val on = invoke.parseArgs(AwakeArgs::class.java).on
    activity.runOnUiThread {
      val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
      if (on) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
      invoke.resolve()
    }
  }

  @Command
  fun toBackground(invoke: Invoke) {
    activity.moveTaskToBack(true)
    invoke.resolve()
  }
}
