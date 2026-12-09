// Ajouté par le build (GitHub Actions) : télécharge la mise à jour dans l'app puis ouvre l'installateur d'Android.
package __PKG__

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.webkit.JavascriptInterface
import android.webkit.WebView
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class UpdProvider : androidx.core.content.FileProvider()

class ReUpdater(private val act: Activity, private val web: WebView) {
  companion object { var pending: File? = null }
  private fun js(s: String) = act.runOnUiThread { web.evaluateJavascript(s, null) }

  @JavascriptInterface
  fun install(url: String) {
    if (!url.startsWith("https://github.com/")) return
    Thread {
      try {
        val dir = File(act.cacheDir, "upd"); dir.mkdirs(); val f = File(dir, "re-uuind-" + Integer.toHexString(url.hashCode()) + ".apk")
        if (f.exists() && f.length() > 1_000_000) { js("window.__updProgress&&window.__updProgress(100)"); act.runOnUiThread { launchInstall(act, f) }; return@Thread }
        dir.listFiles()?.forEach { it.delete() }
        var u = URL(url); var c: HttpURLConnection; var hops = 0
        while (true) {
          c = u.openConnection() as HttpURLConnection
          c.instanceFollowRedirects = false; c.connectTimeout = 20000; c.readTimeout = 60000
          val code = c.responseCode
          if (code in 300..399 && hops++ < 8) { u = URL(u, c.getHeaderField("Location")); c.disconnect(); continue }
          if (code != 200) throw Exception("HTTP $code")
          break
        }
        val total = c.contentLengthLong; var done = 0L; var last = -1
        c.inputStream.use { i -> f.outputStream().use { o ->
          val b = ByteArray(65536)
          while (true) { val n = i.read(b); if (n <= 0) break; o.write(b, 0, n); done += n
            val p = if (total > 0) (done * 100 / total).toInt() else -1
            if (p != last && (p % 2 == 0 || p == 100)) { last = p; js("window.__updProgress&&window.__updProgress($p)") } }
        } }
        js("window.__updProgress&&window.__updProgress(100)")
        act.runOnUiThread { launchInstall(act, f) }
      } catch (e: Exception) {
        js("window.__updError&&window.__updError(" + org.json.JSONObject.quote(e.message ?: "erreur") + ")")
      }
    }.start()
  }

  fun launchInstall(a: Activity, f: File) {
    if (Build.VERSION.SDK_INT >= 26 && !a.packageManager.canRequestPackageInstalls()) {
      pending = f; js("window.__updNeedPerm&&window.__updNeedPerm()")
      a.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.packageName)))
      return
    }
    pending = null
    val uri = androidx.core.content.FileProvider.getUriForFile(a, a.packageName + ".updprovider", f)
    a.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  fun resume() { val f = pending ?: return; if (Build.VERSION.SDK_INT < 26 || act.packageManager.canRequestPackageInstalls()) launchInstall(act, f) }
}
