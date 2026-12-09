// Petits outils partagés par toutes les pages
import { get, saveNow, iso, parse } from './store.js';
import { Sound } from './sound.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
export const DAYS_L = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const fmtDate = s => { const d = parse(s); return `${DAYS_L[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const hhmm = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const timeAgo = t => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `il y a ${Math.max(m, 1)} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };
export const hashStr = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
export const fmtSize = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' Mo' : Math.max(1, Math.round(n / 1e3)) + ' Ko';
export const isTauri = () => !!window.__TAURI__?.core;
export const scopeLabel = g => !g || g.includes('*') ? 'toute la classe' : g.join(' + ');
// couleur stable par matière (« R1.12 … - TP B2 » -> même couleur pour tous les TP/TD de la matière)
export const subjectColor = t => { const base = String(t || '').replace(/\s*-\s*(TP|TD|CM|TPA|TPB)\b.*$/i, '').replace(/\s+(TP|TD|CM)\s*[A-Z]?\d*$/i, '').trim(); let h = 0; for (const c of base) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 58% 48%)`; };

// état d'interface partagé + crochets posés par app.js
export const ui = { tab: 'today', weekOff: 0, selDay: (new Date().getDay() + 6) % 7, cat: 'all', msgTab: 'chat', conv: null, ann: [], annSeen: 0, cfeed: { notes: [], polls: [] }, friends: [], classUps: [] };
export const ctx = { render() {}, go() {}, eventForm() {}, renderTabs() {} };

let toastT;
export function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
export const modalEl = $('#modal'), sheet = $('#sheet');
export function openModal(html, mount, { dismiss = true } = {}) {
  sheet.onchange = sheet.oninput = sheet.onclick = null; sheet.innerHTML = html; modalEl.classList.add('on'); modalEl.dataset.dismiss = dismiss ? '1' : ''; sheet.scrollTop = 0;
  Sound.play('open'); if (mount) mount(sheet);
}
export function closeModal() { if (modalEl.classList.contains('on')) { modalEl.classList.remove('on'); Sound.play('back'); } }
modalEl.addEventListener('pointerdown', e => { if (e.target === modalEl && modalEl.dataset.dismiss) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
document.addEventListener('click', e => { if (e.target.closest('button,.li,.opt')) Sound.play('tap'); }, true);
export const isOpen = () => modalEl.classList.contains('on');

export function pickSheet(title, opts, cur, onPick, sub = '') {
  openModal(`<h2>${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}<br>${opts.map(([k, l, d]) => `<button class="opt ${cur === k ? 'on' : ''}" data-pk="${esc(k)}"><span><b>${l}</b>${d ? `<small>${d}</small>` : ''}</span></button>`).join('')}<button class="btn ghost block" id="pk-x">Annuler</button>`, sh => {
    $$('[data-pk]', sh).forEach(b => b.onclick = () => { closeModal(); onPick(b.dataset.pk); });
    $('#pk-x', sh).onclick = closeModal;
  });
}
export function confirmSheet(msg, label, fn, sub = '') {
  openModal(`<h2>${msg}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}<br><div class="row"><button class="btn danger" id="cf-ok">${label}</button><button class="btn ghost" id="cf-no">Annuler</button></div>`, sh => { $('#cf-no', sh).onclick = closeModal; $('#cf-ok', sh).onclick = () => { closeModal(); fn(); }; });
}
export function notify(title, body) {
  const T = window.__TAURI__;
  if (get().settings.notifs) { try { if (T?.notification) T.notification.sendNotification({ title, body }); else if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body }); } catch { /* ignore */ } }
  Sound.play('success'); toast(`🔔 ${title} — ${body}`);
}
export async function openExternal(url) {
  const T = window.__TAURI__;
  try { if (T?.core?.invoke) { await T.core.invoke('open_original', { uri: url, appName: null }); return true; } } catch { /* */ }
  try { if (T?.opener?.openUrl) { await T.opener.openUrl(url); return true; } } catch { /* */ }
  const w = window.open(url, '_blank'); if (!w) location.href = url; return true;
}
export function fileToDataUrl(file, max = 1080, q = 0.74, square = false, cap = 330000) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      let w = img.width, h = img.height, sx = 0, sy = 0, sw = w, sh = h;
      if (square) { const m = Math.min(w, h); sx = (w - m) / 2; sy = (h - m) / 2; sw = sh = m; w = h = Math.min(max, m); }
      else { const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k); }
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      let out = c.toDataURL('image/jpeg', q), qq = q; while (out.length > cap && qq > 0.3) { qq -= 0.1; out = c.toDataURL('image/jpeg', qq); }
      URL.revokeObjectURL(u); out.length > cap ? rej(new Error('Image trop lourde')) : res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Image illisible')); }; img.src = u;
  });
}
export const pickImages = multiple => new Promise(r => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple }); i.onchange = () => r([...i.files]); i.click(); });
export const avatarHTML = (u, cls = '') => `<div class="av ${cls}">${u?.avatar ? `<img src="${u.avatar}" alt="">` : esc(u?.emoji || (u?.handle || '?')[0].toUpperCase())}</div>`;

// roue des heures (comme sur iPhone) pour les champs « heure »
const TW_H = [...Array(24)].map((_, i) => String(i).padStart(2, '0')), TW_M = [...Array(12)].map((_, i) => String(i * 5).padStart(2, '0')), TW_IH = 40;
function timeWheel(inp) {
  if (inp.dataset.tw) return; inp.dataset.tw = '1'; inp.style.display = 'none';
  const w = document.createElement('div'); w.className = 'tw';
  w.innerHTML = `<div class="twc">${TW_H.map(x => `<div>${x}</div>`).join('')}</div><b>:</b><div class="twc">${TW_M.map(x => `<div>${x}</div>`).join('')}</div>`; inp.after(w);
  const [ch, cm] = w.querySelectorAll('.twc'), idx = c => Math.max(0, Math.min(c.children.length - 1, Math.round(c.scrollTop / TW_IH)));
  const paint = () => [ch, cm].forEach(c => { const i = idx(c); [...c.children].forEach((d, j) => d.classList.toggle('on', j === i)); });
  const place = () => { const [h, m] = (inp.value || '08:00').split(':').map(Number); ch.scrollTop = (h || 0) * TW_IH; cm.scrollTop = (Math.round((m || 0) / 5) % 12) * TW_IH; paint(); };
  let t; const settle = () => { paint(); clearTimeout(t); t = setTimeout(() => { const v = TW_H[idx(ch)] + ':' + TW_M[idx(cm)]; if (inp.value !== v) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); } }, 140); };
  ch.addEventListener('scroll', settle, { passive: true }); cm.addEventListener('scroll', settle, { passive: true });
  [ch, cm].forEach(c => c.addEventListener('click', e => { const i = [...c.children].indexOf(e.target); if (i >= 0) c.scrollTo({ top: i * TW_IH, behavior: 'smooth' }); }));
  requestAnimationFrame(place);
}
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.matches?.('input[type=time]')) timeWheel(n); n.querySelectorAll?.('input[type=time]').forEach(timeWheel); }))).observe(document.body, { childList: true, subtree: true });
export { get, saveNow, iso };
