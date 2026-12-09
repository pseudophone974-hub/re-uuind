// Mises à jour (Windows, Android, web) et installation sur l'écran d'accueil
import { get, saveNow } from './store.js';
import { checkUpdate, CONFIG } from './cloud.js';
import { $, $$, esc, toast, openModal, closeModal, modalEl, isTauri, openExternal } from './kit.js';

export let updInfo = null;
export async function doUpdateCheck(silent) {
  const r = $('#upd-res'), repoIn = $('#upd-repo'); if (repoIn) { get().settings.repo = repoIn.value.trim(); saveNow(); }
  if (r) r.textContent = 'Recherche…';
  try {
    updInfo = await checkUpdate();
    if (updInfo.none) { if (r) r.textContent = "Aucune version publiée pour l'instant."; return; }
    if (updInfo.newer) { if (r) r.innerHTML = `⬆ <b>Version ${esc(updInfo.latest)}</b> disponible.<br><button class="btn sm" id="upd-dl" style="margin-top:8px">⬇ Installer</button>`; if (!silent || updLater !== updInfo.latest) { if (!$('#modal.on') && get().profile.onboarded) updateSheet(updInfo); } }
    else if (r) r.textContent = '✓ Tu as la dernière version.';
  } catch (er) { if (r) r.textContent = er.message; }
}

// ---------- roue des heures (comme sur iPhone) ----------
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
export function installSheet() {
  if (modalEl.classList.contains('on')) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  get().settings.installAsked = Date.now(); saveNow();
  openModal(`<h2>📲 Ajouter à l'écran d'accueil</h2><p class="sub">Pour l'ouvrir comme une vraie app, en plein écran, avec son icône.</p>${ios ? '<ol class="steps"><li>Touche le bouton <b>Partager</b> ⬆️ en bas de Safari.</li><li>Choisis <b>Sur l\'écran d\'accueil</b>.</li><li>Touche <b>Ajouter</b>.</li></ol>' : deferredInstall ? '' : '<ol class="steps"><li>Ouvre le menu ⋮ du navigateur.</li><li>Choisis <b>Installer l\'application</b> ou <b>Ajouter à l\'écran d\'accueil</b>.</li></ol>'}<div class="row" style="margin-top:12px"><button class="btn" id="in-go">${deferredInstall ? '📲 Installer' : 'Compris'}</button><button class="btn ghost" id="in-no">Plus tard</button></div>`, sh => {
    $('#in-no', sh).onclick = closeModal;
    $('#in-go', sh).onclick = async () => { if (deferredInstall) { deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch { /* */ } deferredInstall = null; } closeModal(); };
  });
}
export function updateSheet(u) {
  const android = /android/i.test(navigator.userAgent), win = !android && isTauri() && /windows/i.test(navigator.userAgent), native = android && window.ReUpdater;
  let started = false;
  openModal(`<h2>⬆️ Mise à jour ${esc(u.latest)}</h2><p class="sub">Tu as la version ${esc(u.current)}. Tes données sont gardées.</p>${u.notes ? `<p style="margin:8px 0;white-space:pre-wrap">${esc(u.notes.slice(0, 300))}</p>` : ''}
  <div class="updbar"><i id="up-bar"></i></div><p class="sub" id="up-st">${native ? 'Téléchargement dans l\'app, puis Android te demande juste de toucher « Mettre à jour ».' : win ? 'L\'app se ferme, s\'installe toute seule puis se rouvre (environ 20 secondes).' : android ? 'Touche Installer, puis ouvre re-uuind-android.apk une fois téléchargé.' : ''}</p>
  <div class="row" style="margin-top:12px"><button class="btn" id="up-go">⬇ Installer maintenant</button><button class="btn ghost" id="up-no">Plus tard</button></div>`, sh => {
    const st = $('#up-st', sh), bar = $('#up-bar', sh), go = $('#up-go', sh);
    $('#up-no', sh).onclick = () => { clearTimeout(auto); updLater = u.latest; closeModal(); };
    const run = async () => {
      if (started) return; started = true; clearTimeout(auto); go.disabled = true;
      if (native) {
        window.__updProgress = p => { if (p >= 0) { bar.style.width = p + '%'; st.textContent = `Téléchargement… ${p} %`; } if (p >= 100) st.textContent = '✓ Téléchargé : touche « Mettre à jour » dans la fenêtre d\'Android.'; };
        window.__updNeedPerm = () => { st.innerHTML = 'Android demande une autorisation (une seule fois) : active <b>« Autoriser cette source »</b> puis reviens dans l\'app.'; };
        window.__updError = m => { started = false; go.disabled = false; st.textContent = 'Échec du téléchargement (' + m + '). Réessaie ou vérifie ta connexion.'; };
        st.textContent = 'Téléchargement…'; window.ReUpdater.install(u.url); return;
      }
      if (win) { try { st.textContent = '⏳ Téléchargement et installation… l\'app va redémarrer.'; bar.style.width = '60%'; await window.__TAURI__.core.invoke('install_update', { url: u.url }); return; } catch (er) { st.textContent = 'Installation auto impossible (' + er + '), téléchargement manuel…'; } }
      openExternal(u.url); started = false; go.disabled = false;
    };
    go.onclick = run;
    // automatique : démarre tout seul après 4 s (sauf si on touche « Plus tard »)
    const auto = (native || win) ? setTimeout(run, 4000) : 0;
    if (auto) st.textContent += ' Démarrage automatique dans 4 s…';
  });
}
let updLater = '';

export function initPlatform() {
  if (isTauri() && (CONFIG.REPO || get().settings.repo)) { setTimeout(() => doUpdateCheck(true), 4000); setInterval(() => { if (!document.hidden) doUpdateCheck(true); }, 3 * 3600e3); }
  if (!isTauri() && 'serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    const webUpd = async () => {
      try {
        const t = await fetch('config.js?' + Date.now(), { cache: 'no-store' }).then(r => r.text()), v = (t.match(/VERSION: '([^']+)'/) || [])[1];
        if (!v || v === CONFIG.VERSION || sessionStorage.getItem('re-uuind:reloaded') === v) return;
        if (document.activeElement?.matches?.('textarea,input') || modalEl.classList.contains('on')) return;
        sessionStorage.setItem('re-uuind:reloaded', v); toast('⬆️ Mise à jour ' + v + '…');
        try { await (await navigator.serviceWorker.getRegistration())?.update(); } catch { /* */ }
        setTimeout(() => location.reload(), 1200);
      } catch { /* hors ligne */ }
    };
    setTimeout(webUpd, 3000); setInterval(webUpd, 10 * 60e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) webUpd(); });
    if (!(matchMedia('(display-mode: standalone)').matches || navigator.standalone) && get().profile.onboarded && Date.now() - (get().settings.installAsked || 0) > 7 * 864e5) setTimeout(installSheet, 5000);
  }
}
