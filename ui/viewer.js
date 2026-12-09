import { $, esc, toast, isTauri } from './kit.js';
import { Sound } from './sound.js';
const extOf = n => ((n || '').split('.').pop() || '').toLowerCase();
export async function saveToDevice(b, name) {
  const T = window.__TAURI__;
  if (T?.core) {
    const path = await T.core.invoke('save_file', new Uint8Array(await b.arrayBuffer()), { headers: { 'x-name': encodeURIComponent(name || 'fichier') } });
    return path;
  }
  const u = URL.createObjectURL(b); Object.assign(document.createElement('a'), { href: u, download: name || 'fichier' }).click(); setTimeout(() => URL.revokeObjectURL(u), 60000); return null;
}
async function openWithOtherApp(b, name) {
  try { const p = await saveToDevice(b, name); if (p) { try { await window.__TAURI__.core.invoke('open_path', { path: p }); } catch { toast('Enregistré dans ' + p); } } }
  catch (er) { toast('Impossible : ' + (er.message || er)); }
}
let pdfjsP = null;
const loadPdfjs = () => pdfjsP ||= import('./vendor/pdf.min.js').then(m => { m.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', location.href).href; return m; });
let jszipP = null;
const loadZip = () => jszipP ||= new Promise((ok, ko) => { if (window.JSZip) return ok(window.JSZip); const sc = Object.assign(document.createElement('script'), { src: './vendor/jszip.min.js' }); sc.onload = () => ok(window.JSZip); sc.onerror = () => ko(new Error('lecteur Word absent')); document.head.appendChild(sc); });
export function openViewer(b, name) {
  name = name || 'fichier'; const ext = extOf(name), type = b.type || '';
  const kind = /pdf/.test(type) || ext === 'pdf' ? 'pdf' : /^image\//.test(type) || /^(png|jpe?g|gif|webp|bmp|svg)$/.test(ext) ? 'img' : /^text\//.test(type) || /^(txt|md|csv|json|html?|xml|log)$/.test(ext) ? 'txt' : ext === 'docx' ? 'docx' : 'other';
  let v = $('#viewer'); if (v) v.remove();
  v = document.createElement('div'); v.id = 'viewer';
  v.innerHTML = `<div class="vbar"><button class="btn ghost sm" data-vx>✕</button><b class="vname">${esc(name)}</b><div class="grow"></div>${kind === 'pdf' || kind === 'img' ? '<button class="btn ghost sm" data-vz="-1">−</button><button class="btn ghost sm" data-vz="1">＋</button>' : ''}<button class="btn ghost sm" data-vsave title="Enregistrer sur l'appareil">⬇</button>${isTauri() ? '<button class="btn ghost sm" data-vopen title="Ouvrir avec une autre app">↗</button>' : ''}</div><div class="vbody"><div class="vpages"><div class="sub" style="text-align:center;padding:30px">Chargement…</div></div></div>`;
  document.body.appendChild(v); Sound.play('open');
  const pages = $('.vpages', v); let zoom = 1;
  const applyZoom = () => { pages.style.width = (zoom * 100) + '%'; };
  v.addEventListener('click', async e => {
    if (e.target.closest('[data-vx]')) { v.remove(); Sound.play('back'); }
    const z = e.target.closest('[data-vz]'); if (z) { zoom = Math.max(1, Math.min(4, zoom * (z.dataset.vz === '1' ? 1.35 : 1 / 1.35))); applyZoom(); }
    if (e.target.closest('[data-vsave]')) { try { const p = await saveToDevice(b, name); toast(p ? '✓ Enregistré : ' + p : '✓ Téléchargé'); } catch (er) { toast('Impossible : ' + (er.message || er)); } }
    if (e.target.closest('[data-vopen]')) openWithOtherApp(b, name);
  });
  const fail = msg => { pages.innerHTML = `<div class="vmsg"><big>📄</big><p>${esc(msg)}</p><button class="btn" data-vsave>⬇ Enregistrer sur l'appareil</button>${isTauri() ? '<br><br><button class="btn ghost" data-vopen>↗ Ouvrir avec une autre app</button>' : ''}</div>`; };
  (async () => {
    try {
      if (kind === 'img') { const u = URL.createObjectURL(b); pages.innerHTML = `<img class="vimg" src="${u}" alt="">`; return; }
      if (kind === 'txt') { pages.innerHTML = `<pre class="vtxt">${esc(await b.text())}</pre>`; return; }
      if (kind === 'docx') {
        const Z = await loadZip(), zip = await Z.loadAsync(await b.arrayBuffer()), xml = await zip.file('word/document.xml')?.async('string'); if (!xml) throw new Error('Document Word illisible');
        const doc = new DOMParser().parseFromString(xml, 'application/xml'), W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
        const paras = [...doc.getElementsByTagNameNS(W, 'p')].map(p => { const st = p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') || '', t = [...p.getElementsByTagNameNS(W, 't')].map(x => x.textContent).join(''); return /^(Heading|Titre|Title)/i.test(st) ? `<h3>${esc(t)}</h3>` : t ? `<p>${esc(t)}</p>` : '<br>'; });
        pages.innerHTML = `<div class="vdoc">${paras.join('')}</div>`; return;
      }
      if (kind === 'pdf') {
        const pdfjs = await loadPdfjs(), base = new URL('./vendor/', location.href).href;
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(await b.arrayBuffer()), standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/', isEvalSupported: false }).promise;
        pages.innerHTML = ''; const W0 = Math.min(1400, $('.vbody', v).clientWidth - 16) * (window.devicePixelRatio || 1) * 1.5;
        const io = new IntersectionObserver(es => es.forEach(async en => { if (!en.isIntersecting || en.target.dataset.done) return; en.target.dataset.done = 1; const pg = await pdf.getPage(+en.target.dataset.p), vp0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: W0 / vp0.width }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; en.target.appendChild(c); await pg.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise; }), { root: $('.vbody', v), rootMargin: '600px' });
        for (let i = 1; i <= pdf.numPages; i++) { const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 1 }), d = document.createElement('div'); d.className = 'vpage'; d.dataset.p = i; d.style.aspectRatio = vp.width + ' / ' + vp.height; pages.appendChild(d); io.observe(d); }
        return;
      }
      fail("Ce type de fichier ne peut pas s'afficher dans l'app.");
    } catch (er) { console.warn(er); fail('Aperçu impossible (' + (er.message || er) + ').'); }
  })();
}
