# Branche ReUpdater dans le projet Android généré par « tauri android init ».
import re, glob, os, sys
root = 'src-tauri/gen/android/app/src/main'
ma = [p for p in glob.glob(root + '/java/**/MainActivity.kt', recursive=True)][0]
src = open(ma).read()
pkg = re.search(r'^package\s+([\w.]+)', src, re.M).group(1)
here = os.path.dirname(os.path.abspath(__file__))
open(os.path.join(os.path.dirname(ma), 'ReUpdater.kt'), 'w').write(open(here + '/Updater.kt').read().replace('__PKG__', pkg))
body = '''
  private var reUpd: ReUpdater? = null
  override fun onWebViewCreate(webView: android.webkit.WebView) {
    super.onWebViewCreate(webView)
    reUpd = ReUpdater(this, webView); webView.addJavascriptInterface(reUpd!!, "ReUpdater")
  }
  override fun onResume() { super.onResume(); reUpd?.resume() }
'''
m = re.search(r'class\s+MainActivity\s*:\s*TauriActivity\(\)\s*(\{)?', src)
if m.group(1): src = src[:m.end()] + body + src[m.end():]
else: src = src[:m.end()] + ' {' + body + '}\n' + src[m.end():]
open(ma, 'w').write(src)
os.makedirs(root + '/res/xml', exist_ok=True)
open(root + '/res/xml/upd_paths.xml', 'w').write(open(here + '/upd_paths.xml').read())
mf = root + '/AndroidManifest.xml'; x = open(mf).read()
if 'REQUEST_INSTALL_PACKAGES' not in x:
  x = x.replace('<application', '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application', 1)
prov = '<provider android:name="' + pkg + '.UpdProvider" android:authorities="${applicationId}.updprovider" android:exported="false" android:grantUriPermissions="true"><meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/upd_paths" /></provider>'
x = x.replace('</application>', '    ' + prov + '\n    </application>', 1)
open(mf, 'w').write(x)
print('ReUpdater branché dans', ma, 'package', pkg); print(src)
