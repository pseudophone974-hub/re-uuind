// Comptes, synchro entre appareils, fichiers cloud (≤ 25 Mo), recherche de mises à jour.
import { api, online } from './api.js';
import { get, save, saveNow, putBlob, getBlob, setOnChange } from './store.js';
import { CONFIG } from './config.js';

const CH = 524288;
export async function derivePw(handle, password) { // PBKDF2 sur l'appareil : le serveur ne reçoit jamais le vrai mot de passe
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('re-uuind:' + handle), iterations: 150000 }, k, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const CLOUD_MAX = 25 * 1024 * 1024;
export async function uploadFile(blob, { name, kind = 'msg', id = crypto.randomUUID(), onProgress } = {}) {
  const r = await api.fileInit({ id, name: name || blob.name || 'fichier', size: blob.size, mime: blob.type || '', kind });
  const n = r.n ?? Math.ceil(blob.size / CH);
  for (let i = 0; i < n; i++) { await api.fileChunk(id, i, b64(await blob.slice(i * CH, (i + 1) * CH).arrayBuffer())); onProgress && onProgress((i + 1) / n); }
  return id;
}
export async function downloadFile(id, onProgress) {
  const meta = await api.fileMeta(id), parts = [];
  for (let i = 0; i < meta.n; i++) { const r = await api.fileChunkGet(id, i); parts.push(unb64(r.d)); onProgress && onProgress((i + 1) / meta.n); }
  return { blob: new Blob(parts, { type: meta.mime || '' }), meta };
}
// Retrouve le contenu d'un document/une note : en local sinon dans le cloud (synchro)
export async function ensureBlob(item) {
  let b = await getBlob(item.id); if (b) return b;
  if (!item.cloud || !online()) return null;
  const { blob } = await downloadFile(item.cloud); await putBlob(item.id, blob); return blob;
}

export const Sync = {
  busy: false, timer: 0, onApply: null, status: 'idle', error: '',
  snapshot() { const s = get(), p = { ...s.profile }; delete p.token; delete p.pwk; return JSON.stringify({ rev: s.rev, profile: p, events: s.events, notes: s.notes, docs: s.docs, sport: s.sport, classes: s.classes, settings: { shareProf: s.settings.shareProf, sharePerso: s.settings.sharePerso } }); },
  async pushBlobs() {
    const s = get();
    for (const it of [...s.docs, ...s.notes.filter(n => n.blob)]) {
      if (it.cloud || it.big) continue; const b = await getBlob(it.id); if (!b) continue;
      if (b.size > CLOUD_MAX) { it.big = true; continue; }
      it.cloud = await uploadFile(b, { name: it.name || it.blobName, kind: 'doc' });
    }
  },
  apply(raw) {
    const s = get(), d = JSON.parse(raw), keep = { token: s.profile.token, pwk: s.profile.pwk, handle: s.profile.handle };
    s.profile = { ...s.profile, ...d.profile, ...keep, onboarded: true }; s.events = d.events || []; s.notes = d.notes || []; s.docs = d.docs || []; s.sport = { ...s.sport, ...d.sport }; if (d.classes) s.classes = d.classes;
    if (d.settings) Object.assign(s.settings, d.settings); s.rev = d.rev || Date.now(); saveNow();
    if (this.onApply) this.onApply();
  },
  async tick() {
    const s = get(); if (this.busy || !online() || !s.profile.token || document.hidden) return; this.busy = true; this.status = 'sync';
    try {
      const meta = await api.syncGet(true);
      if (meta.t && meta.t !== s.syncT) {
        const r = await api.syncGet(); const rr = JSON.parse(r.data || '{}').rev || 0;
        if (rr > s.rev || !s.profile.onboarded) { this.apply(r.data); s.syncT = r.t; s.pushedRev = s.rev; saveNow(); }
        else { await this.push(); }
      } else if (s.rev > s.pushedRev) await this.push();
      this.status = 'ok'; this.error = '';
    } catch (e) { this.status = 'err'; this.error = e.message; } finally { this.busy = false; }
  },
  async push() { const s = get(); await this.pushBlobs(); const r = await api.syncPut(this.snapshot()); s.syncT = r.t; s.pushedRev = s.rev; saveNow(); },
  start() { setOnChange(() => { clearTimeout(this.timer); this.timer = setTimeout(() => this.tick(), 4000); }); setInterval(() => this.tick(), 30000); document.addEventListener('visibilitychange', () => !document.hidden && this.tick()); this.tick(); },
};

// ---- mises à jour (GitHub Releases) ----
const cmpV = (a, b) => { const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1; return 0; };
export async function checkUpdate() {
  const repo = get().settings.repo || CONFIG.REPO; if (!repo) throw new Error("Dépôt des mises à jour non configuré");
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json' } });
  if (r.status === 404) return { current: CONFIG.VERSION, latest: CONFIG.VERSION, newer: false, none: true };
  if (!r.ok) throw new Error('GitHub injoignable (' + r.status + ')');
  const j = await r.json(), android = /android/i.test(navigator.userAgent), assets = j.assets || [];
  const pick = android ? assets.find(a => /\.apk$/i.test(a.name)) : assets.find(a => /(setup|x64).*\.exe$/i.test(a.name)) || assets.find(a => /\.exe$/i.test(a.name)) || assets.find(a => /\.msi$/i.test(a.name));
  return { current: CONFIG.VERSION, latest: j.tag_name, newer: cmpV(j.tag_name, CONFIG.VERSION) > 0, url: pick?.browser_download_url || j.html_url, name: pick?.name, notes: (j.body || '').slice(0, 400) };
}
export { CONFIG };
