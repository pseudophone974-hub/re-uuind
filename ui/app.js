import * as S from './store.js';
import { get, save, saveNow, uid, iso, parse, addDays, mondayOf, occursOn } from './store.js';
import { api, online, DEFAULT_AVG } from './api.js';
import { derivePw, uploadFile, downloadFile, ensureBlob, Sync, checkUpdate, CONFIG, CLOUD_MAX } from './cloud.js';
import { makeP2P } from './p2p.js';
import { Sound } from './sound.js';
import { CubeStage } from './cube3d.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const DAYS_L = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const fmtDate = s => { const d = parse(s); return `${DAYS_L[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const I = {
  sched: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
  notes: '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z"/><path d="M9 11h6M9 15h4"/></svg>',
  social: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 5.5a3.2 3.2 0 0 1 0 6M18 14.8c2 .6 3.2 2.2 3.5 5"/></svg>',
  sport: '<svg viewBox="0 0 24 24"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M4 11l8-6.5 8 6.5v8.5H4z"/><path d="M10 20v-5.5h4V20"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg>',
};
const TABS = [['sched', 'Agenda'], ['notes', 'Notes'], ['social', 'Social'], ['sport', 'Sport'], ['settings', 'Réglages']];
const ui = { selMode: false, sel: new Set(), homeFocus: 'sched', postImgs: [], tab: 'sched', cat: 'all', nFilt: 'all', weekOff: 0, selDay: (new Date().getDay() + 6) % 7, nMode: 'note', sTab: 'feed', polls: [], quickDate: null, cutAvg: null, classUps: [], cfeed: null, fCat: 'all' };

// ---------- utilitaires UI ----------
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add('android');
const modalEl = $('#modal'), sheet = $('#sheet');
function openModal(html, mount, { dismiss = true } = {}) {
  sheet.onchange = sheet.oninput = sheet.onclick = null; sheet.innerHTML = html; modalEl.classList.add('on'); modalEl.dataset.dismiss = dismiss ? '1' : '';
  Sound.play('open'); if (mount) mount(sheet);
}
function closeModal() { if (modalEl.classList.contains('on')) { modalEl.classList.remove('on'); Sound.play('back'); } }
modalEl.addEventListener('pointerdown', e => { if (e.target === modalEl && modalEl.dataset.dismiss) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closeEditor(); } });
document.addEventListener('click', e => { if (e.target.closest('button,.pill,.ico,.card,.dchip,.story,.opt')) Sound.play('tap'); }, true);

function notify(title, body) {
  const T = window.__TAURI__;
  if (get().settings.notifs) {
    try { if (T?.notification) { T.notification.sendNotification({ title, body }); } else if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body }); } catch { /* ignore */ }
  }
  Sound.play('success'); toast(`🔔 ${title} — ${body}`);
}

// ---------- shell ----------
const TINT = { sched: [0.75, 0.43, 0.82], notes: [0.96, 0.65, 0.31], social: [0.31, 0.73, 0.82], sport: [0.35, 0.8, 0.5], settings: [0.49, 0.57, 0.86], home: [0.92, 0.92, 1] };
const ICONS = Object.fromEntries(Object.keys(I).map(k => [k, I[k].replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ')]));
const RAD = Math.PI / 180;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Animation d'ouverture : écrasement, petit saut, tour complet sur lui-même, puis zoom vers l'écran
const eo = t => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
function launchFx(L) { // 0.34 s : on écrase la guimauve, elle rebondit un peu, puis s'efface
  if (L <= 0) return { s: 1, dy: 0, spin: 0, a: 1, sq: [1, 1], glow: 0 };
  const a1 = Math.min(1, L / 0.3), a2 = Math.min(1, Math.max(0, (L - 0.3) / 0.7)), k = a1 < 1 ? Math.sin(a1 * Math.PI * 0.5) : Math.cos(a2 * Math.PI * 2.5) * (1 - a2);
  const sqz = 0.2 * (a1 < 1 ? Math.sin(a1 * Math.PI * 0.5) : Math.cos(a2 * Math.PI * 2.5) * (1 - a2)) ;
  return { s: 1 + 0.08 * a2, dy: -0.12 * Math.sin(a2 * Math.PI) , spin: 0, a: 1 - Math.pow(a2, 2), sq: [1 + sqz, 1 - sqz * 1.2], glow: 0 };
}
// Régulateur de performance : baisse la résolution du rendu 3D si l'appareil peine (petits téléphones)
const Perf = {
  q: 1, ema: 16.7, n: 0, good: 0, half: false, stages: [],
  sample(dt) {
    this.ema = this.ema * 0.9 + Math.min(dt, 100) * 0.1; if (++this.n % 24) return;
    if (this.ema > 26 && this.q > 0.55) { this.q = Math.max(0.55, this.q - 0.15); this.apply(); this.good = 0; }
    else if (this.ema > 40 && this.q <= 0.55) this.half = true;
    else if (this.ema < 18.5) { if (++this.good > 12 && this.q < 1) { this.q = Math.min(1, this.q + 0.1); this.apply(); this.good = 0; } } else this.good = 0;
  },
  apply() { this.stages.forEach(s => s.q = this.q); },
};
function renderRail() { Ring.update(); }
// ---------- barre ronde :  vrais cubes 3D transparents arrondis, 3 visibles (1 au milieu) ----------
const Ring = (() => {
  const root = $('#rail'), N = TABS.length, STEP = 360 / N, PAD = 60;
  root.innerHTML = '<canvas id="rcv"></canvas><div id="rlabel"></div><span class="rdot"></span>';
  const cv = $('#rcv', root), lab = $('#rlabel', root), rdot = $('.rdot', root);
  const stage = new CubeStage(cv, ICONS, () => draw()); Perf.stages.push(stage);
  const st = TABS.map(([k]) => ({ k, press: 0, pt: 0, launch: 0, lt: 0, went: false }));
  let angle = 0, v = 0, target = 0, spring = false, W = 0, H = 0, Rx = 110, last = 0, labelIdx = -1, tickAt = 0, running = false, pos = [];
  const snap = a => Math.round(a / STEP) * STEP;
  function draw() {
    if (!stage.ok || !W) return;
    const sq = Math.min(0.22, Math.abs(v) * 0.00024), items = [];
    TABS.forEach(([k], i) => {
      const th = (i * STEP + angle) * RAD, sn = Math.sin(th), cs = Math.cos(th), d = (cs + 1) / 2, back = Math.max(0, -cs), s = st[i];
      const fx = launchFx(s.launch), base = Math.min(66, H * 0.5) * (0.46 + 0.62 * d) * (1 + 0.28 * s.press), size = base * fx.s;
      const x = W / 2 + Rx * sn * (1 + 0.5 * back), y = PAD + H * 0.4 - 7 * (1 - d) + fx.dy * base;
      pos[i] = { x, y: y - fx.dy * base, size: base, d };
      items.push({ i, d, icon: k, tint: TINT[k], x, y, size, lift: -fx.dy, rx: 11 * RAD, ry: -sn * 32 * RAD + fx.spin, alpha: (0.3 + 0.7 * Math.pow(d, 0.9)) * fx.a, glow: (ui.tab === k ? 1 : 0) + s.press * 0.6 + fx.glow, sq: [(1 + sq) * fx.sq[0], (1 - sq * 0.7) * fx.sq[1]] });
    });
    items.sort((a, b) => a.d - b.d); stage.draw(items);
    let bi = 0; pos.forEach((p, i) => { if (p.d > pos[bi].d) bi = i; });
    if (bi !== labelIdx) { labelIdx = bi; lab.textContent = TABS[bi][1]; }
    const sp2 = pos[TABS.findIndex(t => t[0] === 'social')];
    if (sp2) { rdot.style.left = sp2.x + sp2.size * 0.28 + 'px'; rdot.style.top = sp2.y - PAD - sp2.size * 0.42 + 'px'; rdot.classList.toggle('show', socialBadge() && sp2.d > 0.25); }
  }
  function frame(t) {
    const dt = Math.min(0.032, (t - last) / 1000 || 0.016); last = t; let busy = false;
    if (spring) { const acc = (target - angle) * 190 - v * 17; v += acc * dt; angle += v * dt; if (Math.abs(v) < 1 && Math.abs(target - angle) < 0.05) { angle = target; v = 0; spring = false; } else busy = true; }
    st.forEach((s, i) => {
      s.press += (s.pt - s.press) * Math.min(1, dt * 18); if (Math.abs(s.pt - s.press) > 0.004) busy = true; else s.press = s.pt;
      if (s.lt) { s.launch = Math.min(1, s.launch + dt / 0.34); busy = true; if (s.launch >= 0.5 && !s.went) { s.went = true; const r = root.getBoundingClientRect(); go(s.k, { x: r.left + pos[i].x, y: r.top - PAD + pos[i].y }); s.launch = 1; } if (s.launch >= 1) { s.lt = 0; s.launch = 0; s.went = false; s.pt = 0; s.press = 0; } }
    });
    draw(); if (busy) requestAnimationFrame(frame); else running = false;
  }
  function kick() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  function measure() { W = root.clientWidth; H = root.clientHeight; Rx = Math.min(W * 0.34, 175); draw(); }
  new ResizeObserver(measure).observe(root); measure();
  const step = n => { target = snap(target) + n * STEP; spring = true; Sound.play('swoosh'); kick(); };
  const centerIdx = () => { let bi = 0; pos.forEach((p, i) => { if (p.d > pos[bi].d) bi = i; }); return bi; };
  const hitAny = e => { const r = root.getBoundingClientRect(), px = e.clientX - r.left; let b = -1, bd = 1e9; pos.forEach((p, i) => { if (!p || p.d < 0.2) return; const dd = Math.abs(px - p.x); if (dd < bd) { bd = dd; b = i; } }); return b; };
  const isCentered = i => { const r = ((i * STEP + snap(target)) % 360 + 360) % 360; return r < 1 || r > 359; };
  const centerOn = i => { const cur = snap(target), c = [-360, 0, 360].map(b => b - i * STEP).sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur))[0]; target = c; spring = true; Sound.play('swoosh'); kick(); };
  const hitCenter = e => { const r = root.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top + PAD, i = centerIdx(), p = pos[i]; return p && p.d > 0.9 && Math.hypot(px - p.x, py - p.y) < p.size * 0.66 ? i : -1; };
  let down = null;
  root.addEventListener('pointerdown', e => {
    root.setPointerCapture(e.pointerId); const ha = hitAny(e), hi = ha >= 0 && isCentered(ha) ? ha : -1;
    down = { lx: e.clientX, lt: e.timeStamp, sx: e.clientX, moved: false, vel: 0, hi };
    if (hi >= 0) { st[hi].pt = 1; kick(); }
    spring = false;
  });
  root.addEventListener('pointermove', e => {
    if (!down) return; const dx = e.clientX - down.lx, dtm = Math.max(1, e.timeStamp - down.lt);
    if (!down.moved && Math.abs(e.clientX - down.sx) > 9) { down.moved = true; if (down.hi >= 0) { st[down.hi].pt = 0; } }
    if (!down.moved) return;
    const K = STEP / (Rx * 0.95); angle += dx * K; target = angle;
    down.vel = down.vel * 0.7 + (dx * K / dtm * 1000) * 0.3; down.lx = e.clientX; down.lt = e.timeStamp;
    v = 0; draw();
    const idx = Math.round(angle / STEP); if (idx !== tickAt) { tickAt = idx; Sound.play('tap'); navigator.vibrate?.(4); }
  });
  const end = e => {
    if (!down) return; const d = down; down = null; if (d.hi >= 0 && !st[d.hi].lt) st[d.hi].pt = 0;
    if (!d.moved) {
      if (e.type === 'pointercancel') return kick();
      if (d.hi >= 0) { angle = target; v = 0; spring = false; draw(); return launch(d.hi); }
      const t = hitAny(e); if (t >= 0) return isCentered(t) ? (angle = target, v = 0, spring = false, draw(), launch(t)) : centerOn(t);
      return step(e.clientX > root.getBoundingClientRect().left + W / 2 ? -1 : 1);
    }
    v = Math.max(-900, Math.min(900, d.vel)); target = snap(angle + v * 0.13); spring = true; Sound.play('pop'); navigator.vibrate?.(8); kick();
  };
  root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
  let wt = 0;
  root.addEventListener('wheel', e => { e.preventDefault(); if (e.timeStamp - wt < 160) return; wt = e.timeStamp; step((e.deltaX || e.deltaY) > 0 ? -1 : 1); }, { passive: false });
  document.addEventListener('keydown', e => {
    if (!root.offsetParent || modalEl.classList.contains('on') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  });
  function launch(i) { Sound.play('open'); st[i].lt = 1; st[i].pt = 1; kick(); }
  function showTab(k) {
    const i = TABS.findIndex(t => t[0] === k); if (i < 0) return; const cur = snap(target);
    const c = [-360, 0, 360].map(b => b - i * STEP).sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur))[0];
    if (Math.abs(c - cur) > 0.1) { target = c; spring = true; kick(); }
  }
  function update() { if (ui.tab !== 'home') showTab(ui.tab); draw(); }
  return { update, step, draw };
})();
const isLand = () => matchMedia('(orientation:landscape)').matches;
function go(tab, origin) {
  if (tab === 'home' && !isLand()) tab = 'sched';
  if (tab !== ui.tab) Sound.play('swoosh');
  ui.tab = tab; document.body.dataset.tab = tab === 'home' ? ui.homeFocus : tab;
  $$('.page').forEach(p => p.classList.toggle('on', p.id === 'p-' + tab));
  const pg = $('#p-' + tab); $$('.page').forEach(p => p.classList.remove('settled')); pg.classList.remove('fromcube');
  if (origin) { const r = pg.getBoundingClientRect(); pg.style.setProperty('--ox', origin.x - r.left + 'px'); pg.style.setProperty('--oy', origin.y - r.top + 'px'); void pg.offsetWidth; pg.classList.add('fromcube'); pg.addEventListener('animationend', () => { pg.classList.add('settled'); pg.classList.remove('fromcube'); }, { once: true }); }
  renderRail(); updateHB(); render();
}
function render() { ({ sport: renderSport, home: renderHome, sched: renderSched, notes: renderNotes, social: renderSocial, settings: renderSettings })[ui.tab](); }
const clock = () => { const d = new Date(); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const topbar = (title, pills) => `<div class="top"><div class="hbspace"></div><h1>${title}</h1><div class="grow"></div>${pills || ''}<div class="status"><button class="sbtn" data-search aria-label="Rechercher">🔍</button>${online() ? '' : '<span class="chip">🧪 démo</span>'}</div></div>`;
// bouton « Afficher : … ▾ » (un seul bouton au lieu de plusieurs onglets)
const filtBtn = (opts, cur, attr) => `<button class="fbtn" data-${attr}>${(opts.find(o => o[0] === cur) || opts[0])[1]} <span>▾</span></button>`;
function pickSheet(title, opts, cur, onPick, sub = '') {
  openModal(`<h2>${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}<div class="picklist">${opts.map(([k, l, d]) => `<button class="opt ${cur === k ? 'on' : ''}" data-pk="${k}"><span><b>${l}</b>${d ? `<br><small>${d}</small>` : ''}</span></button>`).join('')}</div><button class="btn ghost" id="pk-x" style="margin-top:6px">Annuler</button>`, sh => {
    $$('[data-pk]', sh).forEach(b => b.onclick = () => { closeModal(); Sound.play('tap'); onPick(b.dataset.pk); });
    $('#pk-x', sh).onclick = closeModal;
  });
}
setInterval(() => $$('[data-clock]').forEach(c => c.textContent = clock()), 20000);
const pills = (items, cur, attr) => `<div class="pills">${items.map(([k, l]) => `<button class="pill ${cur === k ? 'on' : ''}" data-${attr}="${k}">${l}</button>`).join('')}</div>`;


// ---------- images ----------
function fileToDataUrl(file, max = 1080, q = 0.74, square = false, cap = 330000) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      let w = img.width, h = img.height, sx = 0, sy = 0, sw = w, sh = h;
      if (square) { const m = Math.min(w, h); sx = (w - m) / 2; sy = (h - m) / 2; sw = sh = m; w = h = Math.min(max, m); }
      else { const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k); }
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      let out = c.toDataURL('image/jpeg', q), qq = q;
      while (out.length > cap && qq > 0.3) { qq -= 0.1; out = c.toDataURL('image/jpeg', qq); }
      URL.revokeObjectURL(u); out.length > cap ? rej(new Error('Image trop lourde')) : res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Image illisible')); };
    img.src = u;
  });
}
function pickImages(multiple) { return new Promise(r => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple }); i.onchange = () => r([...i.files]); i.click(); }); }

// ---------- accueil façon menu Switch (paysage / PC) ----------
const TILE_COL_UNUSED = { sched: ['#b45fc4', '#e8909c'], notes: ['#f2a14a', '#f7c25f'], social: ['#4ab6d0', '#7fd6c8'], settings: ['#7d8fd8', '#a7b2e8'] };
function homeInfo(k) {
  const s = get(), today = new Date();
  if (k === 'sched') {
    const evs = [...s.events, ...(virtualEvents ? virtualEvents() : [])].filter(e => occursOn(e, today)).sort((a, b) => (a.start || '').localeCompare(b.start || '')).slice(0, 4);
    return `<div class="grow"><h2>📅 Emploi du temps</h2><div class="sub">Aujourd'hui</div><ul>${evs.map(e => `<li>• <b>${esc(e.start || '')}</b> ${esc(e.title)}</li>`).join('') || '<li>Rien de prévu 🎉</li>'}</ul></div>`;
  }
  if (k === 'notes') { const l = s.notes.slice(-3).reverse(); return `<div class="grow"><h2>📝 Notes</h2><div class="sub">${s.notes.length} note${s.notes.length > 1 ? 's' : ''} · ${s.docs.length} document${s.docs.length > 1 ? 's' : ''}</div><ul>${l.map(n => `<li>• ${esc(n.title || (n.body || '').slice(0, 40) || 'Sans titre')}</li>`).join('') || '<li>Aucune note pour l\'instant</li>'}</ul></div>`; }
  if (k === 'social') { const n = ui.polls.filter(p => !p.yes.includes(s.profile.handle) && !p.no.includes(s.profile.handle)).length; return `<div class="grow"><h2>👥 Social</h2><div class="sub">${n ? `🗳 ${n} vote${n > 1 ? 's' : ''} en attente` : 'Aucun vote en attente'}</div><ul><li>Fil, votes, publier, profil</li></ul></div>`; }
  if (k === 'sport') { const b = s.sport.body, t = waterTarget(), w = s.sport.water[iso(today)] || 0; return `<div class="grow"><h2>🏋️ Sport</h2><div class="sub">${b.h && b.w ? `IMC ${bmiInfo(b).bmi.toFixed(1)}` : 'Configure ta taille et ton poids'}</div><ul><li>💧 ${(w / 1000).toFixed(2)} L / ${(t / 1000).toFixed(2)} L</li></ul></div>`; }
  return `<div class="grow"><h2>⚙️ Réglages</h2><div class="sub">@${esc(s.profile.handle || '…')}</div><ul><li>Partage : ${s.settings.shareProf ? 'autorisé' : 'privé'}</li></ul></div>`;
}
$('#p-home').innerHTML = `<div id="home-ui"><div id="h-top"></div><div class="tiles" id="tiles"><canvas id="hcv"></canvas><div class="trow" id="trow"></div></div><div class="glass info" id="home-info"></div></div>`;
const HF = Object.fromEntries(TABS.map(([k]) => [k, { f: 0, p: 0, pt: 0, l: 0, lt: 0, went: false }]));
const homeStage = new CubeStage($('#hcv'), ICONS, () => drawHome(performance.now() / 1000)); Perf.stages.push(homeStage);
let hRun = false, hLast = 0, hSkip = false, hPos = [];
function homeLayout() { // positions mises en cache (pas de lecture de mise en page à chaque image)
  const cv = $('#hcv'), cr = cv.getBoundingClientRect(); hPos = $$('.tile', $('#trow')).map(t => { const r = $('.tw', t).getBoundingClientRect(); return { k: t.dataset.tile, x: r.left - cr.left + r.width / 2, y: r.top - cr.top + r.height / 2, size: r.width, ox: r.left + r.width / 2, oy: r.top + r.height / 2 }; });
}
function drawHome(T) {
  if (!homeStage.ok || !hPos.length) return; const items = [];
  hPos.forEach((p, i) => {
    const h = HF[p.k], fx = launchFx(h.l), idle = REDUCED ? 0 : 1;
    // rotation douce permanente : le cube sélectionné tourne lentement, les autres se balancent à peine
    const sway = idle * (h.f * 38 * Math.sin(T * 0.9) + (1 - h.f) * 11 * Math.sin(T * 0.6 + i * 1.3)), bob = idle * 3 * Math.sin(T * 1.1 + i * 1.7) * (0.4 + 0.6 * h.f);
    const base = p.size * 0.94 * (1 + 0.14 * h.f + 0.3 * h.p);
    items.push({ icon: p.k, tint: TINT[p.k], x: p.x, y: p.y - 7 * h.f + bob + fx.dy * base, size: base * fx.s, lift: -fx.dy - 0.02 * h.f, rx: (11 - 3 * h.f) * RAD + idle * 0.03 * Math.sin(T * 0.7 + i), ry: (-20 + 12 * h.f) * RAD + sway * RAD + fx.spin, alpha: fx.a, glow: h.f * 0.9 + h.p * 0.6 + fx.glow, sq: fx.sq });
  });
  homeStage.draw(items);
}
function hFrame(t) {
  if (ui.tab !== 'home' || document.hidden) { hRun = false; return; }
  const dt = Math.min(0.032, (t - hLast) / 1000 || 0.016); Perf.sample((t - hLast) || 16); hLast = t;
  if (Perf.half && (hSkip = !hSkip)) { requestAnimationFrame(hFrame); return; }
  for (const [k, h] of Object.entries(HF)) {
    const ft = ui.homeFocus === k ? 1 : 0; h.f += (ft - h.f) * Math.min(1, dt * 10); if (Math.abs(ft - h.f) < 0.004) h.f = ft;
    h.p += (h.pt - h.p) * Math.min(1, dt * 18); if (Math.abs(h.pt - h.p) < 0.004) h.p = h.pt;
    if (h.lt) { h.l = Math.min(1, h.l + dt / 0.34); if (h.l >= 0.5 && !h.went) { h.went = true; const p = hPos.find(q => q.k === k); go(k, { x: p.ox, y: p.oy }); h.l = 1; } if (h.l >= 1) { h.lt = 0; h.l = 0; h.went = false; h.pt = 0; h.p = 0; } }
  }
  drawHome(t / 1000); requestAnimationFrame(hFrame);
}
const hKick = () => { if (!hRun && ui.tab === 'home' && !document.hidden) { hRun = true; hLast = performance.now(); requestAnimationFrame(hFrame); } };
document.addEventListener('visibilitychange', hKick);
new ResizeObserver(() => { homeLayout(); drawHome(performance.now() / 1000); }).observe($('#tiles'));
function renderHome() {
  const dot = socialBadge();
  document.body.dataset.tab = ui.homeFocus;
  $('#h-top').innerHTML = `<div class="top"><div class="grow"></div><div class="status"><span class="chip">${online() ? '☁️ en ligne' : '🧪 démo locale'}</span><span data-clock>${clock()}</span></div></div>`;
  $('#trow').innerHTML = TABS.map(([k, l]) => `<button class="tile ${ui.homeFocus === k ? 'focus' : ''}" data-tile="${k}" aria-label="${l}"><div class="tw"></div>${k === 'social' && dot ? '<span class="dot show"></span>' : ''}<span class="lbl">${l}</span></button>`).join('');
  $('#home-info').innerHTML = homeInfo(ui.homeFocus);
  requestAnimationFrame(() => { homeLayout(); drawHome(performance.now() / 1000); hKick(); });
}
function focusTile(k) {
  if (ui.homeFocus === k) return; ui.homeFocus = k; Sound.play('tap'); hKick();
  document.body.dataset.tab = k; $$('.tile').forEach(t => t.classList.toggle('focus', t.dataset.tile === k)); const i = $('#home-info'); if (i) { i.innerHTML = homeInfo(k); i.style.animation = 'none'; void i.offsetWidth; i.style.animation = ''; }
}
function launchTile(t) { const h = HF[t.dataset.tile]; if (h.lt) return; Sound.play('open'); ui.homeFocus = t.dataset.tile; h.lt = 1; h.pt = 1; hKick(); }
const homeEl = $('#p-home');
homeEl.addEventListener('click', e => { const t = e.target.closest('[data-tile]'); if (t) launchTile(t); });
homeEl.addEventListener('pointerover', e => { const t = e.target.closest('[data-tile]'); if (t && e.pointerType === 'mouse') focusTile(t.dataset.tile); });
homeEl.addEventListener('pointerdown', e => { const t = e.target.closest('[data-tile]'); if (t) { HF[t.dataset.tile].pt = 1; hKick(); } });
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => homeEl.addEventListener(ev, () => { for (const h of Object.values(HF)) if (!h.lt) h.pt = 0; }));
document.addEventListener('keydown', e => {
  if (ui.tab !== 'home' || modalEl.classList.contains('on')) return; const ks = TABS.map(t => t[0]), i = ks.indexOf(ui.homeFocus), n = ks.length;
  if (e.key === 'ArrowRight') focusTile(ks[(i + 1) % n]); else if (e.key === 'ArrowLeft') focusTile(ks[(i + n - 1) % n]); else if (e.key === 'Enter') { const t = $(`[data-tile=${ui.homeFocus}]`); if (t) launchTile(t); }
});
// ---------- bouton Accueil : petit cube 3D (paysage / PC) ----------
const hbtn = $('#hbtn'), HB = { f: 0, ft: 0, p: 0, pt: 0 };
const hbStage = new CubeStage($('canvas', hbtn), ICONS, () => drawHB()); Perf.stages.push(hbStage);
let hbRun = false, hbLast = 0;
function drawHB() { if (hbtn.hidden || !hbStage.ok) return; hbStage.draw([{ icon: 'home', tint: TINT.home, x: 34, y: 36, size: 40 * (1 + 0.14 * HB.f + 0.45 * HB.p), rx: 11 * RAD, ry: (-20 + 12 * HB.f) * RAD, alpha: 1, glow: HB.f * 0.6 + HB.p * 0.5 }]); }
function hbFrame(t) { const dt = Math.min(0.032, (t - hbLast) / 1000 || 0.016); hbLast = t; HB.f += (HB.ft - HB.f) * Math.min(1, dt * 12); HB.p += (HB.pt - HB.p) * Math.min(1, dt * 18); drawHB(); if (Math.abs(HB.ft - HB.f) > 0.004 || Math.abs(HB.pt - HB.p) > 0.004) requestAnimationFrame(hbFrame); else hbRun = false; }
const hbKick = () => { if (!hbRun) { hbRun = true; hbLast = performance.now(); requestAnimationFrame(hbFrame); } };
hbtn.addEventListener('pointerenter', () => { HB.ft = 1; hbKick(); }); hbtn.addEventListener('pointerleave', () => { HB.ft = 0; HB.pt = 0; hbKick(); });
hbtn.addEventListener('pointerdown', () => { HB.pt = 1; hbKick(); }); hbtn.addEventListener('pointerup', () => { HB.pt = 0; hbKick(); });
hbtn.addEventListener('click', () => { Sound.play('open'); go('home'); });
function updateHB() { hbtn.hidden = !(isLand() && ui.tab !== 'home' && !document.body.classList.contains('setup')); if (!hbtn.hidden) { HB.ft = HB.pt = 0; HB.f = HB.p = 0; requestAnimationFrame(drawHB); } }
matchMedia('(orientation:landscape)').addEventListener?.('change', () => { if (!isLand() && ui.tab === 'home') go('sched'); updateHB(); Ring.update(); });

// ---------- coiffeur ----------
const sexKey = () => (get().profile.sex === 'fille' ? 'girl' : 'boy');
async function cutInfo() {
  const p = get().profile; if (!p.lastCut) return null;
  if (!ui.cutAvg) { const r = await api.haircutAvg(sexKey()).catch(() => ({ days: DEFAULT_AVG[sexKey()], n: 0 })); ui.cutAvg = r; }
  return { remind: iso(addDays(parse(p.lastCut), ui.cutAvg.days)), planned: p.nextCut, avg: ui.cutAvg.days, n: ui.cutAvg.n };
}
async function cutDone() {
  const p = get().profile, today = iso(new Date());
  if (p.lastCut) { const d = Math.round((parse(today) - parse(p.lastCut)) / 864e5); if (d > 7 && d < 400) api.haircutLog(sexKey(), d).catch(() => {}); }
  p.lastCut = today; p.nextCut = null; ui.cutAvg = null; saveNow(); Sound.play('success');
  await cutInfo(); toast('✂️ Noté ! Je te rappellerai à la bonne période.'); closeModal(); render();
}

// ---------- emploi du temps ----------
function virtualEvents() {
  const p = get().profile, out = [];
  if (p.lastCut && ui.cutInfo) {
    if (ui.cutInfo.planned) out.push({ id: 'cut-plan', cat: 'perso', title: '✂️ Coiffeur (prévu)', date: ui.cutInfo.planned, repeat: 'none', virtual: true });
    out.push({ id: 'cut-rem', cat: 'perso', title: '✂️ Rappel coiffeur', date: ui.cutInfo.remind, repeat: 'none', virtual: true, note: `Délai moyen : ${ui.cutInfo.avg} j` });
  }
  return out;
}
function pollFor(ev) { if (!ev.source?.startsWith('class:')) return null; const cid = ev.source.slice(6); return ui.polls.find(p => p.classId === cid && p.eventKey === ev.title); }
const kindCls = ev => ev.virtual ? '' : ev.kind === 'eval' ? 'k-eval' : ev.kind === 'event' ? 'k-event' : ev.links?.length ? 'k-linked' : '';
function evHTML(ev, date) {
  const p = pollFor(ev), tot = p ? p.yes.length + p.no.length : 0;
  return `<div class="ev ${ev.virtual ? 'cut' : ''} ${kindCls(ev)} ${ui.selMode && ui.sel.has(ev.id) ? 'picked' : ''} ${ui.selMode && !ev.virtual ? 'pickable' : ''}" data-ev="${ev.id}" data-date="${iso(date)}"><i class="bdg">${ev.virtual ? '✂️' : ev.kind === 'eval' ? '📝' : ev.kind === 'event' ? '⭐' : '📘'}</i><b>${esc(ev.title)}</b><small>${ev.start ? `${ev.start}${ev.end ? ' – ' + ev.end : ''}` : ''}${ev.note ? ' ' + esc(ev.note) : ''}</small>${ev.kind === 'eval' ? '<div class="chip" style="margin-top:4px">📝 Évaluation</div>' : ev.kind === 'event' ? '<div class="chip" style="margin-top:4px">⭐ Événement</div>' : ''}${ev.links?.length ? `<div class="chip" style="margin-top:4px">📎 ${ev.links.length}</div>` : ''}${ev.need ? `<div class="chip" style="margin-top:4px">🎒 ${esc(ev.need)}</div>` : ''}${p ? `<div class="vote"><span class="chip">🗳 ${p.yes.length}✓ ${p.no.length}✗${tot ? ` · ${p.yes.length >= p.no.length ? 'Oui' : 'Non'}` : ''}</span></div>` : ''}</div>`;
}
const SCHED_F = [['all', '🗓 Tout afficher', 'Cours et perso ensemble'], ['pro', '🎓 Cours seulement', 'Ton emploi du temps de cours / travail'], ['perso', '🏠 Perso seulement', 'Sorties et rendez-vous'], ['quick', '⚡ Rappels rapides', 'Les petites choses à ne pas oublier']];

const isDS = () => get().settings.ui !== 'classic';
const SCHED_P = [['all', 'Tout'], ['pro', '🎓 Cours'], ['perso', '🏠 Perso'], ['quick', '⚡ Rappels']];
function nextLine() {
  const s = get(), now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), cur = hhmm(now.getTime()).padStart(5, '0');
  let nxt = null, ev = null;
  for (let i = 0; i < 8 && !nxt; i++) { const d = addDays(today, i), l = s.events.filter(e => e.cat !== 'sport' && e.kind !== 'eval' && e.start && occursOn(e, d) && (i > 0 || e.start > cur)).sort((x, y) => x.start.localeCompare(y.start)); if (l.length) nxt = { e: l[0], i }; }
  for (let i = 0; i < 30 && !ev; i++) { const d = addDays(today, i), l = s.events.filter(e => e.kind === 'eval' && occursOn(e, d)); if (l.length) ev = { e: l[0], i }; }
  if (!nxt && !ev) return '';
  const rel = i => i === 0 ? "aujourd'hui" : i === 1 ? 'demain' : `dans ${i} j`;
  return `<div class="nextline">${nxt ? `<span>⏭ <b>${esc(nxt.e.title)}</b> · ${rel(nxt.i)} ${esc(nxt.e.start)}</span>` : ''}${ev ? `<span class="red">🔴 ${esc(ev.e.title)} · ${ev.i === 0 ? "aujourd'hui" : 'J-' + ev.i}</span>` : ''}</div>`;
}
async function renderSched() {
  const P = $('#p-sched'), s = get();
  ui.cutInfo = await cutInfo();
  const mon = addDays(mondayOf(new Date()), ui.weekOff * 7), days = [...Array(7)].map((_, i) => addDays(mon, i)), today = iso(new Date());

  let body;
  if (ui.cat === 'quick') {
    const notes = s.notes.filter(n => n.quick).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    body = `<div class="scroll">${notes.length ? '<div class="cards">' + notes.map(noteCard).join('') + '</div>' : `<div class="empty"><big>⚡</big>Aucune note rapide.<br>Touche ＋ puis « Rappel rapide », ou coche « Me le rappeler dans l'agenda » dans une note.</div>`}</div>`;
  } else {
    const evs = [...s.events.filter(e => ui.cat === 'all' ? ['pro', 'perso'].includes(e.cat) : e.cat === ui.cat).map(e => e.cat === 'sport' ? { ...e, title: '🏋️ ' + e.title } : e), ...(ui.cat === 'perso' || ui.cat === 'all' ? virtualEvents() : [])];
    body = `<div class="daystrip">${days.map((d, i) => `<button class="dchip ${ui.selDay === i ? 'on' : ''} ${iso(d) === today ? 'today' : ''}" data-day="${i}">${DAYS[i]}<small>${d.getDate()}</small></button>`).join('')}</div>
    <div class="week">${days.map((d, i) => {
      const list = evs.filter(e => occursOn(e, d)).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
      return `<div class="daycol ${iso(d) === today ? 'today' : ''} ${ui.selDay === i ? 'sel' : ''}"><h3>${DAYS[i]} ${d.getDate()}</h3><div class="list">${list.map(e => evHTML(e, d)).join('') || '<div class="sub" style="text-align:center;padding:10px">—</div>'}</div></div>`;
    }).join('')}</div>`;
  }
  const label = ui.weekOff === 0 ? 'Cette semaine' : `${mon.getDate()} ${MONTHS[mon.getMonth()]}`;
  if (isDS()) {
    const selUI = `<span class="chip">${ui.sel.size} choisi${ui.sel.size > 1 ? 's' : ''}</span><button class="btn sm danger" data-delsel ${ui.sel.size ? '' : 'disabled'}>Supprimer</button><button class="btn ghost sm" data-selcancel>Annuler</button>`;
    P.innerHTML = `<div class="top"><div class="hbspace"></div><div class="wknav"><button class="sbtn" data-wk="-1" aria-label="Semaine précédente">‹</button><b>${label}</b><button class="sbtn" data-wk="1" aria-label="Semaine suivante">›</button>${ui.weekOff ? '<button class="sbtn" data-wk="0" aria-label="Aujourd\'hui">⌂</button>' : ''}</div><div class="grow"></div><div class="status">${ui.selMode ? selUI : '<button class="sbtn" data-search aria-label="Rechercher">🔍</button><button class="sbtn" data-more aria-label="Plus d\'options">⋯</button>'}</div></div>` + updBanner()
      + `<div class="pills">${SCHED_P.map(([k, l]) => `<button class="pill sm ${ui.cat === k ? 'on' : ''}" data-scat="${k}">${l}</button>`).join('')}</div>` + (ui.cat !== 'quick' && !ui.selMode ? nextLine() : '')
      + `<div class="glass panel" style="position:relative;overflow:hidden">${body}<button class="fab" data-add aria-label="Ajouter">+</button></div>`;
    return;
  }
  P.innerHTML = topbar('Agenda', filtBtn(SCHED_F, ui.cat, 'sfilt')) + updBanner() + `<div class="row"><button class="btn ghost sm" data-wk="-1" aria-label="Semaine précédente">‹</button><b>${label}</b><button class="btn ghost sm" data-wk="1" aria-label="Semaine suivante">›</button>${ui.weekOff ? '<button class="btn ghost sm" data-wk="0">Aujourd\'hui</button>' : ''}<span class="grow"></span>${ui.selMode ? `<span class="chip">${ui.sel.size} choisi${ui.sel.size > 1 ? 's' : ''}</span><button class="btn sm danger" data-delsel ${ui.sel.size ? '' : 'disabled'}>Supprimer</button><button class="btn ghost sm" data-selcancel>Annuler</button>` : '<button class="btn ghost sm" data-more aria-label="Plus d\'options">⋯</button>'}</div>${ui.cat !== 'quick' && !ui.selMode ? widgetsHTML() : ''}<div class="glass panel" style="position:relative;overflow:hidden">${body}<button class="fab" data-add aria-label="Ajouter">+</button></div>`;
}
$('#p-sched').addEventListener('click', e => {
  if (e.target.closest('[data-ups]')) return updatesSheet();
  const t = e.target;
  const sc = t.closest('[data-scat]'); if (sc) { ui.cat = sc.dataset.scat; ui.selMode = false; ui.sel.clear(); Sound.play('tap'); return renderSched(); }
  if (t.closest('[data-sfilt]')) return pickSheet('Afficher', SCHED_F, ui.cat, k => { ui.cat = k; ui.selMode = false; ui.sel.clear(); renderSched(); });
  if (t.closest('[data-more]')) return schedMore();
  const d = t.closest('[data-day]'); if (d) { ui.selDay = +d.dataset.day; return renderSched(); }
  const w = t.closest('[data-wk]'); if (w) { ui.weekOff = w.dataset.wk === '0' ? 0 : ui.weekOff + +w.dataset.wk; Sound.play('swoosh'); return renderSched(); }
  if (t.closest('[data-add]')) return addSheet();
  if (t.closest('[data-selcancel]')) { ui.selMode = false; ui.sel.clear(); return renderSched(); }
  if (t.closest('[data-delsel]')) return confirmDelete(`Supprimer ${ui.sel.size} élément${ui.sel.size > 1 ? 's' : ''} sélectionné${ui.sel.size > 1 ? 's' : ''} ?`, 'Supprimer', () => { const s = get(); s.events = s.events.filter(e => !ui.sel.has(e.id)); ui.selMode = false; ui.sel.clear(); save(); renderSched(); toast('🗑 Supprimé'); });
  const ev = t.closest('[data-ev]'); if (ev && ui.selMode) { if (ev.classList.contains('cut')) return; const id = ev.dataset.ev; ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id); Sound.play('pop'); return renderSched(); }
  if (ev) return eventSheet(ev.dataset.ev, ev.dataset.date);
  
  const n = t.closest('[data-note]'); if (n) return openNote(n.dataset.note);
});
// ---- emploi du temps de la fac (ADE…) : abonnement par lien, mis à jour tout seul ----
const hashStr = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
async function syncIcs(force) {
  const s = get(), sub = s.settings.ics; if (!sub?.url || !online() || !s.profile.token) return;
  if (!force && Date.now() - (sub.t || 0) < 2 * 3600e3) return;
  try {
    const list = parseICS(await api.icsText(sub.url)); if (!list.length) throw new Error('aucun cours trouvé');
    const old = new Map(s.events.filter(e => e.source === 'ics').map(e => [e.id, e]));
    s.events = s.events.filter(e => e.source !== 'ics');
    list.forEach(e => { const id = 'i' + hashStr(e.title + e.date + e.start); s.events.push({ ...e, id, cat: 'pro', source: 'ics', kind: /exam|[ée]val|contr[ôo]le|\bDS\b|\bCC\b|partiel/i.test(e.title) ? 'eval' : '', need: e.note ? '📍 ' + e.note : '', note: '', links: old.get(id)?.links || [] }); });
    sub.t = Date.now(); sub.n = list.length; sub.err = ''; save(); if (ui.tab === 'sched') renderSched(); return list.length;
  } catch (er) { sub.err = er.message; sub.t = Date.now(); save(); if (force) throw er; }
}
function icsSheet() {
  const sub = get().settings.ics || {};
  openModal(`<h2>🔗 Emploi du temps de la fac</h2><p class="sub">Colle le lien d'export de ton emploi du temps (ADE, Hyperplanning, Google Agenda…). L'app le relit toute seule : si la fac change un cours, il change ici aussi.</p>
  <ol class="steps"><li>Sur ADE, ouvre ton groupe (ex : GC1-TP B2).</li><li>En bas à gauche, dans <b>Options</b>, touche l'icône <b>Exporter vers agenda</b> (calendrier avec une flèche).</li><li>Choisis toute l'année, génère l'URL et copie-la.</li></ol>
  <div class="field" style="margin-top:10px"><label>Lien de l'emploi du temps</label><input id="ics-u" value="${esc(sub.url || '')}" placeholder="https://…/anonymous_cal.jsp?…" autocapitalize="off"></div>
  ${sub.url ? `<p class="sub">${sub.err ? '⚠️ ' + esc(sub.err) : `✓ ${sub.n || 0} cours · mis à jour ${sub.t ? timeAgo(sub.t) : '—'}`}</p>` : ''}
  <p class="sub">💡 Tu as créé une classe ? Relie-la plutôt dans Social → Classes → Modifier → « Synchro ADE » : tous les membres seront mis à jour.</p>
  <div class="row" style="flex-wrap:wrap;margin-top:10px"><button class="btn" id="ics-ok">${sub.url ? '↻ Mettre à jour' : 'Connecter'}</button>${sub.url ? '<button class="btn ghost" id="ics-off">Arrêter la synchro</button>' : ''}<button class="btn ghost" id="ics-x">Fermer</button></div>`, sh => {
    $('#ics-x', sh).onclick = closeModal;
    const off = $('#ics-off', sh); if (off) off.onclick = () => { const s = get(); s.events = s.events.filter(e => e.source !== 'ics'); delete s.settings.ics; save(); closeModal(); renderSched(); toast('Synchro arrêtée'); };
    $('#ics-ok', sh).onclick = async () => {
      const u = $('#ics-u', sh).value.trim(); if (!/^https?:\/\//.test(u)) return toast('Colle le lien complet (il commence par https://)');
      if (!online()) return toast('Il faut être connecté à ton compte en ligne');
      const b = $('#ics-ok', sh); b.disabled = true; b.textContent = '⏳ Lecture…';
      get().settings.ics = { url: u, t: 0 };
      try { const n = await syncIcs(true); Sound.play('success'); toast(`✓ ${n} cours importés, mis à jour automatiquement`); closeModal(); }
      catch (er) { b.disabled = false; b.textContent = 'Connecter'; toast('Impossible : ' + er.message); }
    };
  });
}
// ＋ : on demande d'abord ce qu'on ajoute
function addSheet() {
  pickSheet('Ajouter', [['pro', '🎓 Un cours', 'Cours, TD, évaluation, réunion de travail…'], ['perso', '🏠 Un truc perso', 'Rendez-vous, sortie, anniversaire…'], ['quick', '⚡ Un rappel rapide', 'Une petite chose à ne pas oublier']], '', k => {
    if (k !== 'quick') return eventForm(null, k);
    const n = { id: uid(), mode: 'note', title: '', body: '', date: iso(new Date()), quick: true, created: Date.now(), isNew: true };
    go('notes'); openNote(null, n);
  });
}
// ⋯ : actions moins fréquentes, rangées à part
function schedMore() {
  const catOf = () => ['pro', 'perso'].includes(ui.cat) ? ui.cat : null;
  pickSheet('Plus d\'options', [['sub', '🔗 Emploi du temps de la fac (ADE)', get().settings.ics?.url ? 'Synchro active · se met à jour toute seule' : 'Colle le lien une fois, il se met à jour tout seul'], ['ics', '📥 Importer un fichier calendrier', 'Fichier .ics (Google Agenda, ENT de la fac, Outlook…)'], ['sel', '☑️ Choisir des éléments à supprimer', ''], ['all', '🗑 Tout supprimer', 'Vide les cours ou le perso (on te demande lequel)']], '', k => {
    if (k === 'sub') return icsSheet();
    if (k === 'sel') { ui.selMode = true; ui.sel.clear(); renderSched(); return toast('Touche les éléments à supprimer'); }
    const ask = fn => catOf() ? fn(catOf()) : pickSheet('Lequel ?', [['pro', '🎓 Les cours'], ['perso', '🏠 Le perso']], '', fn);
    if (k === 'ics') return ask(c => importICS(c));
    ask(cat => { const n = get().events.filter(e => e.cat === cat && !e.source?.startsWith('class:')).length; if (!n) return toast('Rien à supprimer'); confirmDelete(`Supprimer tout ${cat === 'pro' ? 'tes cours' : 'ton perso'} (${n} élément${n > 1 ? 's' : ''}) ? C'est définitif.`, 'Tout supprimer', () => { const s = get(); s.events = s.events.filter(e => e.cat !== cat || e.source?.startsWith('class:')); ui.selMode = false; ui.sel.clear(); save(); renderSched(); toast('🗑 Vidé'); }); });
  });
}
function confirmDelete(msg, label, fn) {
  openModal(`<h2>Êtes-vous sûr ?</h2><p style="margin:10px 0 18px">${esc(msg)}</p><div class="row"><button class="btn danger" id="cd-ok">${esc(label)}</button><button class="btn ghost" id="cd-no">Annuler</button></div>`, sh => { $('#cd-no', sh).onclick = closeModal; $('#cd-ok', sh).onclick = () => { closeModal(); fn(); }; });
}
// ---- Import d'un calendrier .ics (Google Agenda, Samsung Calendar, Outlook, ENT universitaires…) ----
function parseICS(txt) {
  const lines = txt.replace(/\r/g, '').replace(/\n[ \t]/g, '').split('\n'), out = []; let cur = null;
  const dt = (v, p) => { // → {date:'YYYY-MM-DD', time:'HH:MM'|''}
    const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/); if (!m) return null;
    if (m[7]) { const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); return { date: iso(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }; }
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : '' };
  };
  const unesc = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') cur = {}; else if (l === 'END:VEVENT') { if (cur?.s && cur.title) out.push(cur); cur = null; }
    else if (cur) { const i = l.indexOf(':'); if (i < 0) continue; const [name, ...pr] = l.slice(0, i).split(';'), v = l.slice(i + 1);
      if (name === 'SUMMARY') cur.title = unesc(v); else if (name === 'LOCATION') cur.note = unesc(v); else if (name === 'DTSTART') cur.s = dt(v, pr); else if (name === 'DTEND') cur.e = dt(v, pr);
      else if (name === 'RRULE') { const f = (v.match(/FREQ=(\w+)/) || [])[1]; cur.repeat = { WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }[f] || 'none'; } }
  }
  return out.slice(0, 1500).map(e => ({ id: uid(), title: e.title.slice(0, 80), date: e.s.date, start: e.s.time, end: e.e && e.e.date === e.s.date ? e.e.time : '', repeat: e.repeat || 'none', need: '', note: (e.note || '').slice(0, 60) }));
}
function importICS(cat = 'pro') {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: '.ics,text/calendar' });
  i.onchange = async () => { const f = i.files[0]; if (!f) return; try {
    const list = parseICS(await f.text()); if (!list.length) return toast("Aucun événement trouvé dans ce fichier");
    const s = get(); list.forEach(e => s.events.push({ ...e, cat })); save(); Sound.play('success'); renderSched(); toast(`📥 ${list.length} événement${list.length > 1 ? 's' : ''} importé${list.length > 1 ? 's' : ''}`);
  } catch { toast('Fichier illisible'); } };
  i.click();
}
function linkables() { const s = get(); return [...s.notes.filter(n => !n.quick && n.mode !== 'note').map(n => ({ k: 'note', id: n.id, icon: '📝', title: n.title || (n.body || '').slice(0, 24) || 'Note' })), ...s.docs.map(d => ({ k: 'doc', id: d.id, icon: docIcon(d), title: d.name }))]; }
function eventForm(ev, cat) {
  cat = cat || ev?.cat || (['pro', 'perso', 'sport'].includes(ui.cat) ? ui.cat : 'pro');
  const e = ev || { title: '', date: iso(addDays(mondayOf(new Date()), ui.selDay)), start: '08:00', end: '09:00', repeat: cat === 'pro' ? 'weekly' : cat === 'sport' ? 'weekly' : 'none', need: '' };
  openModal(`<h2>${ev ? 'Modifier' : cat === 'sport' ? 'Nouvelle séance' : 'Nouvel événement'} · ${{ pro: 'Pro', perso: 'Perso', sport: 'Sport' }[cat]}</h2><br>
  <div class="field"><label>Titre</label><input id="f-t" value="${esc(e.title)}" placeholder="${cat === 'pro' ? 'Maths, TP, réunion…' : cat === 'sport' ? 'Musculation, course, natation…' : 'Courses, coiffeur…'}"></div>
  <div class="field"><label>Date (1ère occurrence)</label><input id="f-d" type="date" value="${e.date}"></div>
  <div class="row"><div class="field" style="flex:1"><label>Début</label><input id="f-s" type="time" value="${e.start || ''}"></div><div class="field" style="flex:1"><label>Fin</label><input id="f-e" type="time" value="${e.end || ''}"></div></div>
  <div class="field"><label>Répétition</label><select id="f-r">${[['weekly', 'Toutes les semaines'], ['monthly', 'Tous les mois'], ['yearly', 'Tous les ans'], ['none', 'Une seule fois']].map(([k, l]) => `<option value="${k}" ${e.repeat === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="field"><label>À prévoir (optionnel)</label><input id="f-n" value="${esc(e.need || '')}" placeholder="EPI, calculatrice, tenue de sport…"></div>
  ${cat === 'sport' ? '' : `<div class="field"><label>Type</label><select id="f-k">${[['class', '📘 Cours / activité'], ['eval', '📝 Évaluation (rouge)'], ['event', '⭐ Événement (doré)']].map(([k, l]) => `<option value="${k}" ${(e.kind || 'class') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="field"><label>Rattacher des notes / documents (bleu)</label><div class="linkpick" id="f-l">${linkables().map(x => `<button type="button" class="lchip ${(e.links || []).some(l => l.id === x.id) ? 'on' : ''}" data-lk="${x.k}:${x.id}">${x.icon} ${esc(x.title)}</button>`).join('') || '<span class="sub">Aucune note ni document pour l\'instant.</span>'}</div></div>`}
  <div class="row"><button class="btn" id="f-ok">Enregistrer</button><button class="btn ghost" id="f-no">Annuler</button></div>`, sh => {
    $('#f-no', sh).onclick = closeModal;
    $$('.lchip', sh).forEach(b => b.onclick = () => b.classList.toggle('on'));
    $('#f-ok', sh).onclick = () => {
      const title = $('#f-t', sh).value.trim(); if (!title) return toast('Donne un titre');
      const v = { title, date: $('#f-d', sh).value, start: $('#f-s', sh).value, end: $('#f-e', sh).value, repeat: $('#f-r', sh).value, need: $('#f-n', sh).value.trim() };
      if ($('#f-k', sh)) { v.kind = $('#f-k', sh).value; v.links = $$('.lchip.on', sh).map(b => { const [k, id] = b.dataset.lk.split(':'); return { k, id }; }); }
      if (ev) Object.assign(ev, v); else get().events.push({ id: uid(), cat, ...v });
      save(); Sound.play('success'); closeModal(); render(); syncShare();
    };
  });
}
function eventSheet(id, dateStr) {
  const s = get(); let ev = s.events.find(x => x.id === id) || virtualEvents().find(x => x.id === id); if (!ev) return;
  if (ev.cat === 'sport') return sportEventSheet(ev, dateStr);
  if (ev.virtual) return openModal(`<h2>${esc(ev.title)}</h2><p class="sub">${fmtDate(ev.date)}<br>${esc(ev.note || '')}</p><br><div class="row"><button class="btn" id="c-done">✂️ J'y suis allé</button><button class="btn ghost" id="c-x">Fermer</button></div>`, sh => { $('#c-done', sh).onclick = cutDone; $('#c-x', sh).onclick = closeModal; });
  const p = pollFor(ev), cls = ev.source?.startsWith('class:') ? s.classes[ev.source.slice(6)] : null;
  openModal(`<h2>${esc(ev.title)}</h2><p class="sub">${fmtDate(dateStr)} ${ev.start ? '· ' + ev.start + (ev.end ? ' – ' + ev.end : '') : ''}${cls ? ` · 🏫 ${esc(cls.code)} (${esc(scopeLabel(ev.cgrp))})` : ev.source === 'ics' ? ' · 🔗 emploi du temps de la fac' : ev.source && !ev.source.startsWith('class:') ? ` · copié de @${esc(ev.source)}` : ''}</p>${ev.need ? `<p>🎒 ${esc(ev.need)}</p>` : ''}
  <div class="lnks">${(ev.links || []).map(l => linkables().find(x => x.id === l.id)).filter(Boolean).map(x => `<button class="lnk" data-open="${x.k}:${x.id}">${x.icon} ${esc(x.title)} <span>›</span></button>`).join('')}<button class="lnk add" id="e-newnote">＋ Nouvelle note pour ce cours</button></div><br>
  ${p ? pollHTML(p) : cls ? `<div class="field"><label>Question ou note pour ceux qui ont ce cours (${esc(scopeLabel(ev.cgrp))})</label><input id="q-t" placeholder="On a besoin des EPI ?"><div class="row" style="margin-top:8px"><button class="btn sm" id="q-go">🗳 Lancer un vote</button><button class="btn ghost sm" id="q-note">📝 Publier comme note</button></div></div>` : '<p class="sub">💡 Pour poser une question à ta classe sur ce cours, mets-le dans une classe (Social → 📅 Classes).</p>'}
  <div class="row" style="margin-top:12px"><button class="btn ghost sm" id="e-copy">📋 Copier</button>${cls ? '<button class="btn ghost sm" id="e-cls">✏️ Modifier dans la classe</button>' : '<button class="btn ghost sm" id="e-edit">Modifier</button><button class="btn ghost sm" id="e-del">Supprimer</button>'}<button class="btn ghost sm" id="e-x">Fermer</button></div>`, sh => {
    $('#e-x', sh).onclick = closeModal;
    $$('[data-open]', sh).forEach(b => b.onclick = () => { const [k, i] = b.dataset.open.split(':'); closeModal(); if (k === 'note') { go('notes'); openNote(i); } else openBlob(i, s.docs.find(d => d.id === i)?.name); });
    $('#e-newnote', sh).onclick = () => { const n = { id: uid(), mode: 'text', title: `${ev.title} — ${fmtDate(dateStr)}`, body: '', date: dateStr, quick: false, created: Date.now() }; s.notes.push(n); (ev.links ||= []).push({ k: 'note', id: n.id }); save(); closeModal(); go('notes'); openNote(n.id); };
    const ed = $('#e-edit', sh); if (ed) ed.onclick = () => eventForm(ev);
    const ec = $('#e-cls', sh); if (ec) ec.onclick = () => { closeModal(); classEditor(cls.id); };
    $('#e-copy', sh).onclick = () => copySheet(ev, dateStr);
    const edl = $('#e-del', sh); if (edl) edl.onclick = () => { s.events = s.events.filter(x => x.id !== id); save(); closeModal(); renderSched(); syncShare(); };
    const ask = async isNote => {
      const q = $('#q-t', sh).value.trim(); if (!q) return toast(isNote ? 'Écris ta note' : 'Écris ta question');
      try { isNote ? await api.classNote(cls.id, ev.cgrp || ['*'], ev.title, q) : await api.classPoll(cls.id, ev.cgrp || ['*'], ev.title, q); await loadPolls(); Sound.play('success'); toast(isNote ? '📝 Note publiée pour ' + scopeLabel(ev.cgrp) : '🗳 Vote lancé'); closeModal(); renderSched(); } catch (er) { toast('Impossible : ' + er.message); }
    };
    const qg = $('#q-go', sh); if (qg) qg.onclick = () => ask(false);
    const qn = $('#q-note', sh); if (qn) qn.onclick = () => ask(true);
    bindVotes(sh);
  });
}
// copier un cours vers une ou plusieurs dates précises
function copySheet(ev, dateStr) {
  const picked = new Set(); let m0 = parse(dateStr || ev.date); m0 = new Date(m0.getFullYear(), m0.getMonth(), 1);
  const cal = () => {
    const first = (m0.getDay() + 6) % 7, n = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate(), today = iso(new Date());
    let h = '<div class="cpcal">' + ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<b>${x}</b>`).join('') + '<i></i>'.repeat(first);
    for (let d = 1; d <= n; d++) { const k = iso(new Date(m0.getFullYear(), m0.getMonth(), d)); h += `<button type="button" data-cd="${k}" class="${picked.has(k) ? 'on' : ''} ${k === today ? 'today' : ''} ${occursOn(ev, parse(k)) ? 'has' : ''}">${d}</button>`; }
    return h + '</div>';
  };
  openModal(`<h2>📋 Copier « ${esc(ev.title)} »</h2><p class="sub">Touche les jours où tu veux ce cours (${ev.start || ''}${ev.end ? ' – ' + ev.end : ''}). Les jours avec un point l'ont déjà.</p>
  <div class="row" style="justify-content:space-between;margin:10px 0"><button class="btn ghost sm" id="cp-p">‹</button><b id="cp-m"></b><button class="btn ghost sm" id="cp-n">›</button></div><div id="cp-c"></div>
  <div class="row" style="margin-top:14px"><button class="btn" id="cp-ok">Copier</button><button class="btn ghost" id="cp-x">Annuler</button></div>`, sh => {
    const draw = () => { $('#cp-m', sh).textContent = MONTHS[m0.getMonth()] + ' ' + m0.getFullYear(); $('#cp-c', sh).innerHTML = cal(); $('#cp-ok', sh).textContent = picked.size ? `Copier sur ${picked.size} jour${picked.size > 1 ? 's' : ''}` : 'Choisis des jours'; };
    $('#cp-p', sh).onclick = () => { m0 = new Date(m0.getFullYear(), m0.getMonth() - 1, 1); draw(); };
    $('#cp-n', sh).onclick = () => { m0 = new Date(m0.getFullYear(), m0.getMonth() + 1, 1); draw(); };
    $('#cp-c', sh).onclick = e => { const b = e.target.closest('[data-cd]'); if (!b) return; const k = b.dataset.cd; picked.has(k) ? picked.delete(k) : picked.add(k); Sound.play('tap'); draw(); };
    $('#cp-x', sh).onclick = closeModal;
    $('#cp-ok', sh).onclick = () => {
      if (!picked.size) return toast('Touche au moins un jour');
      const { id, virtual, ...rest } = ev; picked.forEach(k => get().events.push({ ...rest, id: uid(), date: k, repeat: 'none', links: [...(ev.links || [])] }));
      save(); Sound.play('success'); toast(`Copié sur ${picked.size} jour${picked.size > 1 ? 's' : ''} ✓`); closeModal(); renderSched(); syncShare();
    };
    draw();
  });
}
async function syncShare() { /* la copie depuis le profil n'existe plus : tout passe par les classes */ }

// ---------- votes ----------
function pendingVotes() { return ui.polls.some(p => !p.yes.includes(get().profile.handle) && !p.no.includes(get().profile.handle)); }
async function loadPolls() { await loadClassFeed(); }
function pollHTML(p) {
  const me = get().profile.handle, t = p.yes.length + p.no.length || 1, mine = p.yes.includes(me) ? 'y' : p.no.includes(me) ? 'n' : '';
  return `<div class="glass" style="padding:14px;border-radius:22px;margin-bottom:10px" data-poll="${p.id}"><b>🗳 ${esc(p.question)}</b><div class="sub">${p.code ? '🏫 ' + esc(p.code) + ' · pour ' + esc(scopeOf(p.scope)) : ''}${p.eventKey ? ' · cours : ' + esc(p.eventKey) : ''}${p.author ? ' · par @' + esc(p.author) : ''}</div>
  <div class="bar"><i class="y" style="width:${p.yes.length / t * 100}%"></i><i class="n" style="width:${p.no.length / t * 100}%"></i></div>
  <div class="row"><button class="btn sm ${mine === 'y' ? '' : 'ghost'}" data-vote="1">👍 Oui (${p.yes.length})</button><button class="btn sm ${mine === 'n' ? '' : 'ghost'}" data-vote="0">👎 Non (${p.no.length})</button></div></div>`;
}
function bindVotes(root) {
  $$('[data-vote]', root).forEach(b => b.onclick = async () => {
    const id = b.closest('[data-poll]').dataset.poll; Sound.play('vote');
    try { await api.vote(id, b.dataset.vote === '1'); await loadPolls(); const box = b.closest('[data-poll]'); const p = ui.polls.find(x => x.id === id); if (p) { box.outerHTML = pollHTML(p); bindVotes(root); } if (ui.tab === 'sched') renderSched(); } catch (er) { toast(er.message); }
  });
}

// ---------- notes ----------
function noteCard(n) {
  const holdable = n.origin ? 'data-origin="1"' : '';
  return `<div class="card" data-note="${n.id}" ${holdable}><i class="bdg">${n.origin ? '📥' : n.mode === 'note' ? '⚡' : '📝'}</i><h3>${n.origin ? '📥 ' : n.mode === 'note' ? '⚡ ' : '📝 '}${esc(n.title || (n.body || '').split('\n')[0].slice(0, 40) || 'Sans titre')}</h3><p>${esc((n.body || '').slice(0, 220))}</p><div class="meta">${n.date ? `<span class="chip">📅 ${fmtDate(n.date)}</span>` : ''}${n.quick ? '<span class="chip">⚡ rapide</span>' : ''}${n.quick && !n.date && !n.stop ? '<span class="chip">🌙 chaque soir</span>' : ''}${n.origin ? `<span class="chip">${esc(n.origin.app)}</span>` : ''}${n.blob ? '<span class="chip">📎 fichier</span>' : ''}</div></div>`;
}
const NOTES_F = [['all', '🗂 Tout afficher', 'Notes, cours et documents'], ['note', '⚡ Notes rapides', 'Petites choses à retenir'], ['text', '📝 Notes de cours', 'Cours, leçons, textes longs'], ['doc', '📎 Documents', 'PDF, photos, fichiers Word…']];
const NOTES_P = [['all', 'Tout'], ['note', '⚡ Rapides'], ['text', '📝 Cours'], ['doc', '📎 Docs']];
function renderNotes() {
  const P = $('#p-notes'), s = get(), f = ui.nFilt || 'all';
  if (ui.nView !== 'list') {
    let dr = {}; try { dr = JSON.parse(localStorage.getItem('re-uuind:ndraft') || '{}'); } catch { /* */ }
    P.innerHTML = topbar('Notes', `<button class="fbtn" data-nlist>📚 Mes notes (${s.notes.length + s.docs.length})</button>`) + `<div class="glass panel nwrite"><input id="nw-t" placeholder="Titre (facultatif)" value="${esc(dr.t || '')}" maxlength="80"><textarea id="nw-b" placeholder="Écris ici…">${esc(dr.b || '')}</textarea><div class="row"><button class="btn ghost sm" data-nclear>Effacer</button><span class="grow"></span><button class="btn" data-nsave>✓ Enregistrer</button></div></div>`;
    if (matchMedia('(pointer:fine)').matches) setTimeout(() => $('#nw-b')?.focus(), 60);
    return;
  }
  const notes = s.notes.filter(n => f === 'all' || f === n.mode).map(n => ({ t: n.created || 0, h: noteCard(n) }));
  const docs = f === 'all' || f === 'doc' ? s.docs.map(d => ({ t: d.added || d.created || 0, h: `<div class="card" data-doc="${d.id}"><i class="bdg">${docIcon(d)}</i><h3>${docIcon(d)} ${esc(d.name)}</h3><div class="meta"><span class="chip">${esc(d.tag || 'Document')}</span><span class="chip">${(d.size / 1024).toFixed(0)} Ko</span></div></div>` })) : [];
  const items = (f === 'doc' ? docs : [...notes, ...docs]).sort((a, b) => b.t - a.t);
  const empty = { all: 'Rien pour l\'instant.<br>Touche <b>＋</b> pour écrire une note ou ajouter un document.', note: 'Aucune note rapide.', text: 'Aucune note de cours.', doc: 'Aucun document.<br>Touche <b>＋</b> → « Ajouter un fichier ».' }[f];
  P.innerHTML = topbar('Notes', '<button class="fbtn" data-nback>✏️ Écrire</button>') + `<div class="pills">${NOTES_P.map(([k, l]) => `<button class="pill sm ${f === k ? 'on' : ''}" data-nf="${k}">${l}</button>`).join('')}</div><div class="glass panel" style="position:relative;overflow:hidden"><div class="scroll">${items.length ? '<div class="cards">' + items.map(x => x.h).join('') + '</div>' : `<div class="empty"><big>📝</big>${empty}</div>`}</div><button class="fab" data-nadd aria-label="Ajouter">+</button><div class="editor" id="editor"></div></div>`;
}
$('#p-notes').addEventListener('input', e => { if (e.target.id === 'nw-t' || e.target.id === 'nw-b') localStorage.setItem('re-uuind:ndraft', JSON.stringify({ t: $('#nw-t').value, b: $('#nw-b').value })); });
function noteSaveSheet() {
  const t = $('#nw-t').value.trim(), b = $('#nw-b').value.trim(); if (!t && !b) return toast('Écris quelque chose');
  let kind = 'text';
  openModal(`<h2>Enregistrer</h2><div class="field"><label>Où ?</label><div class="gchips"><button class="gchip on" data-nk="text">📝 Mes notes</button><button class="gchip" data-nk="note">⚡ Note rapide (agenda)</button></div></div>
  <div id="ns-q" style="display:none"><div class="field"><label>Date (facultatif)</label><input id="ns-d" type="date"></div><p class="sub">Sans date : je te la rappelle chaque soir en rentrant, jusqu'à ce que tu coches « ne plus me le rappeler ».</p></div><br>
  <div class="row"><button class="btn" id="ns-ok">✓ Enregistrer</button><button class="btn ghost" id="ns-x">Annuler</button></div>`, sh => {
    $$('[data-nk]', sh).forEach(x => x.onclick = () => { kind = x.dataset.nk; $$('[data-nk]', sh).forEach(y => y.classList.toggle('on', y === x)); $('#ns-q', sh).style.display = kind === 'note' ? 'block' : 'none'; Sound.play('tap'); });
    $('#ns-x', sh).onclick = closeModal;
    $('#ns-ok', sh).onclick = () => {
      const date = kind === 'note' ? $('#ns-d', sh).value || null : null;
      get().notes.push({ id: uid(), mode: kind, title: t, body: $('#nw-b').value, date, quick: kind === 'note', evening: kind === 'note' && !date, created: Date.now() });
      localStorage.removeItem('re-uuind:ndraft'); save(); closeModal(); Sound.play('success'); toast(kind === 'note' ? (date ? '⚡ Rappel enregistré' : '⚡ Rappel enregistré : chaque soir') : 'Note enregistrée ✓'); renderNotes();
    };
  });
}
const docIcon = d => /pdf/.test(d.type) ? '📕' : /image/.test(d.type) ? '🖼' : /word|doc/.test(d.type) ? '📘' : '📄';
function quickDateVal(k) { return iso(k === 'today' ? new Date() : addDays(new Date(), 1)); }
$('#p-notes').addEventListener('click', e => {
  const t = e.target;
  const nf = t.closest('[data-nf]'); if (nf) { ui.nFilt = nf.dataset.nf; Sound.play('tap'); return renderNotes(); }
  if (t.closest('[data-nlist]')) { ui.nView = 'list'; return renderNotes(); }
  if (t.closest('[data-nback]')) { ui.nView = 'write'; return renderNotes(); }
  if (t.closest('[data-nclear]')) { localStorage.removeItem('re-uuind:ndraft'); return renderNotes(); }
  if (t.closest('[data-nsave]')) return noteSaveSheet();
  if (t.closest('[data-nadd]')) return pickSheet('Ajouter', [['write', '✏️ Écrire une note', 'Tu choisiras le style en l\'enregistrant'], ['file', '📎 Ajouter un fichier', 'PDF, photo, Word… (gardé sur cet appareil et ton compte)'], ['import', '📥 Importer d\'une autre app', 'Samsung Notes, Google Keep, Notes Xiaomi…']], '', k => k === 'write' ? (ui.nView = 'write', renderNotes()) : k === 'file' ? addDocs() : importFlow());
  const dc = t.closest('[data-doc]'); if (dc) return docSheet(dc.dataset.doc);
  const n = t.closest('[data-note]'); if (n && !n.dataset.justheld) return openNote(n.dataset.note);
});
function addQuickNote() {
  const body = $('#qn-t').value.trim(), date = $('#qn-d').value; if (!body) return toast('Écris quelque chose');
  const n = { id: uid(), mode: 'note', title: '', body, date: date || null, quick: false, created: Date.now() };
  get().notes.push(n); save();
  if (!date) { Sound.play('pop'); toast('Note ajoutée'); return renderNotes(); }
  openModal(`<h2>📅 Pour le ${fmtDate(date)}</h2><p class="sub">Veux-tu la reporter dans le volet rapide de ton emploi du temps pour qu'on te la rappelle ?</p><br><div class="row"><button class="btn" id="yes">⚡ Oui, reporter</button><button class="btn ghost" id="no">Non, garder ici</button></div>`, sh => {
    $('#yes', sh).onclick = () => { n.quick = true; save(); Sound.play('success'); closeModal(); renderNotes(); toast('Ajoutée au volet rapide ⚡'); };
    $('#no', sh).onclick = () => { closeModal(); renderNotes(); };
  });
}
// éditeur plein panneau
let cur = null;
function openNote(id, preset) {
  const s = get(), n = preset || (id ? s.notes.find(x => x.id === id) : { id: uid(), mode: 'text', title: '', body: '', created: Date.now(), isNew: true });
  if (!n) return; cur = n;
  if (ui.tab !== 'notes') { ui.tab = 'notes'; go('notes'); }
  if (ui.nView !== 'list') { ui.nView = 'list'; renderNotes(); }
  let ed = $('#editor'); if (!ed) { renderNotes(); ed = $('#editor'); } if (!ed) return;
  ed.innerHTML = `<div class="row"><input id="ed-t" placeholder="Titre" value="${esc(n.title)}" style="flex:1;font-weight:800"><button class="btn sm" id="ed-ok">✓ Fermer</button></div>
  <textarea id="ed-b" placeholder="Écris ton cours, une leçon, une évaluation…">${esc(n.body)}</textarea>
  <div class="row">${n.blob ? '<button class="btn ghost sm" id="ed-file">📎 Ouvrir le fichier</button>' : ''}${n.origin ? `<button class="btn ghost sm" id="ed-orig">↗ Ouvrir dans ${esc(n.origin.app)}</button>` : ''}<input id="ed-d" type="date" style="width:auto" value="${n.date || ''}" title="Date de rappel"><label class="chip"><input id="ed-q" type="checkbox" style="width:auto" ${n.quick ? 'checked' : ''}> 🔔 Me le rappeler dans l'agenda</label>${n.isNew ? '' : `<select id="ed-m" style="width:auto"><option value="note" ${n.mode === 'note' ? 'selected' : ''}>⚡ Note rapide</option><option value="text" ${n.mode !== 'note' ? 'selected' : ''}>📝 Note de cours</option></select>`}<div class="grow"></div>${n.isNew ? '' : '<button class="btn ghost sm" id="ed-del">Supprimer</button>'}</div>`;
  ed.classList.add('on'); Sound.play('open');
  $('#ed-ok').onclick = () => {
    if (!n.isNew) { saveEditor(); return closeEditor(); }
    if (!$('#ed-t').value.trim() && !$('#ed-b').value.trim()) return closeEditor(true);
    pickSheet('Enregistrer comme…', [['note', '⚡ Note rapide', 'Une petite chose à retenir'], ['text', '📝 Note de cours', 'Cours, leçon, texte long']], n.mode, k => { n.mode = k; saveEditor(); closeEditor(true); Sound.play('success'); toast('Note enregistrée ✓'); });
  };
  const del = $('#ed-del'); if (del) del.onclick = () => { s.notes = s.notes.filter(x => x.id !== n.id); S.delBlob(n.id).catch(() => {}); save(); cur = null; closeEditor(true); };
  const f = $('#ed-file'); if (f) f.onclick = () => openBlob(n.id, n.blobName);
  const o = $('#ed-orig'); if (o) o.onclick = () => openOriginal(n);
}
function saveEditor() {
  if (!cur) return; const n = cur, s = get();
  n.title = $('#ed-t').value.trim(); n.body = $('#ed-b').value; n.date = $('#ed-d').value || null; n.quick = $('#ed-q').checked; if ($('#ed-m')) n.mode = $('#ed-m').value; n.evening = !!(n.quick && !n.date);
  if (n.isNew) { if (!n.title && !n.body) return; delete n.isNew; s.notes.push(n); }
  save();
}
function closeEditor(skip) { const ed = $('#editor'); if (!ed || !ed.classList.contains('on')) return; if (!skip && cur) saveEditor(); ed.classList.remove('on'); cur = null; Sound.play('back'); render(); }
// appui long -> ouvre l'app d'origine
let holdT, held = false;
document.addEventListener('pointerdown', e => {
  const c = e.target.closest('.card[data-origin]'); if (!c) return; held = false;
  holdT = setTimeout(() => { held = true; c.classList.add('holding'); c.dataset.justheld = '1'; Sound.play('hold'); const n = get().notes.find(x => x.id === c.dataset.note); setTimeout(() => { openOriginal(n); c.classList.remove('holding'); setTimeout(() => delete c.dataset.justheld, 300); }, 520); }, 480);
});
['pointerup', 'pointerleave', 'pointercancel', 'scroll'].forEach(ev => document.addEventListener(ev, () => clearTimeout(holdT), true));
function openOriginal(n) {
  if (!n || !n.origin) return toast('Cette note a été créée ici.');
  const T = window.__TAURI__, uri = n.origin.uri;
  if (uri && T?.core) { T.core.invoke('open_original', { uri, app: n.origin.app }).catch(() => toast(`Ouvre ${n.origin.app} pour modifier cette note.`)); }
  else if (n.blob) openBlob(n.id, n.blobName);
  else toast(`Cette note a été importée depuis ${n.origin.app} : modifie-la directement ici.`);
}
// import
const APPS = { sdocx: 'Samsung Notes', sdoc: 'Samsung Notes', snb: 'Samsung Notes', spd: 'Samsung Notes', html: 'Google Keep / Notes', json: 'Google Keep', md: 'Markdown', txt: 'Bloc-notes', pdf: 'PDF', png: 'Dessin', jpg: 'Dessin', jpeg: 'Dessin', webp: 'Dessin', note: 'Notes (Xiaomi/Oppo)', docx: 'Word' };
function importFlow() {
  const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.txt,.md,.html,.json,.pdf,.png,.jpg,.jpeg,.webp,.sdocx,.sdoc,.snb,.spd,.note,.docx' });
  inp.onchange = () => { const files = [...inp.files]; if (!files.length) return; chooseImport(files); };
  inp.click();
}
function chooseImport(files) {
  openModal(`<h2>📥 ${files.length} note${files.length > 1 ? 's' : ''} trouvée${files.length > 1 ? 's' : ''}</h2><p class="sub">Tout transférer, ou seulement certaines ?</p><br>
  <div id="imp-l">${files.map((f, i) => `<label class="opt" style="cursor:pointer"><input type="checkbox" data-i="${i}" checked style="width:auto"><span><b>${esc(f.name)}</b><br><small>${esc(APPS[ext(f.name)] || 'Fichier')} · ${(f.size / 1024).toFixed(0)} Ko</small></span></label>`).join('')}</div>
  <div class="row"><button class="btn" id="imp-go">Importer la sélection</button><button class="btn ghost" id="imp-all">Tout importer</button></div>`, sh => {
    const run = async all => { const pick = files.filter((_, i) => all || $(`[data-i="${i}"]`, sh).checked); closeModal(); await doImport(pick); };
    $('#imp-go', sh).onclick = () => run(false); $('#imp-all', sh).onclick = () => run(true);
  });
}
const ext = n => (n.split('.').pop() || '').toLowerCase();
async function doImport(files) {
  let k = 0;
  for (const f of files) {
    const e = ext(f.name), app = APPS[e] || 'Fichier', n = { id: uid(), mode: 'text', title: f.name.replace(/\.[^.]+$/, ''), body: '', created: Date.now(), origin: { app, uri: null, name: f.name } };
    if (['txt', 'md', 'json', 'html'].includes(e)) {
      let t = await f.text();
      if (e === 'html') t = new DOMParser().parseFromString(t, 'text/html').body.innerText || t;
      if (e === 'json') { try { const j = JSON.parse(t); t = [j.title, j.textContent || j.text || j.content].filter(Boolean).join('\n\n') || t; if (j.title) n.title = j.title; } catch { /* brut */ } }
      n.body = t;
    } else { await S.putBlob(n.id, f); n.blob = true; n.blobName = f.name; n.body = `(${app} — ${f.name})`; }
    get().notes.push(n); k++;
  }
  save(); Sound.play('success'); toast(`${k} note${k > 1 ? 's' : ''} importée${k > 1 ? 's' : ''} ✓`); ui.nView = 'list'; renderNotes();
}
async function openBlob(id, name) { let b; try { b = await ensureBlob(get().docs.find(x => x.id === id) || get().notes.find(x => x.id === id) || { id }); } catch (er) { return toast('Téléchargement impossible : ' + er.message); } if (!b) return toast('Fichier introuvable'); openViewer(b, name); }
// ---------- lecteur de fichiers intégré (PDF, images, texte, Word) : marche aussi sur Android ----------
const isTauri = () => !!window.__TAURI__?.core;
const extOf = n => ((n || '').split('.').pop() || '').toLowerCase();
async function saveToDevice(b, name) {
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
function openViewer(b, name) {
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
window.__openViewer = openViewer; window.__go = (t, st) => { if (st) ui.sTab = st; go(t); };
// long terme
function addDocs() {
  const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
  inp.onchange = async () => { for (const f of inp.files) { const id = uid(); await S.putBlob(id, f); get().docs.push({ id, name: f.name, type: f.type || '', size: f.size, tag: 'Document', added: Date.now() }); } save(); Sound.play('success'); renderNotes(); };
  inp.click();
}
function docSheet(id) {
  const d = get().docs.find(x => x.id === id); if (!d) return;
  openModal(`<h2>${docIcon(d)} ${esc(d.name)}</h2><div class="field" style="margin-top:12px"><label>Catégorie</label><select id="d-tag">${['Document', 'Santé', 'Administratif', 'Stage / École', 'Banque / Assurance', 'Autre'].map(t => `<option ${d.tag === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div><div class="row"><button class="btn" id="d-open">Ouvrir</button><button class="btn ghost" id="d-del">Supprimer</button></div>`, sh => {
    $('#d-tag', sh).onchange = ev => { d.tag = ev.target.value; save(); };
    $('#d-open', sh).onclick = () => openBlob(id, d.name);
    $('#d-del', sh).onclick = async () => { get().docs = get().docs.filter(x => x.id !== id); await S.delBlob(id); save(); closeModal(); renderNotes(); };
  });
}

// ---------- social (façon Instagram) ----------
const isOn = u => u && (u.me || (u.seen && Date.now() - u.seen < 150000));
const lastSeen = u => isOn(u) ? 'en ligne' : u.seen ? 'vu ' + timeAgo(u.seen) : 'hors ligne';
const dot = u => `<i class="onl ${isOn(u) ? 'on' : ''}"></i>`;
const avatar = (u, cls = '') => u.avatar ? `<div class="av photo ${cls}"><img src="${u.avatar}" alt="">${dot(u)}</div>` : `<div class="av ${cls}" style="background:${u.color && u.color !== '#fff' ? u.color : 'rgba(255,255,255,.45)'}">${u.emoji || '🙂'}${dot(u)}</div>`;
const tipHTML = (k, html) => (get().settings.tipsOff || []).includes(k) ? '' : `<div class="tip"><button class="tipx" data-tipx="${k}" aria-label="Masquer">✕</button>${html}</div>`;
// ========== CLASSES : emplois du temps partagés par groupe (ex. GCCB1 → A1 A2 B1 B2) ==========
const KINDS = [['cours', '📘 Cours'], ['eval', '🔴 Évaluation'], ['event', '⭐ Évènement']];
const scopeLabel = g => !g || g.includes('*') ? 'toute la classe' : g.join(' + ');
const scopeOf = sc => !sc || sc === '*' ? 'toute la classe' : sc.split(',').filter(Boolean).join(' + ');
const myClasses = () => Object.values(get().classes || {});
const evOfGroup = (c, g = c.grp) => (c.events || []).filter(e => !g || e.grp.includes('*') || e.grp.includes(g));
// met (ou retire) les cours d'une classe dans « mon emploi du temps pro »
function syncClassToSched(c) {
  const s = get(), src = 'class:' + c.id, old = new Map(s.events.filter(e => e.source === src).map(e => [e.id, e]));
  s.events = s.events.filter(e => e.source !== src);
  if (c.use && c.id) evOfGroup(c).forEach(e => { const id = 'c' + c.id.slice(0, 6) + e.id; s.events.push({ id, cat: 'pro', title: e.title, date: e.date, start: e.start, end: e.end, repeat: e.repeat, kind: e.kind === 'cours' ? '' : e.kind, need: e.room ? '📍 ' + e.room : '', source: src, cgrp: e.grp, links: old.get(id)?.links || [] }); });
}
function evSummary(e) { const d = parse(e.date); return `${DAYS[(d.getDay() + 6) % 7]} ${d.getDate()}/${d.getMonth() + 1}${e.start ? ' · ' + e.start + (e.end ? '–' + e.end : '') : ''}${e.repeat === 'weekly' ? ' · chaque semaine' : ''}`; }
function diffSummary(a, b) {
  const k = e => e.title + '|' + e.date + '|' + e.start, A = new Map(a.map(e => [e.id, e])), B = new Map(b.map(e => [e.id, e])), out = [];
  b.forEach(e => { const o = A.get(e.id); if (!o) out.push(`＋ ${e.title} (${evSummary(e)}, ${scopeLabel(e.grp)})`); else if (k(o) !== k(e) || o.end !== e.end || o.kind !== e.kind || o.room !== e.room || o.grp.join() !== e.grp.join()) out.push(`✎ ${e.title} → ${evSummary(e)}${e.kind === 'eval' ? ' · évaluation' : ''}`); });
  a.forEach(e => { if (!B.has(e.id)) out.push(`－ ${e.title} (${evSummary(e)})`); });
  return out;
}
// --- mises à jour : versions officielles + propositions d'amis ---
async function loadClassUpdates() {
  if (!online() || !get().profile.token) return;
  const s = get(); let srv = [], props = [];
  try { [srv, props] = await Promise.all([api.myClasses(Object.values(s.classes || {}).filter(c => c.use).map(c => c.id)), api.proposals(0)]); } catch { return; }
  const ups = [];
  for (const c of srv) {
    const loc = s.classes[c.id];
    if (loc && c.ade && !loc.use) continue;
    if (loc && c.ade && c.ver > (loc.ver || 0)) { try { const f = await api.classGet(c.id, true); Object.assign(loc, { code: f.code, name: f.name, groups: f.groups, events: f.events, ver: f.ver }); syncClassToSched(loc); save(); } catch { /* réessaie plus tard */ } continue; }
    if (loc && c.owner !== s.profile.handle && c.ver > (loc.ver || 0)) { const off = props.find(p => p.classId === c.id && p.official); ups.push({ key: 'v' + c.id + ':' + c.ver, type: 'official', classId: c.id, code: c.code, author: c.owner, msg: off?.msg || '', ver: c.ver }); }
  }
  props.filter(p => !p.official && s.classes[p.classId]).forEach(p => ups.push({ key: 'p' + p.id, type: 'prop', classId: p.classId, code: p.code, author: p.author, msg: p.msg, events: p.events, t: p.t }));
  ui.classUps = ups.filter(u => !s.dismissed.includes(u.key));
  renderRail();
}
const updBanner = () => (ui.classUps || []).length ? `<button class="updbar" data-ups>🔔 ${ui.classUps.length} mise${ui.classUps.length > 1 ? 's' : ''} à jour d'emploi du temps de classe — <u>voir</u></button>` : '';
function dismissUp(u) { const s = get(); s.dismissed = [...s.dismissed.slice(-150), u.key]; ui.classUps = ui.classUps.filter(x => x.key !== u.key); save(); }
function updatesSheet() {
  const draw = sh => {
    const list = ui.classUps || [];
    sh.innerHTML = `<h2>🔔 Mises à jour de classe</h2><p class="sub">Tu choisis : appliquer la mise à jour à ton emploi du temps, ou l'ignorer.</p><br>${list.map((u, i) => {
      const c = get().classes[u.classId], lines = u.type === 'prop' ? diffSummary(c?.events || [], u.events) : [];
      return `<div class="glass upcard"><b>${u.type === 'official' ? '📢 Version officielle' : '📨 Proposition'} · ${esc(u.code)}</b><div class="sub">par @${esc(u.author)}${u.msg ? ' — « ' + esc(u.msg) + ' »' : ''}</div>${lines.length ? `<ul class="dif">${lines.slice(0, 8).map(l => `<li>${esc(l)}</li>`).join('')}${lines.length > 8 ? `<li>… et ${lines.length - 8} autres</li>` : ''}</ul>` : u.type === 'prop' ? '<div class="sub">Aucun changement par rapport à ta version.</div>' : ''}
      <div class="row"><button class="btn sm" data-uok="${i}">✓ Appliquer</button><button class="btn ghost sm" data-uno="${i}">Ignorer</button></div></div>`;
    }).join('') || '<div class="empty"><big>✅</big>Tout est à jour.</div>'}<br><button class="btn ghost" id="u-x">Fermer</button>`;
    $('#u-x', sh).onclick = closeModal;
    $$('[data-uno]', sh).forEach(b => b.onclick = () => { dismissUp(list[+b.dataset.uno]); draw(sh); renderSched(); });
    $$('[data-uok]', sh).forEach(b => b.onclick = async () => {
      const u = list[+b.dataset.uok], c = get().classes[u.classId]; if (!c) return;
      try {
        if (u.type === 'official') { const f = await api.classGet(u.classId); Object.assign(c, { code: f.code, name: f.name, groups: f.groups, events: f.events, ver: f.ver }); }
        else { c.events = u.events; if (c.owner === get().profile.handle) { const r = await api.classUpdate(c.id, { code: c.code, name: c.name, groups: c.groups, events: c.events, notify: true, msg: `Proposition de @${u.author} acceptée` + (u.msg ? ' : ' + u.msg : '') }); c.ver = r.ver; } }
        syncClassToSched(c); dismissUp(u); Sound.play('success'); toast('✓ ' + c.code + ' mis à jour'); draw(sh); renderSched();
      } catch (er) { toast('Impossible : ' + er.message); }
    });
  };
  openModal('', draw);
}
// --- rejoindre une classe (depuis un post ou un code) ---
async function joinClassFlow(id) {
  let c; try { c = await api.classGet(id); } catch (er) { return toast(er.message); }
  const s = get(); let grp = c.myGrp || s.classes[id]?.grp || null;
  openModal(`<h2>📅 ${esc(c.code)}</h2><p class="sub">${esc(c.name || '')}${c.name ? ' · ' : ''}créée par @${esc(c.owner)} · ${c.events.length} cours · ${c.members} membre${c.members > 1 ? 's' : ''}</p><br>
  <div class="field"><label>Tu es dans quel groupe ?</label><div class="gchips" id="j-g">${c.groups.map(g => `<button class="gchip ${grp === g ? 'on' : ''}" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div><small class="sub">Tu recevras les cours de ton groupe, ceux partagés avec ton groupe et ceux de toute la classe. Les notes et votes d'un cours ne sont vus que par ceux qui l'ont.</small></div>
  <label class="opt"><input type="checkbox" id="j-use" checked style="width:auto"><span><b>Ajouter ces cours à mon emploi du temps pro</b><br><small>Sinon, la classe est juste gardée dans Social → Classes.</small></span></label>
  <div id="j-prev" class="sub" style="margin:8px 0"></div><div class="row"><button class="btn" id="j-ok">Rejoindre</button><button class="btn ghost" id="j-x">Annuler</button></div>`, sh => {
    const prev = () => { $('#j-prev', sh).textContent = grp ? `${evOfGroup({ events: c.events, grp }).length} cours pour le groupe ${grp}` : 'Choisis ton groupe'; };
    $('#j-g', sh).onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; grp = b.dataset.g; $$('.gchip', sh).forEach(x => x.classList.toggle('on', x === b)); Sound.play('tap'); prev(); };
    prev(); $('#j-x', sh).onclick = closeModal;
    $('#j-ok', sh).onclick = async () => {
      if (!grp) return toast('Choisis ton groupe');
      try { await api.classJoin(id, grp); } catch (er) { return toast('Impossible : ' + er.message); }
      s.classes[id] = { id, code: c.code, name: c.name, groups: c.groups, owner: c.owner, ver: c.ver, events: c.events, grp, use: $('#j-use', sh).checked };
      syncClassToSched(s.classes[id]); save(); Sound.play('success'); toast(`✓ Tu as rejoint ${c.code} (${grp})`); closeModal(); render(); loadClassFeed();
    };
  });
}
// --- éditeur d'emploi du temps de classe ---
function classEditor(id) {
  const s = get(), me = s.profile.handle, src = id ? s.classes[id] : null;
  const c = src ? structuredClone(src) : { id: null, code: '', name: '', groups: ['A1', 'A2', 'B1', 'B2'], owner: me, ver: 0, events: [], grp: null, use: true };
  const owner = c.owner === me; let view = 'list', filt = '', cur = null, dirty = false, feeds = {}, feedsDirty = false;
  if (owner && c.id && online()) api.classFeedsGet(c.id).then(r => { if (feedsDirty) return; r.forEach(f => feeds[f.grp] = f.url); const sh = $('.sheet'); if (sh && view === 'list' && $('#c-code', sh)) { const op = $('#c-adebox', sh)?.open; drawRef(sh); if (op || r.length) { const d = $('#c-adebox', sh); if (d) d.open = true; } } }).catch(() => {});
  let drawRef;
  const draw = drawRef = sh => {
    if (view === 'form') return drawForm(sh);
    const list = c.events.filter(e => !filt || e.grp.includes('*') || e.grp.includes(filt)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    sh.innerHTML = `<h2>📅 ${c.id ? 'Éditeur · ' + esc(c.code) : 'Nouvelle classe'}</h2><p class="sub">${owner ? 'Fais l\'emploi du temps une seule fois pour toute la classe. Pour chaque cours, choisis quels groupes l\'ont.' : `Classe de @${esc(c.owner)}. Tes modifications restent chez toi, et tu peux les proposer à tes amis de la classe.`}</p><br>
    <div class="grid2"><div class="field"><label>Nom court (repère pour les autres)</label><input id="c-code" value="${esc(c.code)}" placeholder="GCCB1" ${owner ? '' : 'disabled'}></div><div class="field"><label>Description</label><input id="c-name" value="${esc(c.name || '')}" placeholder="Génie civil 1re année" ${owner ? '' : 'disabled'}></div></div>
    <div class="field"><label>Groupes de la classe</label><div class="gchips">${c.groups.map((g, i) => `<span class="gchip on">${esc(g)}${owner ? `<button data-gdel="${i}" aria-label="Retirer">✕</button>` : ''}</span>`).join('')}${owner ? '<input id="c-gadd" class="gadd" placeholder="+ groupe" maxlength="12">' : ''}</div></div>
    <div class="grid2"><div class="field"><label>Mon groupe</label><select id="c-me"><option value="">${owner ? 'Aucun (je vois tout)' : '—'}</option>${c.groups.map(g => `<option ${c.grp === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></div>
    <label class="opt" style="align-self:end"><input type="checkbox" id="c-use" ${c.use ? 'checked' : ''} style="width:auto"><span><b>Actif · dans mon emploi du temps</b><br><small>Décoche pour juste la créer / la partager. Les liens ADE ne sont lus que quand c'est actif.</small></span></label></div>
    <div class="row" style="margin:6px 0 10px;flex-wrap:wrap"><span class="sub">Voir :</span><button class="pill sm ${filt ? '' : 'on'}" data-f="">Tous</button>${c.groups.map(g => `<button class="pill sm ${filt === g ? 'on' : ''}" data-f="${esc(g)}">${esc(g)}</button>`).join('')}</div>
    <div class="cedlist">${list.map(e => `<button class="cedrow k-${e.kind}" data-ce="${e.id}"><b>${esc(e.title)}</b><span>${evSummary(e)}${e.room ? ' · 📍' + esc(e.room) : ''}</span><i>${e.ade ? '🔗 ' : ''}${esc(scopeLabel(e.grp))}</i></button>`).join('') || `<div class="empty" style="padding:18px"><big>🗓</big>Aucun cours${filt ? ' pour ' + esc(filt) : ''}.<br>Ajoute le premier ou importe tes cours pro.</div>`}</div>
    <div class="row" style="margin-top:10px;flex-wrap:wrap"><button class="btn sm" id="c-add">＋ Ajouter un cours</button><button class="btn ghost sm" id="c-imp">📥 Importer mes cours pro</button></div>
    ${owner ? `<details class="sec" id="c-adebox"><summary>🔗 Synchro ADE (lien de la fac)${Object.keys(feeds).length ? ' · reliée' : ''}</summary><p class="sub">Colle le lien d'export ADE de chaque groupe : l'emploi du temps se met à jour tout seul pour les membres qui l'ont <b>actif</b> (toutes les 2 h environ). Sur ADE : ouvre le groupe → <b>Exporter vers agenda</b> → toute l'année → générer l'URL.</p>
      ${c.groups.map(g => `<div class="field"><label>Groupe ${esc(g)}</label><input data-fg="${esc(g)}" value="${esc(feeds[g] || '')}" placeholder="Lien ADE du groupe ${esc(g)}" autocapitalize="off"></div>`).join('')}<div class="field"><label>Ou un seul lien pour toute la classe</label><input data-fg="*" value="${esc(feeds['*'] || '')}" placeholder="facultatif" autocapitalize="off"></div></details>` : ''}
    <hr class="sep">${owner ? `<label class="opt"><input type="checkbox" id="c-not" ${c.id ? 'checked' : ''} style="width:auto"><span><b>🔔 Prévenir les membres</b><br><small>Ils verront « mise à jour disponible » et choisiront de l'appliquer.</small></span></label>` : ''}
    <div class="field"><label>Message (facultatif)</label><input id="c-msg" placeholder="${owner ? 'Ex : salle changée pour le TP' : 'Ex : éval de maths ajoutée pour B1'}"></div>
    <div class="row" style="flex-wrap:wrap">${owner ? `<button class="btn" id="c-save">${c.id ? '💾 Enregistrer' : '✓ Créer la classe'}</button>` : '<button class="btn" id="c-prop">📨 Proposer aux autres</button><button class="btn ghost" id="c-keep">✓ Garder pour moi</button>'}${c.id ? '<button class="btn ghost" id="c-share">📤 Partager dans le fil</button>' : ''}<button class="btn ghost" id="c-x">Fermer</button></div>
    ${c.id ? `<p class="sub" style="margin-top:10px">Code de la classe : <b class="sel">${c.id}</b> (pour la rejoindre sans passer par le fil)</p>` : ''}`;
    const readHead = () => { if (owner) { c.code = $('#c-code', sh).value.trim().slice(0, 20); c.name = $('#c-name', sh).value.trim().slice(0, 80); } c.grp = $('#c-me', sh).value || null; c.use = $('#c-use', sh).checked; $$('[data-fg]', sh).forEach(i => { const v = i.value.trim(); if ((feeds[i.dataset.fg] || '') !== v) { feedsDirty = true; if (v) feeds[i.dataset.fg] = v; else delete feeds[i.dataset.fg]; } }); };
    sh.oninput = () => { dirty = true; }; sh.onchange = () => { readHead(); dirty = true; };
    $$('[data-gdel]', sh).forEach(b => b.onclick = () => { readHead(); const g = c.groups[+b.dataset.gdel]; c.groups.splice(+b.dataset.gdel, 1); c.events.forEach(e => { e.grp = e.grp.filter(x => x !== g); if (!e.grp.length) e.grp = ['*']; }); if (c.grp === g) c.grp = null; dirty = true; draw(sh); });
    const ga = $('#c-gadd', sh); if (ga) ga.onkeydown = e => { if (e.key !== 'Enter') return; const g = ga.value.trim().replace(/[^A-Za-z0-9 _.-]/g, '').slice(0, 12); if (!g || c.groups.includes(g)) return; if (c.groups.length >= 16) return toast('16 groupes maximum'); readHead(); c.groups.push(g); dirty = true; draw(sh); setTimeout(() => $('#c-gadd', sh)?.focus(), 30); };
    $$('[data-f]', sh).forEach(b => b.onclick = () => { readHead(); filt = b.dataset.f; draw(sh); });
    $$('[data-ce]', sh).forEach(b => b.onclick = () => { readHead(); cur = c.events.find(e => e.id === b.dataset.ce); view = 'form'; draw(sh); });
    $('#c-add', sh).onclick = () => { readHead(); const last = c.events[c.events.length - 1]; cur = null; view = 'form'; draw(sh); };
    $('#c-imp', sh).onclick = () => { readHead(); const mine = s.events.filter(e => e.cat === 'pro' && !e.source); if (!mine.length) return toast('Aucun cours pro à importer'); mine.forEach(e => c.events.push({ id: uid(), title: e.title, date: e.date, start: e.start || '', end: e.end || '', repeat: e.repeat || 'none', kind: e.kind || 'cours', room: '', grp: filt ? [filt] : ['*'] })); dirty = true; toast(`${mine.length} cours importés${filt ? ' pour ' + filt : ' pour toute la classe'}`); draw(sh); };
    $('#c-x', sh).onclick = () => { if (dirty && !confirm('Fermer sans enregistrer ?')) return; closeModal(); };
    const finishLocal = () => { const k = s.classes[c.id] = { ...(s.classes[c.id] || {}), ...c }; syncClassToSched(k); save(); render(); };
    const sv = $('#c-save', sh); if (sv) sv.onclick = async () => {
      readHead(); if (!c.code) return toast('Donne un nom court à la classe (ex : GCCB1)'); if (!c.groups.length) return toast('Ajoute au moins un groupe');
      try {
        if (!c.id) { const r = await api.createClass({ code: c.code, name: c.name, groups: c.groups, events: c.events }); c.id = r.id; c.ver = r.ver; if (c.grp) await api.classJoin(c.id, c.grp).catch(() => {}); }
        else { const r = await api.classUpdate(c.id, { code: c.code, name: c.name, groups: c.groups, events: c.events, notify: $('#c-not', sh)?.checked, msg: $('#c-msg', sh).value.trim() }); c.ver = r.ver; if (c.grp) await api.classJoin(c.id, c.grp).catch(() => {}); }
        if (feedsDirty && online()) { const sv2 = $('#c-save', sh); sv2.disabled = true; sv2.textContent = c.use ? '⏳ Lecture d\'ADE…' : '⏳'; const r = await api.classFeedsSet(c.id, feeds, c.use); feedsDirty = false; if (r.n) toast(`🔗 ${r.n} cours lus sur ADE`); }
        if (c.use && Object.keys(feeds).length) { const f = await api.classGet(c.id, true); Object.assign(c, { events: f.events, ver: f.ver, groups: f.groups }); }
      } catch (er) { const sv2 = $('#c-save', sh); sv2.disabled = false; sv2.textContent = '💾 Enregistrer'; return toast('Enregistrement impossible : ' + er.message); }
      finishLocal(); dirty = false; Sound.play('success'); toast('✓ ' + c.code + ' enregistrée'); draw(sh); if (!c.grp && c.groups.length > 1) setTimeout(() => { closeModal(); groupSheet(c.id); }, 350);
    };
    const kp = $('#c-keep', sh); if (kp) kp.onclick = async () => { readHead(); if (c.use && c.id && online()) { try { const f = await api.classGet(c.id, true); if (f.ade) Object.assign(c, { events: f.events, ver: f.ver }); } catch { /* hors ligne */ } } finishLocal(); dirty = false; Sound.play('success'); toast('✓ Gardé pour toi'); closeModal(); };
    const pr = $('#c-prop', sh); if (pr) pr.onclick = async () => { readHead(); try { await api.classPropose(c.id, c.events, $('#c-msg', sh).value.trim()); } catch (er) { return toast('Impossible : ' + er.message); } finishLocal(); dirty = false; Sound.play('success'); toast('📨 Proposition envoyée à tes amis de la classe'); closeModal(); };
    const shr = $('#c-share', sh); if (shr) shr.onclick = () => { readHead(); closeModal(); composer('class', c.id); };
  };
  const drawForm = sh => {
    const e = cur || { id: uid(), title: '', date: iso(addDays(mondayOf(new Date()), 0)), start: '08:00', end: '10:00', repeat: 'weekly', kind: 'cours', room: '', grp: filt ? [filt] : ['*'] };
    let g = [...e.grp];
    sh.innerHTML = `<h2>${cur ? 'Modifier le cours' : 'Ajouter un cours'} · ${esc(c.code || 'classe')}</h2><br>
    <div class="field"><label>Matière / titre</label><input id="e-t" value="${esc(e.title)}" placeholder="Maths, TP Topographie, Anglais…"></div>
    <div class="field"><label>Type</label><div class="gchips">${KINDS.map(([k, l]) => `<button class="gchip ${e.kind === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div></div>
    <div class="grid2"><div class="field"><label>Date (1re fois)</label><input id="e-d" type="date" value="${e.date}"></div><div class="field"><label>Répéter</label><select id="e-r"><option value="weekly" ${e.repeat === 'weekly' ? 'selected' : ''}>Chaque semaine</option><option value="none" ${e.repeat !== 'weekly' ? 'selected' : ''}>Une seule fois</option></select></div>
    <div class="field"><label>Début</label><input id="e-s" type="time" value="${e.start}"></div><div class="field"><label>Fin</label><input id="e-e" type="time" value="${e.end}"></div></div>
    <div class="field"><label>Salle (facultatif)</label><input id="e-room" value="${esc(e.room || '')}" placeholder="Amphi B, salle 204…"></div>
    <div class="field"><label>Pour qui ?</label><div class="gchips" id="e-g"><button class="gchip all" data-gg="*">👥 Toute la classe</button>${c.groups.map(x => `<button class="gchip" data-gg="${esc(x)}">${esc(x)}</button>`).join('')}</div><small class="sub">Touche plusieurs groupes pour un cours en commun (ex : B1 + B2).</small></div>
    <div class="row" style="flex-wrap:wrap"><button class="btn" id="e-ok">${cur ? '✓ Valider' : '＋ Ajouter'}</button>${cur ? '<button class="btn ghost" id="e-dup">📋 Dupliquer</button><button class="btn ghost" id="e-del">Supprimer</button>' : ''}<button class="btn ghost" id="e-back">‹ Retour</button></div>`;
    sh.onchange = null; sh.oninput = () => { dirty = true; };
    let kind = e.kind;
    const paintG = () => $$('[data-gg]', sh).forEach(b => b.classList.toggle('on', g.includes(b.dataset.gg)));
    paintG();
    $('#e-g', sh).onclick = ev => { const b = ev.target.closest('[data-gg]'); if (!b) return; const x = b.dataset.gg; if (x === '*') g = ['*']; else { g = g.filter(y => y !== '*'); g = g.includes(x) ? g.filter(y => y !== x) : [...g, x]; if (!g.length) g = ['*']; } Sound.play('tap'); paintG(); };
    $$('[data-k]', sh).forEach(b => b.onclick = () => { kind = b.dataset.k; if (kind !== 'cours') $('#e-r', sh).value = 'none'; $$('[data-k]', sh).forEach(x => x.classList.toggle('on', x === b)); });
    const read = () => ({ ...e, title: $('#e-t', sh).value.trim().slice(0, 60), kind, date: $('#e-d', sh).value, repeat: $('#e-r', sh).value, start: $('#e-s', sh).value, end: $('#e-e', sh).value, room: $('#e-room', sh).value.trim().slice(0, 40), grp: g });
    $('#e-back', sh).onclick = () => { view = 'list'; draw(sh); };
    $('#e-ok', sh).onclick = () => { const v = read(); if (!v.title) return toast('Donne un titre'); if (!v.date) return toast('Choisis une date'); if (cur) Object.assign(cur, v); else c.events.push(v); dirty = true; Sound.play('success'); view = 'list'; draw(sh); };
    const dp = $('#e-dup', sh); if (dp) dp.onclick = () => { const v = read(); c.events.push({ ...v, id: uid() }); dirty = true; cur = c.events[c.events.length - 1]; toast('Copie créée : change la date ou les groupes'); draw(sh); };
    const dl = $('#e-del', sh); if (dl) dl.onclick = () => { c.events = c.events.filter(x => x !== cur); dirty = true; view = 'list'; draw(sh); };
  };
  openModal('', draw);
}
async function classAdeSheet(id) {
  const c = get().classes[id]; let cur = []; try { cur = await api.classFeedsGet(id); } catch { /* */ }
  const val = g => esc(cur.find(f => f.grp === g)?.url || '');
  openModal(`<h2>🔗 Synchro ADE · ${esc(c.code)}</h2><p class="sub">Colle le lien d'export ADE de chaque groupe. La classe se met à jour toute seule (toutes les 2 h environ) pour <b>tous les membres</b>. Les cours présents dans plusieurs groupes sont mis en commun automatiquement.</p>
  <ol class="steps"><li>Sur ADE, ouvre le groupe (ex : GC1-TP B1).</li><li>Options → icône <b>Exporter vers agenda</b> → toute l'année → générer l'URL.</li><li>Colle-la ci-dessous, puis recommence pour chaque groupe.</li></ol><br>
  ${c.groups.map(g => `<div class="field"><label>Groupe ${esc(g)}</label><input data-fg="${esc(g)}" value="${val(g)}" placeholder="Lien ADE du groupe ${esc(g)}" autocapitalize="off"></div>`).join('')}
  <div class="field"><label>Ou un seul lien pour toute la classe</label><input data-fg="*" value="${val('*')}" placeholder="facultatif" autocapitalize="off"></div>
  <div class="row" style="flex-wrap:wrap"><button class="btn" id="fd-ok">Enregistrer et lire</button><button class="btn ghost" id="fd-x">Annuler</button></div>`, sh => {
    $('#fd-x', sh).onclick = closeModal;
    $('#fd-ok', sh).onclick = async () => {
      const feeds = {}; $$('[data-fg]', sh).forEach(i => { const v = i.value.trim(); if (v) feeds[i.dataset.fg] = v; });
      const b = $('#fd-ok', sh); b.disabled = true; b.textContent = '⏳ Lecture d\'ADE…';
      try { const r = await api.classFeedsSet(id, feeds); const f = await api.classGet(id); Object.assign(c, { events: f.events, ver: f.ver, groups: f.groups }); syncClassToSched(c); save(); Sound.play('success'); toast(r.n ? `✓ ${r.n} cours ADE · mis à jour automatiquement` : 'Synchro ADE retirée'); closeModal(); render(); }
      catch (er) { b.disabled = false; b.textContent = 'Enregistrer et lire'; toast('Impossible : ' + er.message); }
    };
  });
}
async function leaveClass(id) {
  const s = get(), c = s.classes[id]; if (!c) return;
  if (!confirm(c.owner === s.profile.handle ? `Retirer ${c.code} de cet appareil ? (la classe reste en ligne pour ses membres)` : `Quitter ${c.code} ?`)) return;
  if (c.owner !== s.profile.handle) api.classLeave(id).catch(() => {});
  c.use = false; syncClassToSched(c); delete s.classes[id]; save(); render();
}
function groupSheet(id) {
  const s = get(), c = s.classes[id]; if (!c) return;
  openModal(`<h2>🔀 Mon groupe · ${esc(c.code)}</h2><p class="sub">Tu peux changer quand tu veux : tes cours se mettent à jour tout de suite.</p><br><div class="gchips" id="g-l">${c.groups.map(g => `<button class="gchip ${c.grp === g ? 'on' : ''}" data-g="${esc(g)}">${esc(g)}</button>`).join('')}<button class="gchip ${c.grp ? '' : 'on'}" data-g="">Tous les groupes</button></div><br><div class="row"><button class="btn ghost" id="g-x">Fermer</button></div>`, sh => {
    $('#g-x', sh).onclick = closeModal;
    $('#g-l', sh).onclick = async e => {
      const b = e.target.closest('[data-g]'); if (!b) return; const g = b.dataset.g || null;
      if (g && online() && s.profile.token) { try { await api.classJoin(id, g); } catch (er) { return toast('Impossible : ' + er.message); } }
      c.grp = g; c.askedGrp = true; syncClassToSched(c); save(); Sound.play('success'); toast(g ? 'Groupe ' + g + ' ✓' : 'Tous les groupes'); closeModal(); render();
    };
  });
}
function askGroups() { if (modalEl.classList.contains('on') || !get().profile.onboarded) return; const c = myClasses().find(x => x.use && !x.grp && !x.askedGrp && (x.groups || []).length > 1); if (c) { c.askedGrp = true; save(); groupSheet(c.id); } }
function renderClassesTab() {
  const s = get(), me = s.profile.handle, list = myClasses();
  return `<div class="feed">${tipHTML('classes', "📅 <b>Classes</b> : l'emploi du temps de ta classe, fait une fois et partagé. Chacun choisit son groupe, les cours en commun (ex. B1 + B2 ou toute la classe) arrivent chez tous ceux concernés.")}
  ${updBanner()}
  <div class="row" style="flex-wrap:wrap;margin:10px 0"><button class="btn" data-cnew>＋ Créer une classe</button><button class="btn ghost" data-cjoin>🔑 Rejoindre avec un code</button></div>
  ${list.map(c => `<div class="glass ccard"><div class="row"><div><b class="ccode">${esc(c.code)}</b> <span class="sub">${esc(c.name || '')}</span><div class="sub">${c.owner === me ? '👑 Tu l\'as créée' : 'par @' + esc(c.owner)} · ${c.grp ? 'mon groupe : <b>' + esc(c.grp) + '</b>' : 'tous les groupes'} · ${evOfGroup(c).length} cours</div></div></div>
    <label class="opt" style="margin:8px 0"><input type="checkbox" data-cuse="${c.id}" ${c.use ? 'checked' : ''} style="width:auto"><span>Afficher dans mon emploi du temps</span></label>
    <div class="row" style="flex-wrap:wrap"><button class="btn sm" data-cedit="${c.id}">${c.owner === me ? '✏️ Modifier' : '✏️ Voir / proposer'}</button><button class="btn ghost sm" data-cgrp="${c.id}">🔀 Mon groupe</button><button class="btn ghost sm" data-cshare="${c.id}">📤 Partager</button><button class="btn ghost sm" data-cleave="${c.id}">${c.owner === me ? 'Retirer' : 'Quitter'}</button></div></div>`).join('') || '<div class="empty"><big>🏫</big>Aucune classe pour l\'instant.<br>Crée celle de ta promo, ou rejoins-en une depuis un post du fil.</div>'}</div>`;
}
// ========== SOCIAL : Fil (posts + emplois du temps + notes + votes) · Classes · Messages ==========
const SOC_TABS = [['feed', '📰 Fil'], ['classes', '📅 Classes'], ['msg', '💬 Messages']];
const SOC_HINT = { feed: 'Les publications des gens que tu suis, les emplois du temps partagés, et les notes et votes de tes classes.', msg: '' };
const FEED_CATS = [['all', 'Tout'], ['class', '📅 Emplois du temps'], ['poll', '🗳 Votes'], ['note', '📝 Notes'], ['post', '💬 Posts']];
// social « local d'abord » : on affiche tout de suite la dernière version gardée, puis on rafraîchit en arrière-plan
const socCache = () => ui.soc || (ui.soc = (() => { try { return JSON.parse(localStorage.getItem('re-uuind:soc') || '{}'); } catch { return {}; } })());
let socBusy = null;
async function socLoad(wantData) {
  if (!online()) return wantData ? { users: [], posts: [], err: 'Hors ligne' } : null;
  if (!socBusy) socBusy = (async () => {
    let users = [], posts = [], err = '';
    await Promise.all([api.users().then(u => users = u).catch(() => { err = 'Serveur injoignable'; }), api.followReqs().then(r => ui.freqs = r).catch(() => {}), api.feed().then(p => posts = p).catch(er => err = er.message), loadClassFeed()]);
    const n = { users, posts, freqs: ui.freqs || [], cfeed: ui.cfeed }, old = socCache(), changed = JSON.stringify(n) !== JSON.stringify({ users: old.users, posts: old.posts, freqs: old.freqs, cfeed: old.cfeed });
    if (!err) { ui.soc = n; try { const j = JSON.stringify(n); if (j.length < 900000) localStorage.setItem('re-uuind:soc', j); } catch { /* trop gros */ } }
    return { users, posts, err, changed: !err && changed };
  })().finally(() => { socBusy = null; });
  const r = await socBusy; return wantData ? r : r.changed ? r : null;
}
async function loadClassFeed() {
  if (!myClasses().length) { ui.cfeed = { notes: [], polls: [] }; ui.polls = []; return; }
  try { ui.cfeed = await api.classFeed(); } catch { ui.cfeed = ui.cfeed || { notes: [], polls: [] }; }
  ui.polls = ui.cfeed.polls || []; renderRail();
}
const meAv = () => { const me = get().profile; return `<button class="meav" data-me aria-label="Mon profil" title="Mon profil">${avatar({ emoji: me.emoji, avatar: me.avatar }, 'sm')}</button>`; };
async function renderSocial() {
  if (ui.sTab === 'msg') return renderChat();
  const P = $('#p-social'), s = get(), me = s.profile;
  let body = '';
  if (ui.sTab === 'classes') body = renderClassesTab();
  else {
    let users = [], posts = [], err = '';
    const C = socCache();
    if (C.users) { users = C.users; posts = C.posts || []; ui.freqs = C.freqs || ui.freqs || []; if (!ui.cfeed) ui.cfeed = C.cfeed; socLoad().then(r => { if (r && ui.tab === 'social' && ui.sTab === 'feed' && !document.activeElement?.matches?.('input,textarea') && !modalEl.classList.contains('on')) renderSocial(); }); }
    else {
      P.innerHTML = topbar('Social', pills(SOC_TABS, ui.sTab, 'st') + meAv()) + '<div class="glass panel"><div class="empty"><big>⏳</big>Chargement…</div></div>';
      const r = await socLoad(true); users = r.users; posts = r.posts; err = r.err;
    }
    const cf = ui.cfeed || { notes: [], polls: [] }, cat = ui.fCat || 'all';
    const items = [
      ...posts.map(p => ({ k: p.type === 'class' ? 'class' : 'post', t: p.t, code: p.payload?.code, h: postHTML(p) })),
      ...cf.notes.map(n => ({ k: 'note', t: n.t, code: n.code, h: cnoteHTML(n) })),
      ...cf.polls.map(p => ({ k: 'poll', t: p.t, code: p.code, h: pollHTML(p) })),
    ].sort((a, b) => b.t - a.t).filter(x => cat === 'all' || x.k === cat || (cat.startsWith('c:') && x.code === cat.slice(2)));
    const codes = [...new Set(myClasses().map(c => c.code))];
    const people = users.filter(u => u.handle !== me.handle);
    body = `<div class="feed">${tipHTML('feed', SOC_HINT.feed)}
    ${(ui.freqs || []).length ? `<div class="glass freqs"><b>👋 Demandes d'abonnement</b>${ui.freqs.map(q => `<div class="freq">${avatar(q)}<span>@${esc(q.handle)}</span><button class="btn sm" data-fq="${esc(q.handle)}" data-ok="1">Accepter</button><button class="btn ghost sm" data-fq="${esc(q.handle)}">Refuser</button></div>`).join('')}</div>` : ''}
    ${people.length ? `<div class="stitle">Personnes <span class="sub">— touche quelqu'un pour le suivre</span></div><div class="stories">${people.map(u => `<div class="story" data-user="${esc(u.handle)}">${avatar(u)}@${esc(u.handle)}${u.followed ? '<small>✓ suivi</small>' : u.pending ? '<small>⏳ demandé</small>' : ''}</div>`).join('')}</div>` : ''}
    ${updBanner()}
    <div class="fcats">${[...FEED_CATS, ...codes.map(c => ['c:' + c, '🏫 ' + esc(c)])].map(([k, l]) => `<button class="pill sm ${cat === k ? 'on' : ''}" data-fc="${k}">${l}</button>`).join('')}</div>
    ${err ? `<div class="empty"><big>📡</big>Impossible de charger le fil.<br>${esc(err)}</div>` : items.map(x => x.h).join('') || `<div class="empty"><big>🌱</big>Rien ici pour l'instant.<br>${cat === 'all' ? 'Suis des personnes ou rejoins une classe, puis publie avec ＋.' : 'Aucun élément dans cette catégorie.'}</div>`}</div>
`;
  }
  P.innerHTML = topbar('Social', pills(SOC_TABS, ui.sTab, 'st') + meAv()) + `<div class="glass panel"><div class="scroll">${body}</div>${ui.sTab === 'feed' ? '<button class="fab" data-compose aria-label="Publier">＋</button>' : ''}</div>`;
  bindVotes(P);
}
const thumbsHTML = () => ui.postImgs.map((u, i) => `<div><img src="${u}" alt=""><button data-rmimg="${i}" aria-label="Retirer">✕</button></div>`).join('');
function postHTML(p) {
  const c = p.type === 'class' ? p.payload : null, joined = c && get().classes[c.classId];
  const card = c ? `<div class="ttcard"><div class="ttc-h">📅 <b>${esc(c.code)}</b>${c.name ? ' · ' + esc(c.name) : ''}</div><div class="sub">Groupes : ${(c.groups || []).map(esc).join(' · ')} · ${c.n} cours · créée par @${esc(c.owner)}</div>${joined ? `<span class="chip">✓ Dans tes classes (${esc(joined.grp || 'tous')})</span>` : `<button class="btn sm" data-join="${esc(c.classId)}">⬇ Rejoindre et choisir mon groupe</button>`}</div>` : '';
  return `<div class="post" data-post="${p.id}"><div class="head" data-user="${esc(p.author.handle)}" style="cursor:pointer">${avatar(p.author, 'sm')}<b>@${esc(p.author.handle)}</b><span class="sub">${timeAgo(p.t)}</span></div>${p.caption ? `<div>${esc(p.caption)}</div>` : ''}${p.images?.length ? `<div class="pimgs n${p.images.length}">${p.images.map(u => `<img src="${u}" alt="" data-zoom>`).join('')}</div>` : ''}${card}<div class="acts"><button class="heart ${p.liked ? 'on' : ''}" data-like>${p.liked ? '❤️' : '🤍'}</button><span>${p.likes}</span></div></div>`;
}
const cnoteHTML = n => `<div class="post cnote"><div class="head" data-user="${esc(n.author)}" style="cursor:pointer"><b>📝 @${esc(n.author)}</b><span class="sub">${timeAgo(n.t)}</span></div><div class="sub">🏫 ${esc(n.code)} · pour ${esc(scopeOf(n.scope))}${n.eventKey ? ' · cours : ' + esc(n.eventKey) : ''}</div><div style="margin-top:6px;white-space:pre-wrap">${esc(n.text)}</div></div>`;
const timeAgo = t => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `il y a ${Math.max(m, 1)} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };
// publier : post, emploi du temps de classe, note de classe ou vote de classe
function composer(kind = 'post', classId) {
  const cl = myClasses(); let k = kind;
  const draw = sh => {
    const csel = `<div class="field"><label>Classe</label><select id="k-c">${cl.map(c => `<option value="${c.id}" ${c.id === classId ? 'selected' : ''}>${esc(c.code)}${c.name ? ' — ' + esc(c.name) : ''}</option>`).join('')}</select></div>`;
    const scope = () => { const c = get().classes[$('#k-c', sh)?.value || classId] || cl[0]; return c ? `<div class="field"><label>Visible par</label><div class="gchips" id="k-g"><button class="gchip on" data-gg="*">👥 Toute la classe</button>${c.groups.map(g => `<button class="gchip" data-gg="${esc(g)}">${esc(g)}</button>`).join('')}</div><small class="sub">Seuls ces groupes verront ${k === 'poll' ? 'le vote' : 'la note'}.</small></div>` : ''; };
    const needClass = k !== 'post' && !cl.length;
    sh.innerHTML = `<h2>＋ Publier</h2><div class="gchips" style="margin:10px 0 14px">${[['post', '💬 Post'], ['class', '📅 Emploi du temps'], ['note', '📝 Note de classe'], ['poll', '🗳 Vote de classe']].map(([x, l]) => `<button class="gchip ${k === x ? 'on' : ''}" data-kk="${x}">${l}</button>`).join('')}</div>
    ${needClass ? '<div class="empty" style="padding:14px"><big>🏫</big>Il faut d\'abord créer ou rejoindre une classe (onglet 📅 Classes).</div>' :
      k === 'post' ? `<div class="field"><label>Message</label><textarea id="k-t" placeholder="Partage quelque chose…"></textarea></div><div class="row"><button class="btn ghost sm" id="po-img">📷 Photos</button><span class="sub">3 maximum</span></div><div class="thumbs" id="po-th">${thumbsHTML()}</div>` :
      k === 'class' ? `${csel}<div class="field"><label>Message (facultatif)</label><input id="k-t" placeholder="Voici l'EDT de notre promo, choisissez votre groupe"></div><p class="sub">Tes abonnés pourront rejoindre la classe et choisir leur groupe. On ne peut plus copier un emploi du temps depuis un profil : tout passe par ces posts.</p>` :
      `${csel}${scope()}<div class="field"><label>${k === 'poll' ? 'Question' : 'Note'}</label>${k === 'poll' ? '<input id="k-t" placeholder="On a besoin des EPI demain ?">' : '<textarea id="k-t" placeholder="Ex : apportez la calculatrice pour le TD"></textarea>'}</div><div class="field"><label>Cours concerné (facultatif)</label><input id="k-e" placeholder="Ex : TP Topographie"></div>`}
    <div class="row" style="margin-top:12px">${needClass ? '' : '<button class="btn" id="k-ok">Publier</button>'}<button class="btn ghost" id="k-x">Annuler</button></div>`;
    $$('[data-kk]', sh).forEach(b => b.onclick = () => { k = b.dataset.kk; draw(sh); });
    $('#k-x', sh).onclick = closeModal;
    const kc = $('#k-c', sh); if (kc && (k === 'note' || k === 'poll')) kc.onchange = () => { classId = kc.value; draw(sh); };
    let g = ['*']; const kg = $('#k-g', sh); if (kg) kg.onclick = e => { const b = e.target.closest('[data-gg]'); if (!b) return; const x = b.dataset.gg; if (x === '*') g = ['*']; else { g = g.filter(y => y !== '*'); g = g.includes(x) ? g.filter(y => y !== x) : [...g, x]; if (!g.length) g = ['*']; } $$('[data-gg]', sh).forEach(y => y.classList.toggle('on', g.includes(y.dataset.gg))); };
    const im = $('#po-img', sh); if (im) im.onclick = async () => { const room = 3 - ui.postImgs.length; if (room <= 0) return toast('3 photos maximum'); for (const f of (await pickImages(true)).slice(0, room)) { try { ui.postImgs.push(await fileToDataUrl(f)); } catch (er) { toast(er.message); } } $('#po-th', sh).innerHTML = thumbsHTML(); };
    $('#po-th', sh)?.addEventListener('click', e => { const rm = e.target.closest('[data-rmimg]'); if (rm) { ui.postImgs.splice(+rm.dataset.rmimg, 1); $('#po-th', sh).innerHTML = thumbsHTML(); } });
    const ok = $('#k-ok', sh); if (ok) ok.onclick = async () => {
      const text = ($('#k-t', sh)?.value || '').trim(), cid = $('#k-c', sh)?.value, ek = ($('#k-e', sh)?.value || '').trim();
      try {
        if (k === 'post') { if (!text && !ui.postImgs.length) return toast('Écris un message ou ajoute une photo'); await api.post({ type: 'text', caption: text, images: ui.postImgs.slice() }); ui.postImgs = []; ui.fCat = 'post'; }
        else if (k === 'class') { await api.post({ type: 'class', classId: cid, caption: text }); ui.fCat = 'class'; }
        else if (k === 'note') { if (!text) return toast('Écris la note'); await api.classNote(cid, g, ek, text); ui.fCat = 'note'; }
        else { if (!text) return toast('Écris la question'); await api.classPoll(cid, g, ek, text); ui.fCat = 'poll'; }
      } catch (er) { return toast('Échec : ' + er.message); }
      Sound.play('success'); closeModal(); ui.tab === 'social' ? (ui.sTab = 'feed', renderSocial()) : (go('social'), ui.sTab = 'feed', renderSocial());
    };
  };
  openModal('', draw);
}
function profileSheet() {
  const s = get(), me = s.profile;
  openModal(`<div style="text-align:center"><button data-avatar style="display:block;margin:0 auto 6px" aria-label="Changer la photo">${avatar({ emoji: me.emoji, avatar: me.avatar }, 'big')}</button><button class="btn ghost sm" data-avatar>📷 Changer ma photo</button><h2 style="margin-top:10px">@${esc(me.handle)}</h2>
  <p class="sub">${myClasses().length} classe${myClasses().length > 1 ? 's' : ''} · ${s.events.filter(e => e.cat === 'pro').length} cours · ${s.notes.length} notes</p><br>
  <div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn ghost sm" id="pf-cl">📅 Mes classes</button><button class="btn ghost sm" id="pf-set">⚙️ Compte et réglages</button><button class="btn ghost sm" id="pf-x">Fermer</button></div></div>`, sh => {
    $$('[data-avatar]', sh).forEach(b => b.onclick = async () => { await changeAvatar(); closeModal(); profileSheet(); });
    $('#pf-cl', sh).onclick = () => { closeModal(); ui.sTab = 'classes'; renderSocial(); };
    $('#pf-set', sh).onclick = () => { closeModal(); go('settings'); };
    $('#pf-x', sh).onclick = closeModal;
  });
}
$('#p-social').addEventListener('click', async e => {
  const t = e.target;
  if (chatClick(t)) return;
  const st = t.closest('[data-st]'); if (st) { ui.sTab = st.dataset.st; Sound.play('swoosh'); return renderSocial(); }
  if (t.closest('[data-me]')) return profileSheet();
  const tx = t.closest('[data-tipx]'); if (tx) { const st = get().settings; st.tipsOff = [...(st.tipsOff || []), tx.dataset.tipx]; save(); return renderSocial(); }
  const fc = t.closest('[data-fc]'); if (fc) { ui.fCat = fc.dataset.fc; Sound.play('tap'); return renderSocial(); }
  if (t.closest('[data-compose]')) return composer('post');
  if (t.closest('[data-ups]')) return updatesSheet();
  const fq = t.closest('[data-fq]'); if (fq) { const ok = !!fq.dataset.ok; fq.disabled = true; return api.answerReq(fq.dataset.fq, ok).then(() => { Sound.play(ok ? 'success' : 'tap'); toast(ok ? '✓ @' + fq.dataset.fq + ' te suit maintenant' : 'Demande refusée'); ui.freqs = (ui.freqs || []).filter(q => q.handle !== fq.dataset.fq); renderSocial(); }).catch(er => toast(er.message)); }
  const cg = t.closest('[data-cgrp]'); if (cg) return groupSheet(cg.dataset.cgrp);
  const j = t.closest('[data-join]'); if (j) return joinClassFlow(j.dataset.join);
  const u = t.closest('[data-user]'); if (u) return userSheet(u.dataset.user);
  const like = t.closest('[data-like]'); if (like) { const id = like.closest('[data-post]').dataset.post; Sound.play('pop'); try { await api.like(id); } catch (er) { return toast(er.message); } return renderSocial(); }
  const z = t.closest('[data-zoom]'); if (z) return openModal(`<img class="bigimg" src="${z.src}" alt="">`);
  if (t.closest('[data-cnew]')) return classEditor(null);
  if (t.closest('[data-cjoin]')) { const code = (prompt('Code de la classe (donné par la personne qui l\'a créée) :') || '').trim().toLowerCase(); if (code) joinClassFlow(code); return; }
  const ce = t.closest('[data-cedit]'); if (ce) return classEditor(ce.dataset.cedit);
  const cs = t.closest('[data-cshare]'); if (cs) return composer('class', cs.dataset.cshare);
  const cl = t.closest('[data-cleave]'); if (cl) return leaveClass(cl.dataset.cleave);
  const cu = t.closest('[data-cuse]'); if (cu) { const c = get().classes[cu.dataset.cuse]; c.use = cu.checked; syncClassToSched(c); save(); toast(c.use ? `${c.code} ajoutée à ton emploi du temps` : `${c.code} retirée de ton emploi du temps`); }
});
async function changeAvatar() {
  const [f] = await pickImages(false); if (!f) return;
  try { const p = get().profile; p.avatar = await fileToDataUrl(f, 192, 0.8, true, 40000); p.avatarSynced = false; saveNow(); Sound.play('success'); await ensureAccount(); render(); } catch (er) { toast(er.message); }
}
async function userSheet(h) {
  const me = get().profile; if (h === me.handle) return profileSheet();
  let u; try { u = await api.user(h); } catch (er) { return toast(er.message); }
  openModal(`<div style="text-align:center"><div style="width:92px;margin:0 auto 10px">${avatar(u, 'big')}</div><h2>@${esc(u.handle)}</h2><p class="sub">${u.followers} abonné${u.followers > 1 ? 's' : ''}${u.followed ? ' · ' + lastSeen(u) : ''}</p>
  <p class="sub" style="max-width:320px;margin:8px auto">${u.followed ? 'Vous pouvez vous écrire. Si cette personne te suit aussi, vous êtes amis : vous pouvez vous proposer des modifications d\'emploi du temps de classe.' : u.pending ? 'Demande envoyée : tu verras ses publications et pourras lui écrire quand elle aura accepté.' : 'Envoie une demande pour voir ses publications et lui écrire. La personne doit accepter.'}</p><br>
  <div class="row" style="justify-content:center;flex-wrap:wrap"><button class="btn ${u.followed || u.pending ? 'ghost' : ''}" id="u-f">${u.followed ? 'Abonné ✓' : u.pending ? '⏳ Demande envoyée' : 'Demander à suivre'}</button>${u.followed ? '<button class="btn ghost" id="u-m">💬 Écrire</button>' : ''}<button class="btn ghost" id="u-x">Fermer</button></div></div>`, sh => {
    $('#u-f', sh).onclick = async () => { if (u.followed && !confirm('Se désabonner de @' + h + ' ?')) return; let r; try { r = await api.follow(h); } catch (er) { return toast(er.message); } Sound.play('pop'); toast(r.followed ? 'Abonné ✓' : r.pending ? '📨 Demande envoyée à @' + h : u.pending ? 'Demande annulée' : 'Désabonné'); closeModal(); renderSocial(); };
    const m = $('#u-m', sh); if (m) m.onclick = () => { closeModal(); ui.sTab = 'msg'; ui.conv = 'dm:' + [me.handle, h].sort().join(':'); renderSocial(); };
    $('#u-x', sh).onclick = closeModal;
  });
}


// ---------- sport ----------
const REGIONS = [['europe', '🇪🇺 Europe', false, false], ['amerique', '🌎 Amérique', false, false], ['afrique', '🌍 Afrique', true, false], ['asie', '🌏 Asie', true, true], ['ocean', '🏝 Océan Indien (Maurice, Réunion…)', true, false]];
const MEALS = [['petit', '🥐 Petit-déjeuner'], ['dej', '🍽 Déjeuner'], ['collation', '🍎 Collation'], ['diner', '🍲 Dîner']];
const SP = () => get().sport;
function bmiInfo(b) {
  const m = b.h / 100, bmi = b.w / (m * m), cut = b.asian ? [18.5, 23, 27.5] : [18.5, 25, 30];
  let cat = null, col = '#7fd6c8';
  if (!(b.age && b.age < 18)) { if (bmi < cut[0]) { cat = 'Insuffisance pondérale'; col = '#6aa8ff'; } else if (bmi < cut[1]) { cat = 'Poids normal'; col = '#5fe3a8'; } else if (bmi < cut[2]) { cat = 'Surpoids'; col = '#ffc857'; } else { cat = 'Obésité'; col = '#ff8a7a'; } }
  return { bmi, cut, cat, col, lo: cut[0] * m * m, hi: cut[1] * m * m };
}
function waterTarget() {
  const b = SP().body; if (!b.w) return 2000; const hot = (REGIONS.find(r => r[0] === b.region) || [])[2];
  const trained = get().events.some(e => e.cat === 'sport' && occursOn(e, new Date()));
  return Math.min(4500, Math.max(1500, Math.round((b.w * 33 + (hot ? 500 : 0) + (trained ? 500 : 0)) / 50) * 50));
}
const sp = { tab: 'day', date: iso(new Date()) };
function renderSport() {
  const P = $('#p-sport'), S = SP(), b = S.body, tabs = [['day', 'Jour'], ['sessions', 'Séances'], ['meals', 'Repas'], ['body', 'Corps'], ['notes', 'Notes']];
  let body = '';
  if (sp.tab === 'day') {
    const today = iso(new Date()), ml = S.water[today] || 0, tg = waterTarget(), pc = Math.min(100, ml / tg * 100);
    const sess = get().events.filter(e => e.cat === 'sport' && occursOn(e, new Date())), meals = S.meals.filter(m => m.d === today);
    const bi = b.h && b.w ? bmiInfo(b) : null;
    body = `<div class="cardrow">
    <div class="box"><h3>💧 Eau aujourd'hui</h3><div class="water"><i style="width:0" data-w="${pc}"></i><b>${(ml / 1000).toFixed(2)} L / ${(tg / 1000).toFixed(2)} L</b></div>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-wat="250">+25 cl</button><button class="btn sm" data-wat="500">+50 cl</button><button class="btn ghost sm" data-wat="custom">Autre</button><button class="btn ghost sm" data-wat="-250">↩</button></div>
      <div class="sub" style="margin-top:8px">${pc >= 100 ? '🎉 Objectif atteint !' : `Il reste ${((tg - ml) / 1000).toFixed(2)} L`}${b.w ? '' : ' · renseigne ton poids pour un objectif personnalisé'}</div></div>
    <div class="box"><h3>📏 IMC</h3>${bi ? `<div class="kpis"><div class="kpi"><b>${bi.bmi.toFixed(1)}</b><small>IMC</small></div><div class="kpi"><b>${b.w} kg</b><small>poids</small></div></div><div class="sub" style="margin-top:8px">${bi.cat || 'Avant 18 ans l\'IMC se lit autrement (courbes de croissance).'}</div>` : '<div class="sub">Ajoute ta taille et ton poids.</div><br><button class="btn sm" data-sp="body">Configurer</button>'}</div>
    <div class="box"><h3>🏋️ Séances du jour</h3>${sess.map(e => `<div class="mrow"><b>${esc(e.title)}</b><span class="sub">${e.start || ''}${e.end ? ' – ' + e.end : ''}</span></div>`).join('') || '<div class="sub">Repos aujourd\'hui 😌</div>'}<br><button class="btn ghost sm" data-addsess>＋ Séance</button></div>
    <div class="box"><h3>🍽 Repas du jour</h3>${meals.map(m => `<div class="mrow"><span class="grow">${esc(m.name)}</span><span class="sub">${m.kcal ? m.kcal + ' kcal' : ''}</span></div>`).join('') || '<div class="sub">Rien noté pour l\'instant.</div>'}<br><button class="btn ghost sm" data-sp="meals">＋ Ajouter un plat</button></div></div>`;
  } else if (sp.tab === 'sessions') {
    const mon = mondayOf(new Date()), days = [...Array(7)].map((_, i) => addDays(mon, i));
    body = `<div class="row"><button class="btn" data-addsess>＋ Nouvelle séance</button><span class="sub">Elles apparaissent aussi dans ton emploi du temps perso.</span></div><div style="margin-top:12px">${days.map((d, i) => { const l = get().events.filter(e => e.cat === 'sport' && occursOn(e, d)).sort((a, b) => (a.start || '').localeCompare(b.start || '')); return `<div class="box" style="margin-bottom:10px"><h3>${DAYS_L[i][0].toUpperCase() + DAYS_L[i].slice(1)} ${d.getDate()}</h3>${l.map(e => `<div class="mrow" data-sev="${e.id}" data-date="${iso(d)}" style="cursor:pointer"><b class="grow">${esc(e.title)}</b><span class="sub">${e.start || ''}${e.end ? ' – ' + e.end : ''}</span></div>`).join('') || '<div class="sub">—</div>'}</div>`; }).join('')}</div>`;
  } else if (sp.tab === 'meals') {
    const ms = S.meals.filter(m => m.d === sp.date);
    body = `<div class="row"><button class="btn ghost sm" data-md="-1">‹</button><b>${fmtDate(sp.date)}</b><button class="btn ghost sm" data-md="1">›</button><div class="grow"></div><button class="btn" data-addmeal>＋ Plat</button></div><div style="margin-top:12px">${MEALS.map(([k, l]) => { const l2 = ms.filter(m => m.type === k); return `<div class="box" style="margin-bottom:10px"><h3>${l}</h3>${l2.map(m => `<div class="mrow"><span class="grow">${esc(m.name)}</span><span class="sub">${m.kcal ? m.kcal + ' kcal' : ''}</span><button data-delmeal="${m.id}" aria-label="Supprimer">✕</button></div>`).join('') || '<div class="sub">—</div>'}</div>`; }).join('')}<div class="sub">Les calories sont facultatives : note ce que tu veux suivre.</div></div>`;
  } else if (sp.tab === 'body') {
    const bi = b.h && b.w ? bmiInfo(b) : null, ws = S.weights.slice(-30);
    let goalHTML = '';
    if (b.goal && b.w) { const start = S.weights[0]?.kg ?? b.w, tot = Math.abs(start - b.goal) || 1, done = Math.min(1, Math.max(0, Math.abs(start - b.w) / tot)); const gb = b.h ? b.goal / ((b.h / 100) ** 2) : null;
      goalHTML = `<div class="box"><h3>🎯 Objectif : ${b.goal} kg</h3><div class="water"><i style="width:0" data-w="${done * 100}"></i><b>${Math.round(done * 100)} %</b></div><div class="sub" style="margin-top:8px">${b.w === b.goal ? 'Atteint 🎉' : `Reste ${Math.abs(b.w - b.goal).toFixed(1)} kg ${b.w > b.goal ? 'à perdre' : 'à prendre'}`}</div>${gb && gb < 18.5 ? '<div class="chip" style="margin-top:8px;background:rgba(255,200,87,.35)">⚠ Cet objectif donne un IMC sous 18,5 : parle-en à un médecin ou un diététicien avant de le viser.</div>' : ''}</div>`; }
    body = `<div class="cardrow"><div class="box"><h3>📏 Mon corps</h3>${bi ? `<div class="kpis"><div class="kpi"><b>${b.h}</b><small>cm</small></div><div class="kpi"><b>${b.w}</b><small>kg</small></div><div class="kpi"><b style="color:${bi.cat ? bi.col : '#fff'}">${bi.bmi.toFixed(1)}</b><small>IMC</small></div></div>
      ${bi.cat ? `<div class="gauge">${[[15, bi.cut[0], '#6aa8ff'], [bi.cut[0], bi.cut[1], '#5fe3a8'], [bi.cut[1], bi.cut[2], '#ffc857'], [bi.cut[2], 40, '#ff8a7a']].map(([a, c, col]) => `<span style="width:${(c - a) / 25 * 100}%;background:${col}"></span>`).join('')}<em data-g="${Math.min(100, Math.max(0, (bi.bmi - 15) / 25 * 100))}" style="left:0"></em></div><div><b style="color:${bi.col}">${bi.cat}</b> <span class="sub">· poids de référence ${bi.lo.toFixed(0)}–${bi.hi.toFixed(0)} kg${b.asian ? ' (seuils adaptés à l\'Asie)' : ''}</span></div>` : '<div class="sub" style="margin-top:8px">Avant 18 ans, l\'IMC s\'interprète avec des courbes de croissance : demande à un médecin ou à l\'infirmier(e) scolaire.</div>'}` : '<div class="sub">Renseigne ta taille et ton poids pour calculer ton IMC.</div>'}
      <div class="row" style="margin-top:12px"><button class="btn sm" data-editbody>✏️ Modifier</button><button class="btn ghost sm" data-addweight>⚖️ Noter mon poids</button></div><div class="sub" style="margin-top:8px">L'IMC est un repère général, pas un diagnostic.</div></div>${goalHTML}
      <div class="box" style="grid-column:1/-1"><h3>Évolution du poids</h3>${ws.length > 1 ? chartSVG(ws, b.goal) : '<div class="sub">Note ton poids plusieurs fois pour voir la courbe.</div>'}</div></div>`;
  } else {
    body = `<div class="row"><button class="btn" data-addsn>＋ Noter une séance</button></div><div style="margin-top:12px">${S.notes.length ? '<div class="cards">' + S.notes.slice().reverse().map(n => `<div class="card" data-sn="${n.id}"><h3>${esc(n.title || 'Séance')}</h3><p>${esc(n.body)}</p><div class="meta"><span class="chip">📅 ${fmtDate(n.d)}</span></div></div>`).join('') + '</div>' : '<div class="empty"><big>📓</big>Ton carnet de séances : exercices, charges, ressenti…</div>'}</div>`;
  }
  P.innerHTML = topbar('Sport', pills(tabs, sp.tab, 'sp')) + `<div class="glass panel"><div class="scroll">${body}</div></div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => { $$('[data-w]', P).forEach(e => e.style.width = e.dataset.w + '%'); $$('[data-g]', P).forEach(e => e.style.left = e.dataset.g + '%'); }));
  if (sp.tab === 'body' && !b.h && !sp.asked) { sp.asked = true; setTimeout(bodyForm, 350); }
}
function chartSVG(ws, goal) {
  const W = 600, H = 150, p = 24, vals = ws.map(x => x.kg).concat(goal ? [goal] : []), mn = Math.min(...vals) - 1, mx = Math.max(...vals) + 1;
  const X = i => p + i / (ws.length - 1) * (W - 2 * p), Y = v => H - p - (v - mn) / (mx - mn) * (H - 2 * p);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${goal ? `<line x1="${p}" x2="${W - p}" y1="${Y(goal)}" y2="${Y(goal)}" stroke="#5fe3a8" stroke-dasharray="6 6" stroke-width="2"/>` : ''}<polyline fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" points="${ws.map((x, i) => `${X(i)},${Y(x.kg)}`).join(' ')}"/>${ws.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.kg)}" r="4" fill="#fff"/>`).join('')}<text x="${p}" y="14" fill="#fff" font-size="13">${mx.toFixed(0)} kg</text><text x="${p}" y="${H - 4}" fill="#fff" font-size="13">${mn.toFixed(0)} kg</text></svg>`;
}
function bodyForm() {
  const b = SP().body;
  openModal(`<h2>📏 Mon corps</h2><p class="sub">Pour calculer ton IMC et ton objectif d'eau. Reste sur cet appareil.</p><br>
  <div class="row"><div class="field" style="flex:1"><label>Taille (cm)</label><input id="b-h" type="number" inputmode="decimal" min="100" max="230" value="${b.h ?? ''}"></div><div class="field" style="flex:1"><label>Poids (kg)</label><input id="b-w" type="number" inputmode="decimal" min="30" max="250" step="0.1" value="${b.w ?? ''}"></div></div>
  <div class="row"><div class="field" style="flex:1"><label>Âge</label><input id="b-a" type="number" inputmode="numeric" min="10" max="99" value="${b.age ?? ''}"></div><div class="field" style="flex:1"><label>Objectif de poids (kg)</label><input id="b-g" type="number" inputmode="decimal" step="0.1" placeholder="optionnel" value="${b.goal ?? ''}"></div></div>
  <div class="field"><label>Région (climat et seuils d'IMC)</label><select id="b-r"><option value="">— choisir —</option>${REGIONS.map(([k, l]) => `<option value="${k}" ${b.region === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <label class="opt" style="cursor:pointer"><input type="checkbox" id="b-as" ${b.asian ? 'checked' : ''} style="width:auto"><span><b>Origines asiatiques</b><br><small>Utilise les seuils d'IMC recommandés pour les populations asiatiques (23 / 27,5).</small></span></label>
  <div class="row"><button class="btn" id="b-ok">Enregistrer</button><button class="btn ghost" id="b-no">Plus tard</button></div>`, sh => {
    $('#b-r', sh).onchange = e => { const r = REGIONS.find(x => x[0] === e.target.value); if (r) $('#b-as', sh).checked = r[3]; };
    $('#b-no', sh).onclick = closeModal;
    $('#b-ok', sh).onclick = () => {
      const h = +$('#b-h', sh).value, w = +$('#b-w', sh).value; if (!(h >= 100 && h <= 230) || !(w >= 30 && w <= 250)) return toast('Vérifie la taille (cm) et le poids (kg)');
      const S = SP(); Object.assign(S.body, { h, w, age: +$('#b-a', sh).value || null, goal: +$('#b-g', sh).value || null, region: $('#b-r', sh).value || null, asian: $('#b-as', sh).checked });
      const today = iso(new Date()), last = S.weights[S.weights.length - 1]; if (!last || last.kg !== w) { S.weights = S.weights.filter(x => x.d !== today); S.weights.push({ d: today, kg: w }); }
      save(); Sound.play('success'); closeModal(); render();
    };
  });
}
function simpleForm(title, fields, onOk, okLabel = 'Ajouter') {
  openModal(`<h2>${title}</h2><br>${fields.map(f => `<div class="field"><label>${f.l}</label>${f.type === 'select' ? `<select id="sf-${f.id}">${f.o.map(([k, l]) => `<option value="${k}" ${f.v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : f.type === 'area' ? `<textarea id="sf-${f.id}" placeholder="${f.p || ''}">${esc(f.v || '')}</textarea>` : `<input id="sf-${f.id}" type="${f.type || 'text'}" ${f.type === 'number' ? 'inputmode="decimal" step="any"' : ''} placeholder="${f.p || ''}" value="${esc(f.v ?? '')}">`}</div>`).join('')}<div class="row"><button class="btn" id="sf-ok">${okLabel}</button><button class="btn ghost" id="sf-no">Annuler</button></div>`, sh => {
    $('#sf-no', sh).onclick = closeModal; $('#sf-ok', sh).onclick = () => { const v = {}; fields.forEach(f => v[f.id] = $('#sf-' + f.id, sh).value); if (onOk(v) !== false) closeModal(); };
  });
}
function sportEventSheet(ev, dateStr) {
  openModal(`<h2>🏋️ ${esc(ev.title)}</h2><p class="sub">${fmtDate(dateStr || ev.date)} ${ev.start ? '· ' + ev.start + (ev.end ? ' – ' + ev.end : '') : ''}</p><br><div class="row"><button class="btn" id="se-n">📓 Noter la séance</button><button class="btn ghost sm" id="se-e">Modifier</button><button class="btn ghost sm" id="se-d">Supprimer</button></div>`, sh => {
    $('#se-e', sh).onclick = () => eventForm(ev, 'sport');
    $('#se-d', sh).onclick = () => { get().events = get().events.filter(x => x.id !== ev.id); save(); closeModal(); render(); };
    $('#se-n', sh).onclick = () => { closeModal(); setTimeout(() => sportNoteForm(null, ev.title), 50); };
  });
}
function sportNoteForm(n, title = '') {
  simpleForm(n ? 'Modifier la séance' : '📓 Noter une séance', [{ id: 't', l: 'Titre', v: n ? n.title : title, p: 'Pecs / triceps, 5 km…' }, { id: 'd', l: 'Date', type: 'date', v: n ? n.d : iso(new Date()) }, { id: 'b', l: 'Détails', type: 'area', v: n ? n.body : '', p: 'Exercices, charges, séries, ressenti…' }], v => {
    if (!v.t.trim() && !v.b.trim()) { toast('Écris quelque chose'); return false; }
    if (n) Object.assign(n, { title: v.t.trim(), d: v.d, body: v.b }); else SP().notes.push({ id: uid(), title: v.t.trim(), d: v.d, body: v.b });
    save(); Sound.play('success'); sp.tab = 'notes'; render();
  }, 'Enregistrer');
}
$('#p-sport').addEventListener('click', e => {
  const t = e.target, S = SP();
  const x = t.closest('[data-sp]'); if (x) { sp.tab = x.dataset.sp; Sound.play('swoosh'); return renderSport(); }
  if (t.closest('[data-addsess]')) return eventForm(null, 'sport');
  const se = t.closest('[data-sev]'); if (se) { const ev = get().events.find(v => v.id === se.dataset.sev); return ev && sportEventSheet(ev, se.dataset.date); }
  const wat = t.closest('[data-wat]'); if (wat) {
    const add = ml => { const d = iso(new Date()); S.water[d] = Math.max(0, (S.water[d] || 0) + ml); save(); Sound.play(ml > 0 ? 'pop' : 'back'); renderSport(); };
    if (wat.dataset.wat === 'custom') return simpleForm('💧 Ajouter de l\'eau', [{ id: 'm', l: 'Quantité (cl)', type: 'number', p: '33' }], v => { const n = +v.m; if (!(n > 0 && n < 300)) { toast('Entre une quantité en cl'); return false; } add(n * 10); });
    return add(+wat.dataset.wat);
  }
  const md = t.closest('[data-md]'); if (md) { sp.date = iso(addDays(parse(sp.date), +md.dataset.md)); return renderSport(); }
  if (t.closest('[data-addmeal]')) return simpleForm('🍽 Ajouter un plat', [{ id: 'y', l: 'Repas', type: 'select', o: MEALS, v: 'dej' }, { id: 'n', l: 'Plat', p: 'Riz, poulet, légumes…' }, { id: 'k', l: 'Calories (facultatif)', type: 'number', p: 'kcal' }], v => { if (!v.n.trim()) { toast('Nomme le plat'); return false; } S.meals.push({ id: uid(), d: sp.date, type: v.y, name: v.n.trim(), kcal: +v.k || null }); save(); Sound.play('pop'); renderSport(); });
  const dm = t.closest('[data-delmeal]'); if (dm) { S.meals = S.meals.filter(m => m.id !== dm.dataset.delmeal); save(); return renderSport(); }
  if (t.closest('[data-editbody]')) return bodyForm();
  if (t.closest('[data-addweight]')) return simpleForm('⚖️ Noter mon poids', [{ id: 'w', l: 'Poids (kg)', type: 'number', v: S.body.w ?? '' }], v => { const w = +v.w; if (!(w >= 30 && w <= 250)) { toast('Poids invalide'); return false; } const d = iso(new Date()); S.weights = S.weights.filter(x => x.d !== d); S.weights.push({ d, kg: w }); S.body.w = w; save(); Sound.play('success'); renderSport(); });
  if (t.closest('[data-addsn]')) return sportNoteForm(null);
  const sn = t.closest('[data-sn]'); if (sn) { const n = S.notes.find(v => v.id === sn.dataset.sn); return openModal(`<h2>${esc(n.title || 'Séance')}</h2><p class="sub">${fmtDate(n.d)}</p><p style="white-space:pre-wrap;margin:12px 0">${esc(n.body)}</p><div class="row"><button class="btn" id="n-e">Modifier</button><button class="btn ghost" id="n-d">Supprimer</button></div>`, sh => { $('#n-e', sh).onclick = () => sportNoteForm(n); $('#n-d', sh).onclick = () => { S.notes = S.notes.filter(v => v.id !== n.id); save(); closeModal(); renderSport(); }; }); }
});

// ---------- réglages ----------
// ---- Sélecteur de couleur maison (palette + carré saturation/luminosité + teinte) ----
const SWATCHES = ['#be6ee0', '#a24fb4', '#7d91dc', '#4a7bd8', '#50b9d2', '#3fb6b0', '#5acd82', '#a8d86a', '#e8d44a', '#f5a550', '#f2784b', '#e8584f', '#e8808a', '#ff4080', '#c9b8a8', '#8a93a8'];
const rgb2hsv = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), m = Math.max(r, g, b), d = m - Math.min(r, g, b); let H = 0; if (d) H = m === r ? ((g - b) / d + 6) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4; return [H * 60, m ? d / m : 0, m]; };
const hsv2hex = (H, S, V) => '#' + [5, 3, 1].map(n => { const k = (n + H / 60) % 6, v = V - V * S * Math.max(0, Math.min(k, 4 - k, 1)); return Math.round(v * 255).toString(16).padStart(2, '0'); }).join('');
function colorPicker(cur, onChange) {
  let [H, S, V] = rgb2hsv(/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#be6ee0'); const orig = cur;
  openModal(`<h2>Couleur</h2><br><div class="cp"><div class="cp-sv" id="cp-sv"><i id="cp-k"></i></div><input type="range" class="cp-h" id="cp-h" min="0" max="359" value="${Math.round(H)}"></div>
  <div class="cp-row"><div class="cp-prev" id="cp-p"></div><input id="cp-x" maxlength="7" spellcheck="false"></div>
  <div class="cp-sw">${SWATCHES.map(c => `<button type="button" data-sw="${c}" style="--c:${c}" aria-label="${c}"></button>`).join('')}</div>
  <div class="row"><button class="btn" id="cp-ok">Valider</button><button class="btn ghost" id="cp-no">Annuler</button></div>`, sh => {
    const sv = $('#cp-sv', sh), k = $('#cp-k', sh), hs = $('#cp-h', sh), px = $('#cp-x', sh), pv = $('#cp-p', sh);
    const upd = (fire = true) => { const hex = hsv2hex(H, S, V); sv.style.background = `linear-gradient(transparent,#000),linear-gradient(90deg,#fff,hsl(${H},100%,50%))`; k.style.left = S * 100 + '%'; k.style.top = (1 - V) * 100 + '%'; pv.style.background = hex; if (document.activeElement !== px) px.value = hex; if (fire) onChange(hex); };
    const mv = e => { const r = sv.getBoundingClientRect(); S = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); V = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)); upd(); };
    sv.onpointerdown = e => { sv.setPointerCapture(e.pointerId); mv(e); sv.onpointermove = mv; }; sv.onpointerup = () => { sv.onpointermove = null; };
    hs.oninput = () => { H = +hs.value; upd(); };
    px.oninput = () => { if (/^#[0-9a-f]{6}$/i.test(px.value)) { [H, S, V] = rgb2hsv(px.value); hs.value = Math.round(H); upd(); } };
    sh.onclick = e => { const b = e.target.closest('[data-sw]'); if (b) { [H, S, V] = rgb2hsv(b.dataset.sw); hs.value = Math.round(H); upd(); } };
    $('#cp-ok', sh).onclick = closeModal; $('#cp-no', sh).onclick = () => { onChange(orig); closeModal(); }; upd(false);
  });
}
// ---- Fond personnalisable ----
const BG_APPS = [['sched', 'Emploi du temps', '#be6ee0'], ['notes', 'Notes', '#f5a550'], ['social', 'Social', '#50b9d2'], ['sport', 'Sport', '#5acd82'], ['settings', 'Réglages', '#7d91dc']];
const BG_PAT = { squares: ['Carrés arrondis', "<rect x='3' y='3' width='40' height='40' rx='11' fill='none' stroke='white' stroke-opacity='.07' stroke-width='2'/>", 46], dots: ['Points', "<circle cx='12' cy='12' r='2.2' fill='white' fill-opacity='.12'/>", 24], lines: ['Lignes', "<path d='M0 15h30' stroke='white' stroke-opacity='.07' stroke-width='2'/>", 30], diamonds: ['Losanges', "<path d='M20 3l17 17-17 17L3 20z' fill='none' stroke='white' stroke-opacity='.07' stroke-width='2'/>", 40], none: ['Sans motif'] };
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(',');
function applyBg() {
  document.body.dataset.ui = isDS() ? 'ds' : 'classic';
  { const m = get().settings.mode || 'auto'; document.body.dataset.mode = m === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : m; try { Perf.stages.forEach(x => x.noBack = isDS() && document.body.dataset.mode === 'light'); } catch { /* */ } }
  const b = get().settings.bg || {}, col = b.colors || {}, pat = BG_PAT[b.pattern] ? b.pattern : 'squares', sty = b.style || 'glow';
  let css = BG_APPS.map(([k, , d]) => `body[data-tab=${k}]{--hue:${hex2rgb(col[k] || d)}}`).join('');
  const bgs = { glow: 'radial-gradient(120% 90% at 50% 0%,rgba(var(--hue),.55),transparent 70%),linear-gradient(180deg,#171a2b,#0d0f1b)', gradient: 'linear-gradient(160deg,rgba(var(--hue),.6),#0d0f1b 75%)', aurora: 'radial-gradient(70% 50% at 15% 10%,rgba(var(--hue),.5),transparent 70%),radial-gradient(60% 50% at 90% 80%,rgba(var(--hue),.3),transparent 70%),#0d0f1b', flat: 'linear-gradient(rgba(var(--hue),.16),rgba(var(--hue),.16)),#0d0f1b' };
  css += `#bg{background:${bgs[sty] || bgs.glow}}`;
  if (pat === 'none') css += '#bg::before{display:none}'; else { const [, svg, n] = BG_PAT[pat]; css += `#bg::before{background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='${n}' height='${n}'>${svg.replace(/</g, '%3C').replace(/>/g, '%3E')}</svg>")}`; }
  BG_APPS.forEach(([k, , d]) => { const h = (col[k] || d).replace('#', ''); TINT[k] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); });
  try { Ring.draw(); } catch { /* pas encore prêt */ } try { if (ui.tab === 'home') renderHome(); } catch { /* */ }
  let el = document.getElementById('bgstyle'); if (!el) { el = document.createElement('style'); el.id = 'bgstyle'; document.head.appendChild(el); } el.textContent = css;
}
function bgSettingsHTML(s) {
  const b = s.settings.bg || {}, col = b.colors || {};
  const sel = (id, cur, opts) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<h3>Style</h3><div class="field"><label>Interface</label>${sel('ui-style', isDS() ? 'ds' : 'classic', [['ds', 'Portable · beige et gris (par défaut)'], ['classic', 'Classique']])}</div><h3>Fond d'écran</h3>${isDS() ? `<div class="field"><label>Thème</label>${sel('ui-mode', s.settings.mode || 'auto', [['auto', 'Auto (comme ton téléphone)'], ['light', 'Clair'], ['dark', 'Sombre']])}</div>` : `<div class="field"><label>Motif</label>${sel('bg-pat', b.pattern || 'squares', Object.entries(BG_PAT).map(([k, v]) => [k, v[0]]))}</div>`}
  ${isDS() ? '' : `<div class="field"><label>Type de fond</label>${sel('bg-sty', b.style || 'glow', [['glow', 'Halo en haut'], ['gradient', 'Dégradé'], ['aurora', 'Aurore'], ['flat', 'Uni teinté']])}</div>`}
  <div class="field"><label>Couleur de chaque app</label><div class="bgcols">${BG_APPS.map(([k, l, d]) => `<button type="button" class="bgc" data-bgc="${k}" data-def="${d}"><i class="bgsw" style="--c:${col[k] || d}"></i><span>${l}</span></button>`).join('')}</div></div>
  <button class="btn ghost sm" id="bg-reset">↺ Remettre le fond par défaut</button><br><br>`;
}
function renderSettings() {
  const P = $('#p-settings'), s = get(), p = s.profile;
  const sec = (id, title, sub, html, open) => `<details class="sec" ${open ? 'open' : ''}><summary><b>${title}</b><small>${sub}</small></summary><div class="secb">${html}</div></details>`;
  P.innerHTML = topbar('Réglages') + `<div class="glass panel"><div class="scroll"><div class="feed">
  ${sec('acc', '👤 Mon compte', '@' + esc(p.handle) + ' · photo, synchro', `<div class="row" style="margin-bottom:10px"><button data-avatar aria-label="Changer la photo">${avatar({ emoji: p.emoji, avatar: p.avatar }, 'sm')}</button><button class="btn ghost sm" data-avatar>📷 Changer ma photo</button></div><div class="field"><label>Pseudo</label><input id="s-h" value="${esc(p.handle)}"></div>${accountHTML(s).replace('<h3>Compte</h3>', '')}`)}
  ${sec('rem', '🔔 Rappels', 'notes rapides, coiffeur', `<div class="field"><label>Quand me rappeler les rappels rapides ?</label><select id="s-qm">${[['after-class', 'Après mon dernier cours'], ['home', 'Quand je rentre chez moi'], ['time', 'À une heure précise']].map(([k, l]) => `<option value="${k}" ${p.quickMode === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="field" id="s-qtw" style="display:${p.quickMode === 'after-class' ? 'none' : 'flex'}"><label>Heure</label><input id="s-qt" type="time" value="${p.quickTime}"></div>
  <div class="field"><label>Rappel du soir (notes rapides sans date)</label><input id="s-ev" type="time" value="${s.settings.evening || '18:30'}"></div>
  <label class="opt" style="cursor:pointer"><input type="checkbox" id="s-nt" ${s.settings.notifs ? 'checked' : ''} style="width:auto"><span>Recevoir les notifications de rappel</span></label>
  <div class="grid2"><div class="field"><label>✂️ Dernier passage chez le coiffeur</label><input id="s-lc" type="date" value="${p.lastCut || ''}"></div><div class="field"><label>Prochain souhaité</label><input id="s-nc" type="date" value="${p.nextCut || ''}"></div></div>
  <button class="btn ghost sm" id="s-cut">✂️ J'y suis allé aujourd'hui</button>`)}
  ${sec('look', '🎨 Apparence et sons', 'couleurs, fond, sons', `${bgSettingsHTML(s).replace(/<h3>[^<]*<\/h3>/, '')}<label class="opt" style="cursor:pointer"><input type="checkbox" id="s-snd" ${s.settings.sound ? 'checked' : ''} style="width:auto"><span>Sons de l'interface</span></label>`)}
  ${sec('upd', '⬆️ Mise à jour', 'version ' + esc(CONFIG.VERSION), updateHTML().replace('<h3>Mise à jour</h3>', ''))}
  ${sec('danger', '⚠️ Effacer', 'vider cet appareil', '<p class="sub">Efface toutes les données de cet appareil. Ce qui est synchronisé reste sur ton compte.</p><button class="btn ghost sm" id="s-reset">Tout effacer sur cet appareil</button>')}
  <button class="btn" id="s-ok" style="margin-top:12px">✓ Enregistrer</button></div></div></div>`;
}
const bgSave = () => { const s = get(); s.settings.bg = s.settings.bg || {}; applyBg(); saveNow(); };
$('#p-settings').addEventListener('change', e => { if (e.target.id === 'ui-style' || e.target.id === 'ui-mode') { get().settings[e.target.id === 'ui-style' ? 'ui' : 'mode'] = e.target.value; saveNow(); applyBg(); render(); return renderSettings(); } const t = e.target; if (t.id === 's-qm') { const w = $('#s-qtw'); if (w) w.style.display = t.value === 'after-class' ? 'none' : 'flex'; } if (t.id === 'bg-pat' || t.id === 'bg-sty') { const s = get(); s.settings.bg = s.settings.bg || {}; s.settings.bg[t.id === 'bg-pat' ? 'pattern' : 'style'] = t.value; Sound.play('pop'); } if (t.id === 'bg-pat' || t.id === 'bg-sty') bgSave(); });
$('#p-settings').addEventListener('click', async e => {
  if (e.target.closest('#upd-check')) return doUpdateCheck(false);
  if (e.target.closest('#upd-dl')) { if (!updInfo?.url) return; return updateSheet(updInfo); openExternal(updInfo.url); toast(/android/i.test(navigator.userAgent) ? 'Téléchargement lancé dans ton navigateur : ouvre le fichier .apk une fois fini pour installer' : 'Téléchargement lancé : ouvre le fichier une fois fini pour installer'); return; }
  if (e.target.closest('#acc-sync')) { await Sync.tick(); const st = $('#acc-st'); if (st) st.textContent = syncLabel(); return toast(Sync.status === 'ok' ? 'Synchronisé ✓' : syncLabel()); }
  if (e.target.closest('#acc-del')) {
    const h = get().profile.handle;
    return openModal(`<h2>🗑 Supprimer mon compte</h2><p class="sub">Ton compte, tes publications, tes messages et tes fichiers en ligne seront effacés <b>définitivement</b>. Si tu es le créateur d'une classe, elle passe à un autre membre. Pour confirmer, écris ton pseudo : <b>${esc(h)}</b></p><br><div class="field"><input id="del-h" autocapitalize="off" placeholder="${esc(h)}"></div><div class="row"><button class="btn danger" id="del-go">Supprimer pour toujours</button><button class="btn ghost" id="del-x">Annuler</button></div>`, sh => {
      $('#del-x', sh).onclick = closeModal;
      $('#del-go', sh).onclick = async () => {
        if ($('#del-h', sh).value.trim().toLowerCase() !== h.toLowerCase()) return toast('Écris ton pseudo exactement');
        const b = $('#del-go', sh); b.disabled = true; b.textContent = '⏳ Suppression…';
        try { if (online() && get().profile.token) await api.deleteAccount(); } catch (er) { b.disabled = false; b.textContent = 'Supprimer pour toujours'; return toast('Impossible : ' + er.message); }
        localStorage.clear(); try { indexedDB.deleteDatabase('re-uuind-docs'); } catch { /* */ } location.reload();
      };
    });
  }
  if (e.target.closest('#acc-out')) { if (confirm("Se déconnecter ? Les données de cet appareil seront effacées (elles restent sur ton compte).")) { localStorage.clear(); indexedDB.deleteDatabase('re-uuind-docs'); location.reload(); } return; }
  if (e.target.closest('#acc-setpw')) { const pw = $('#acc-pw').value; if (pw.length < 6) return toast('6 caractères minimum'); const p = get().profile; p.pwk = await derivePw(p.handle, pw); try { await api.register(p.handle, p.emoji, p.pwk); saveNow(); toast('Mot de passe défini ✓'); renderSettings(); } catch (er) { p.pwk = undefined; toast(er.message); } return; }
  const bc = e.target.closest('[data-bgc]'); if (bc) { const k = bc.dataset.bgc, s = get(); s.settings.bg = s.settings.bg || {}; return colorPicker(s.settings.bg.colors?.[k] || bc.dataset.def, hex => { (s.settings.bg.colors ||= {})[k] = hex; $('.bgsw', bc).style.setProperty('--c', hex); applyBg(); saveNow(); }); }
  if (e.target.closest('#bg-reset')) { get().settings.bg = {}; bgSave(); return renderSettings(); }
  if (e.target.closest('[data-avatar]')) return changeAvatar();
  if (e.target.closest('#s-cut')) return cutDone();
  if (e.target.closest('#s-reset')) { if (confirm('Effacer toutes les données de cet appareil ?')) { localStorage.clear(); indexedDB.deleteDatabase('re-uuind-docs'); location.reload(); } return; }
  if (!e.target.closest('#s-ok')) return;
  const s = get(), p = s.profile, h = $('#s-h').value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  p.handle = h || p.handle; p.quickMode = $('#s-qm').value; p.quickTime = $('#s-qt').value || '17:00'; get().settings.evening = $('#s-ev')?.value || '18:30';
  p.lastCut = $('#s-lc').value || null; p.nextCut = $('#s-nc').value || null; ui.cutAvg = null;
  s.settings.sound = $('#s-snd').checked; s.settings.notifs = $('#s-nt').checked; 
  Sound.enabled = s.settings.sound; saveNow(); Sound.play('success'); toast('Réglages enregistrés ✓');
  if (s.settings.notifs && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  await ensureAccount(); syncShare(); renderSettings();
});

// ---------- compte / rappels ----------
async function ensureAccount() { const p = get().profile; if (!p.handle || !p.pwk) return; try { if (!p.token) { const r = await api.register(p.handle, p.emoji, p.pwk); if (r.token) { p.token = r.token; saveNow(); } } if (p.avatar && !p.avatarSynced) { await api.setAvatar(p.avatar); p.avatarSynced = true; saveNow(); } } catch { /* hors-ligne */ } }
function reminderTime(dateStr) {
  const p = get().profile;
  if (p.quickMode === 'after-class') { const d = parse(dateStr); const ends = get().events.filter(e => e.cat === 'pro' && e.end && occursOn(e, d)).map(e => e.end).sort(); if (ends.length) return ends[ends.length - 1]; }
  return p.quickTime || '17:00';
}
function eveningSheet(list) {
  openModal(`<h2>🌙 À ne pas oublier</h2><p class="sub">Je te les rappelle chaque soir, jusqu'à ce que tu coches « ne plus me le rappeler ».</p><br>${list.map(n => `<div class="opt"><span style="flex:1"><b>${esc(n.title || (n.body || '').slice(0, 50))}</b></span><label class="chip"><input type="checkbox" data-stop="${n.id}" style="width:auto"> Ne plus me le rappeler</label></div>`).join('')}<br><div class="row"><button class="btn" id="ev-ok">OK</button></div>`, sh => {
    $('#ev-ok', sh).onclick = () => { $$('[data-stop]', sh).forEach(c => { if (c.checked) { const n = get().notes.find(x => x.id === c.dataset.stop); if (n) n.stop = true; } }); save(); closeModal(); render(); };
  });
}
async function tick() {
  const s = get(); if (!s.profile.onboarded) return;
  const now = new Date(), today = iso(now), hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const due = s.notes.filter(n => n.date === today && n.quick && !s.notified['n' + n.id + today]);
  if (due.length && hm >= reminderTime(today)) { due.forEach(n => s.notified['n' + n.id + today] = 1); notify('📝 À ne pas oublier', due.map(n => n.title || n.body.slice(0, 40)).join(' · ')); saveNow(); }
  const eve = s.settings.evening || '18:30';
  if (hm >= eve && !s.notified['eve' + today]) {
    const pend = s.notes.filter(n => n.quick && !n.date && !n.stop);
    if (pend.length) { s.notified['eve' + today] = 1; notify('🌙 À ne pas oublier ce soir', pend.map(n => n.title || (n.body || '').slice(0, 40)).join(' · ')); saveNow(); if (!document.hidden && !modalEl.classList.contains('on')) eveningSheet(pend); }
  }
  const ci = await cutInfo();
  if (ci && today >= ci.remind && !s.notified['cut' + ci.remind]) { s.notified['cut' + ci.remind] = 1; notify('✂️ Coiffeur', `Ça fait un moment ! Délai moyen : ${ci.avg} jours.`); saveNow(); }
}

// ---------- première ouverture ----------
const EMOJIS = ['🙂', '😎', '🦊', '🐸', '🐙', '🦄', '🐼', '🐱', '🌸', '⚡', '🔥', '🎧'];
function loginFlow() {
  openModal(`<h2>🔑 Se connecter</h2><p class="sub">Retrouve ton emploi du temps, tes notes et tes documents sur cet appareil.</p><br>
    <div class="field"><label>Pseudo</label><input id="l-h" placeholder="ton pseudo" autocapitalize="off"></div><div class="field"><label>Mot de passe</label><input id="l-p" type="password" autocomplete="current-password"></div>
    <div class="row"><button class="btn" id="l-ok">Se connecter</button><button class="btn ghost" id="l-no">Retour</button></div>`, sh => {
    $('#l-no', sh).onclick = () => onboarding();
    $('#l-ok', sh).onclick = async () => {
      const h = $('#l-h', sh).value.trim().toLowerCase(), pw = $('#l-p', sh).value; if (!h || !pw) return toast('Remplis les deux champs');
      try {
        const pwk = await derivePw(h, pw), r = await api.login(h, pwk), s = get(), p = s.profile; Object.assign(p, { handle: h, token: r.token, pwk, emoji: r.emoji || p.emoji, avatar: r.avatar || p.avatar, avatarSynced: true });
        const snap = await api.syncGet(); if (snap.data) Sync.apply(snap.data); else p.onboarded = true; s.syncT = snap.t || 0; s.pushedRev = s.rev; saveNow();
        document.body.classList.remove('setup'); closeModal(); Sound.play('success'); toast('Connecté ✓ Tes données sont là'); go(isLand() ? 'home' : 'sched');
      } catch (er) { toast(er.message || 'Connexion impossible'); }
    };
  }, { dismiss: false });
}
// Brouillon gardé en mémoire : si le téléphone recharge l'app (sélecteur de photo, appel, mise en veille…), on reprend où on en était
const OB_KEY = 're-uuind:onboard';
function onboarding() {
  document.body.classList.add('setup');
  const p = get().profile;
  let d = { step: 1, handle: p.handle || '', emoji: p.emoji || '🙂', mode: 'after-class', time: '17:00', sex: null, last: '', next: '' };
  try { d = { ...d, ...JSON.parse(localStorage.getItem(OB_KEY) || '{}') }; } catch { /* */ }
  const keep = () => { try { localStorage.setItem(OB_KEY, JSON.stringify(d)); } catch { /* */ } };
  const dots = n => `<div class="obdots"><i class="${n === 1 ? 'on' : ''}"></i><i class="${n === 2 ? 'on' : ''}"></i></div>`;
  const step1 = () => { d.step = 1; keep(); openModal(`${dots(1)}<h2>👋 Bienvenue</h2><p class="sub">Crée ton compte en 10 secondes. Il te permet de retrouver tout sur un autre téléphone ou PC.</p><br>
    <div class="field"><label>Ton pseudo</label><input id="o-h" value="${esc(d.handle)}" placeholder="ex : lea_42" maxlength="20" autocapitalize="off" autocomplete="username"></div>
    <div class="field"><label>Mot de passe</label><input id="o-pw" type="password" autocomplete="new-password" placeholder="6 caractères minimum"></div>
    <div class="field"><label>Ton avatar</label><div class="row" style="flex-wrap:wrap">${EMOJIS.map(e => `<button class="ico ${d.emoji === e ? 'on' : ''}" data-e="${e}" style="font-size:24px">${e}</button>`).join('')}</div><small class="sub">Tu pourras mettre une photo plus tard dans Réglages.</small></div>
    <button class="btn" id="o-n" style="width:100%">Continuer →</button><button class="btn ghost sm" id="o-login" type="button" style="width:100%;margin-top:8px">J'ai déjà un compte</button>`, sh => {
    $('#o-login', sh).onclick = loginFlow;
    $('#o-h', sh).oninput = e => { d.handle = e.target.value; keep(); };
    $$('[data-e]', sh).forEach(b => b.onclick = () => { d.emoji = b.dataset.e; keep(); $$('[data-e]', sh).forEach(x => x.classList.toggle('on', x === b)); });
    const btn = $('#o-n', sh); let busy = false;
    btn.onclick = async () => {
      if (busy) return;
      const h = $('#o-h', sh).value.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''), pw = $('#o-pw', sh).value; if (h.length < 2) return toast('Pseudo : 2 caractères minimum (lettres, chiffres, _)'); if (pw.length < 6) return toast('Mot de passe : 6 caractères minimum');
      busy = true; btn.disabled = true; btn.textContent = '⏳ Création du compte…';
      try {
        d.handle = h; d.pwk = await derivePw(h, pw);
        if (online()) { try { const r = await api.register(h, d.emoji, d.pwk); d.token = r.token; } catch (er) { if (/pris|409|déjà/i.test(er.message)) { busy = false; btn.disabled = false; btn.textContent = 'Continuer →'; return toast("Ce pseudo est déjà pris. Si c'est ton compte, touche « J'ai déjà un compte »."); } } }
        // le compte est créé : on l'enregistre tout de suite (rien n'est perdu si l'app recharge)
        Object.assign(p, { handle: d.handle, emoji: d.emoji, pwk: d.pwk, token: d.token || p.token }); saveNow(); keep(); step2();
      } catch (er) { busy = false; btn.disabled = false; btn.textContent = 'Continuer →'; toast('Problème : ' + (er.message || er)); }
    };
  }, { dismiss: false }); };
  const step2 = () => { d.step = 2; keep(); openModal(`${dots(2)}<h2>🔔 Tes rappels</h2><p class="sub">Quand veux-tu qu'on te rappelle les petites choses à ne pas oublier ?</p><br>
    ${[['after-class', '🎒', 'Après mon dernier cours'], ['home', '🏠', 'Quand je rentre chez moi'], ['time', '⏰', 'À une heure précise']].map(([k, i, t]) => `<button class="opt ${d.mode === k ? 'on' : ''}" data-m="${k}"><big>${i}</big><span><b>${t}</b></span></button>`).join('')}
    <div class="field" id="o-tw" style="display:${d.mode === 'after-class' ? 'none' : 'flex'}"><label>Heure</label><input id="o-t" type="time" value="${d.time}"></div>
    <details class="sec"><summary><b>✂️ Rappel coiffeur</b><small>facultatif</small></summary><div class="secb">
    <div class="row">${[['garçon', '👦 Garçon'], ['fille', '👧 Fille']].map(([k, l]) => `<button class="btn ghost sm ${d.sex === k ? 'on' : ''}" data-s="${k}">${l}</button>`).join('')}</div>
    <div class="field" style="margin-top:8px"><label>Dernière fois chez le coiffeur</label><input id="o-l" type="date" value="${d.last}" max="${iso(new Date())}"></div></div></details>
    <button class="btn" id="o-n" style="width:100%;margin-top:10px">C'est parti ✓</button>`, sh => {
    $$('[data-m]', sh).forEach(b => b.onclick = () => { d.mode = b.dataset.m; keep(); $$('[data-m]', sh).forEach(x => x.classList.toggle('on', x === b)); $('#o-tw', sh).style.display = d.mode === 'after-class' ? 'none' : 'flex'; });
    $$('[data-s]', sh).forEach(b => b.onclick = () => { d.sex = b.dataset.s; keep(); $$('[data-s]', sh).forEach(x => x.classList.toggle('on', x === b)); });
    $('#o-n', sh).onclick = async () => {
      d.time = $('#o-t', sh).value || '17:00'; d.last = $('#o-l', sh).value;
      Object.assign(p, { quickMode: d.mode, quickTime: d.time, sex: d.sex, lastCut: d.last || null, onboarded: true });
      saveNow(); localStorage.removeItem(OB_KEY); document.body.classList.remove('setup'); closeModal(); Sound.play('success'); toast('Tout est prêt ✓');
      ensureAccount(); go(isLand() ? 'home' : 'sched');
    };
  }, { dismiss: false }); };
  (d.step === 2 && p.pwk ? step2 : step1)();
}


// ---------- messages (façon Slack) : privés + salons, fichiers, envoi direct des gros fichiers ----------
const P2P = makeP2P((to, data) => api.signalSend(to, data).catch(() => {}));
let sigBoost = 0;
function chat() { return get().chat; }
const convTitle = c => c.startsWith('dm:') ? '@' + c.split(':').slice(1).find(x => x !== get().profile.handle) : '#' + c.slice(3);
const convOf = c => (chat().convs[c] ||= { msgs: [], read: 0 });
const lastT = c => { const m = chat().convs[c]?.msgs; return m?.length ? m[m.length - 1].t : 0; };
function unreadOf(c) { const v = chat().convs[c]; return v ? v.msgs.filter(m => m.t > v.read && m.from !== get().profile.handle).length : 0; }
function unreadTotal() { return Object.keys(chat().convs).reduce((n, c) => n + unreadOf(c), 0); }
function socialBadge() { return !!get() && (pendingVotes() || unreadTotal() > 0 || (ui.classUps || []).length > 0); }
const fmtSize = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' Mo' : Math.max(1, Math.round(n / 1e3)) + ' Ko';
const hhmm = t => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const fIcon = f => /pdf/.test(f.mime) ? '📕' : /image/.test(f.mime) ? '🖼' : /word|doc/.test(f.mime) ? '📘' : /zip|rar|7z/.test(f.mime) ? '🗜' : /video/.test(f.mime) ? '🎞' : '📄';
let inboxBusy = false;
async function pollInbox() {
  const me = get().profile; if (!me.handle || inboxBusy || (online() && !me.token)) return; inboxBusy = true;
  try {
    const ch = chat(), r = await api.inbox(Math.max(0, ch.since - 2000), ch.channels); let fresh = 0, fromOthers = 0;
    for (const m of r) { const v = convOf(m.conv); if (v.msgs.some(x => x.id === m.id)) continue; v.msgs.push(m); fresh++; if (m.from !== me.handle) fromOthers++; ch.since = Math.max(ch.since, m.t); }
    if (fresh) {
      Object.values(ch.convs).forEach(v => v.msgs.sort((x, y) => x.t - y.t));
      if (ui.tab === 'social' && ui.sTab === 'msg' && ui.conv && !document.hidden) convOf(ui.conv).read = Date.now() + 1;
      saveNow(); if (fromOthers) Sound.play('pop');
      if (ui.tab === 'social' && ui.sTab === 'msg') renderChat(true); else { Ring.update(); if (ui.tab === 'home') renderHome(); }
    }
  } catch { /* hors-ligne */ } finally { inboxBusy = false; }
}
async function pollSignals() { try { for (const s of await api.signalPoll()) P2P.signal(s.from, s.data).catch(() => {}); } catch { /* */ } }
let pollN = 0;
setInterval(() => { pollN++; const open = ui.tab === 'social' && ui.sTab === 'msg' && !document.hidden; if (open ? pollN % 2 === 0 : pollN % 15 === 0) pollInbox(); if (online() && (P2P.offers.size || Date.now() < sigBoost)) pollSignals(); }, 3000);
function msgHTML(m, i, arr) {
  const me = get().profile.handle, mine = m.from === me, ch = m.conv.startsWith('ch:'), prev = arr[i - 1], day = new Date(m.t).toDateString(), sep = !prev || new Date(prev.t).toDateString() !== day ? `<div class="dsep">${fmtDate(iso(new Date(m.t)))}</div>` : '';
  const file = m.file ? `<div class="fcard" data-mid="${m.id}"><span class="fi">${fIcon(m.file)}</span><div class="fm"><b>${esc(m.file.name)}</b><small>${fmtSize(m.file.size || 0)}${m.file.p2p ? ' · 📡 envoi direct' : ''}</small></div>${mine && m.file.p2p ? '<small>Garde l\'app ouverte</small>' : `<button class="btn sm" data-getfile>⬇ Ouvrir</button><button class="btn ghost sm" data-savedoc title="Ajouter à mes documents">➕</button>`}</div>` : '';
  const text = m.text ? `<div class="mt">${esc(m.text)}</div>` : '';
  if (ch) return sep + `<div class="mrow"><div class="mav">${esc((m.from[0] || '?').toUpperCase())}</div><div class="mb"><div class="mh"><b>@${esc(m.from)}</b><small>${hhmm(m.t)}</small></div>${text}${file}</div></div>`;
  return sep + `<div class="bub ${mine ? 'mine' : 'theirs'}">${text}${file}<small>${hhmm(m.t)}</small></div>`;
}
function renderChat(soft) {
  const P = $('#p-social'), me = get().profile, land = isLand(), conv = ui.conv && chat().convs[ui.conv] ? ui.conv : (land ? ui.conv : null);
  const keep = soft && $('#c-t') ? $('#c-t').value : ui.draft || ''; const oldScroll = $('#msgs'); const atBottom = !oldScroll || oldScroll.scrollHeight - oldScroll.scrollTop - oldScroll.clientHeight < 80;
  const convs = Object.keys(chat().convs).sort((a, b) => lastT(b) - lastT(a));
  const list = `<div class="clist"><div class="row"><button class="btn sm" data-newconv>＋ Nouvelle discussion</button></div>${convs.map(c => { const v = chat().convs[c], l = v.msgs[v.msgs.length - 1], u = unreadOf(c); return `<button class="crow ${c === ui.conv ? 'on' : ''}" data-conv="${c}"><div class="cav">${c.startsWith('ch:') ? '#' : esc((convTitle(c)[1] || '?').toUpperCase())}</div><div class="cm"><b>${esc(convTitle(c))}</b><small>${l ? esc(l.file ? '📎 ' + l.file.name : l.text).slice(0, 40) : 'Aucun message'}</small></div>${u ? `<span class="ub">${u}</span>` : ''}</button>`; }).join('') || '<div class="empty"><big>💬</big>Aucune discussion.<br>Touche « Nouvelle discussion » pour écrire à quelqu\'un ou rejoindre un salon.</div>'}</div>`;
  let thread = '<div class="thread"><div class="empty"><big>💬</big>Choisis une discussion</div></div>';
  if (ui.conv) { const v = convOf(ui.conv); thread = `<div class="thread"><div class="thead">${land ? '' : '<button class="btn ghost sm" data-cback>‹</button>'}<b>${esc(convTitle(ui.conv))}</b>${ui.conv.startsWith('ch:') ? '<span class="chip">salon</span>' : ''}</div><div class="msgs" id="msgs">${v.msgs.map(msgHTML).join('') || '<div class="empty">Écris le premier message 👋</div>'}</div><div class="comp"><button class="sbtn" data-attach aria-label="Joindre un fichier">📎</button><textarea id="c-t" rows="1" placeholder="Écrire un message…">${esc(keep)}</textarea><button class="btn sm" data-send>Envoyer</button></div></div>`; }
  P.innerHTML = topbar('Social', pills(SOC_TABS, 'msg', 'st')) + `<div class="glass panel chat ${ui.conv ? 'inconv' : ''}">${(land || !ui.conv) ? list : ''}${(land || ui.conv) ? thread : ''}</div>`;
  const ms = $('#msgs'); if (ms && (atBottom || !soft)) ms.scrollTop = ms.scrollHeight;
  if (ui.conv) { const v = convOf(ui.conv); if (v.read < lastT(ui.conv)) { v.read = lastT(ui.conv); saveNow(); } }
  const ct = $('#c-t'); if (ct) { ct.oninput = () => { ui.draft = ct.value; ct.style.height = 'auto'; ct.style.height = Math.min(120, ct.scrollHeight) + 'px'; }; ct.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } }; if (!soft) ct.focus?.(); }
}
async function sendMsg(text, file) { try { await api.send(ui.conv, text, file); } catch (er) { toast('Envoi impossible : ' + er.message); return false; } await pollInbox(); return true; }
async function sendText() { const ct = $('#c-t'), t = (ct?.value || '').trim(); if (!t || !ui.conv) return; ct.value = ''; ui.draft = ''; Sound.play('swoosh'); if (!(await sendMsg(t))) { ct.value = t; ui.draft = t; } }
async function attachFile() {
  if (!ui.conv) return; const i = Object.assign(document.createElement('input'), { type: 'file' });
  i.onchange = async () => {
    const f = i.files[0]; if (!f) return; const mime = f.type || '';
    try {
      if (f.size <= CLOUD_MAX) { toast('Envoi du fichier…'); const id = await uploadFile(f, { onProgress: p => toast(`Envoi ${Math.round(p * 100)} %`) }); await sendMsg('', { id, name: f.name, size: f.size, mime, p2p: false }); Sound.play('success'); }
      else { if (!online()) return toast('Les gros fichiers demandent le serveur en ligne'); const id = crypto.randomUUID(); P2P.offer(id, f); await sendMsg('', { id, name: f.name, size: f.size, mime, p2p: true }); toast('📡 Gros fichier : il sera transféré en direct. Garde l\'app ouverte !'); }
    } catch (er) { toast('Fichier non envoyé : ' + er.message); }
  };
  i.click();
}
function showBlob(b, name) { openViewer(b, name); }
async function fetchMsgFile(m) {
  if (m.file.p2p) { if (m.from === get().profile.handle) { toast('C\'est ton envoi : il part quand l\'ami le demande.'); return null; } sigBoost = Date.now() + 120000; toast('📡 Connexion directe…'); const r = await P2P.request(m.from, m.file.id, p => toast(`Réception ${Math.round(p * 100)} %`)); return r.blob; }
  toast('Téléchargement…'); return (await downloadFile(m.file.id, p => toast(`Téléchargement ${Math.round(p * 100)} %`))).blob;
}
function chatClick(t) {
  const nc = t.closest('[data-newconv]'); if (nc) { newConvSheet(); return true; }
  const c = t.closest('[data-conv]'); if (c) { ui.conv = c.dataset.conv; ui.draft = ''; Sound.play('swoosh'); renderChat(); return true; }
  if (t.closest('[data-cback]')) { ui.conv = null; renderChat(); return true; }
  if (t.closest('[data-send]')) { sendText(); return true; }
  if (t.closest('[data-attach]')) { attachFile(); return true; }
  const g = t.closest('[data-getfile],[data-savedoc]'); if (g) {
    const m = chat().convs[ui.conv]?.msgs.find(x => x.id === g.closest('[data-mid]').dataset.mid); if (!m) return true; const save2 = g.hasAttribute('data-savedoc');
    fetchMsgFile(m).then(async b => { if (!b) return; if (save2) { const id = uid(); await S.putBlob(id, b); get().docs.push({ id, name: m.file.name, type: m.file.mime || '', size: m.file.size, tag: 'Document', added: Date.now() }); save(); Sound.play('success'); toast('➕ Ajouté à tes documents'); } else { showBlob(b, m.file.name); toast('✓ Fichier reçu'); } }).catch(er => toast(er.message));
    return true;
  }
  return false;
}
async function newConvSheet() {
  let users = []; try { users = await api.users(); } catch { /* */ } const me = get().profile.handle;
  openModal(`<h2>💬 Nouvelle discussion</h2><div class="sub" style="margin:6px 0 10px">Écrire à quelqu'un</div><div class="ulist">${users.filter(u => u.handle !== me && u.followed).map(u => `<button class="crow" data-dm="${esc(u.handle)}"><div class="cav">${esc(u.emoji || '🙂')}</div><div class="cm"><b>@${esc(u.handle)}</b><small>${lastSeen(u)}</small></div></button>`).join('') || '<div class="sub">Tu ne suis encore personne. Abonne-toi à quelqu\'un dans Social → Personnes pour pouvoir lui écrire.</div>'}</div>
    <div class="sub" style="margin:14px 0 6px">Ou rejoindre / créer un salon (comme #classe)</div><div class="row"><input id="ch-n" placeholder="ex : classe_but1" style="flex:1" autocapitalize="off"><button class="btn sm" id="ch-go">Rejoindre</button></div>`, sh => {
    $$('[data-dm]', sh).forEach(b => b.onclick = () => { const o = b.dataset.dm, conv = ['dm', ...[me, o].sort()].join(':'); convOf(conv); ui.conv = conv; saveNow(); closeModal(); renderChat(); });
    $('#ch-go', sh).onclick = () => { const n = $('#ch-n', sh).value.trim().toLowerCase().replace(/^#/, '').replace(/[^a-z0-9_-]/g, ''); if (n.length < 2) return toast('Nom de salon : 2 caractères minimum'); const ch = chat(); if (!ch.channels.includes(n)) ch.channels.push(n); ui.conv = 'ch:' + n; convOf(ui.conv); saveNow(); closeModal(); renderChat(); pollInbox(); };
  });
}

// ---------- recherche globale ----------
function nextDateOf(ev) { const t0 = new Date(); t0.setHours(0, 0, 0, 0); for (let i = 0; i < 400; i++) { const d = addDays(t0, i); if (occursOn(ev, d)) return d; } return ev.date ? parse(ev.date) : null; }
function openSearch() {
  openModal(`<div class="srch"><input id="q-in" placeholder="Rechercher un cours, une note, un document, quelqu'un, un message…" autocomplete="off"></div><div id="q-res" class="qres"></div>`, sh => {
    const inp = $('#q-in', sh), res = $('#q-res', sh);
    const run = async () => {
      const q = inp.value.trim().toLowerCase(); if (!q) { res.innerHTML = '<div class="sub" style="padding:12px">Tape pour chercher dans tout ce que tu as sur l\'app.</div>'; return; }
      const s = get(), has = x => String(x || '').toLowerCase().includes(q), out = [];
      s.events.filter(e => has(e.title) || has(e.note) || has(e.need)).slice(0, 8).forEach(e => { const d = nextDateOf(e); out.push(['📅', e.title, d ? fmtDate(iso(d)) : '', () => { if (d) { ui.weekOff = Math.round((mondayOf(d) - mondayOf(new Date())) / (7 * 864e5)); ui.selDay = (d.getDay() + 6) % 7; } ui.cat = e.cat === 'sport' ? 'perso' : e.cat === 'quick' ? 'perso' : e.cat; go('sched'); }]); });
      s.notes.filter(n => has(n.title) || has(n.body)).slice(0, 8).forEach(n => out.push([n.mode === 'note' ? '⚡' : '📝', n.title || (n.body || '').split('\n')[0].slice(0, 40) || 'Note', (n.body || '').slice(0, 50), () => { go('notes'); openNote(n.id); }]));
      s.docs.filter(d => has(d.name) || has(d.tag)).slice(0, 6).forEach(d => out.push([docIcon(d), d.name, d.tag || 'Document', () => { ui.nMode = 'long'; go('notes'); docSheet(d.id); }]));
      Object.entries(chat().convs).forEach(([c, v]) => { const hit = v.msgs.filter(m => has(m.text) || has(m.file?.name)).slice(-2); if (hit.length || has(convTitle(c))) out.push(['💬', convTitle(c), hit.length ? esc(hit[hit.length - 1].text || hit[hit.length - 1].file.name).slice(0, 50) : '', () => { ui.sTab = 'msg'; ui.conv = c; go('social'); }]); });
      try { (await api.users()).filter(u => has(u.handle) && u.handle !== s.profile.handle).slice(0, 4).forEach(u => out.push(['👤', '@' + u.handle, lastSeen(u), () => { go('social'); userSheet(u.handle); }])); } catch { /* */ }
      window.__qres = out; res.innerHTML = out.map((o, i) => `<button class="qr" data-qi="${i}"><span>${o[0]}</span><div><b>${esc(o[1])}</b><small>${o[2] && String(o[2]).includes('&') ? o[2] : esc(o[2])}</small></div></button>`).join('') || '<div class="sub" style="padding:12px">Aucun résultat.</div>';
    };
    inp.oninput = run; run(); setTimeout(() => inp.focus(), 60);
    res.onclick = e => { const b = e.target.closest('[data-qi]'); if (b) { const f = window.__qres[+b.dataset.qi][3]; closeModal(); f(); } };
    inp.onkeydown = e => { if (e.key === 'Enter') { const b = $('[data-qi]', res); if (b) b.click(); } };
  });
}
document.addEventListener('click', e => { if (e.target.closest('[data-search]')) openSearch(); });
document.addEventListener('keydown', e => { if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName))) { e.preventDefault(); if (get().profile.onboarded && !modalEl.classList.contains('on')) openSearch(); } });

// ---------- widgets (dans l'app) ----------
function widgetsHTML() {
  const s = get(), now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), cur = hhmm(now.getTime()).padStart(5, '0');
  let nxt = null, ev = null;
  for (let i = 0; i < 8 && !nxt; i++) { const d = addDays(today, i), l = s.events.filter(e => e.cat !== 'sport' && e.kind !== 'eval' && e.start && occursOn(e, d) && (i > 0 || e.start > cur)).sort((x, y) => x.start.localeCompare(y.start)); if (l.length) nxt = { e: l[0], i }; }
  for (let i = 0; i < 120 && !ev; i++) { const d = addDays(today, i), l = s.events.filter(e => e.kind === 'eval' && occursOn(e, d)); if (l.length) ev = { e: l[0], i }; }
  const w = s.sport.water[iso(today)] || 0, wt = waterTarget(), un = unreadTotal(), q = s.notes.filter(n => n.quick && n.date === iso(today)).length;
  const rel = i => i === 0 ? "aujourd'hui" : i === 1 ? 'demain' : `dans ${i} j`;
  return `<div class="widgets">
    <div class="wg" data-wg="sched"><small>Prochain cours</small>${nxt ? `<b>${esc(nxt.e.title)}</b><span>${rel(nxt.i)} · ${esc(nxt.e.start)}</span>` : '<b>—</b><span>Rien de prévu</span>'}</div>
    <div class="wg red" data-wg="sched"><small>Prochaine évaluation</small>${ev ? `<b>${esc(ev.e.title)}</b><span>${ev.i === 0 ? "C'est aujourd'hui !" : 'J-' + ev.i}</span>` : '<b>—</b><span>Aucune</span>'}</div>
    <div class="wg blue" data-wg="msg"><small>Messages</small><b>${un || 'Aucun'}</b><span>${un ? 'non lu' + (un > 1 ? 's' : '') : 'à jour'}${q ? ` · ⚡ ${q} note${q > 1 ? 's' : ''} rapide${q > 1 ? 's' : ''}` : ''}</span></div></div>`;
}
document.addEventListener('click', e => { const w = e.target.closest('[data-wg]'); if (!w) return; const k = w.dataset.wg; if (k === 'msg') { ui.sTab = 'msg'; go('social'); } else go(k); });

// ---------- partage vers l'app (note depuis un texte reçu) ----------
window.__shareIn = (text, title) => { const n = { id: uid(), mode: 'text', title: title || 'Partagé', body: text || '', created: Date.now(), quick: false }; get().notes.push(n); save(); go('notes'); openNote(n.id); toast('Note créée depuis le partage ✓'); };

// ---------- compte & mises à jour (Réglages) ----------
async function openExternal(url) {
  const T = window.__TAURI__;
  // 1) côté Rust (aucune restriction de permission) — ouvre le navigateur du téléphone / PC
  try { if (T?.core?.invoke) { await T.core.invoke('open_original', { uri: url, appName: null }); return true; } } catch { /* on essaie autre chose */ }
  try { if (T?.opener?.openUrl) { await T.opener.openUrl(url); return true; } } catch { /* */ }
  const w = window.open(url, '_blank'); if (!w) location.href = url; return true;
}
const syncLabel = () => ({ idle: 'en attente', sync: 'synchronisation…', ok: '✓ à jour', err: '⚠ ' + Sync.error })[Sync.status];
function accountHTML(s) {
  const p = s.profile; return `<h3>Compte</h3><div class="box" style="margin-bottom:12px"><div class="mrow"><span>Connecté en tant que</span><b>@${esc(p.handle)}</b></div><div class="mrow"><span>Synchro entre appareils</span><b id="acc-st">${online() ? syncLabel() : 'serveur non configuré'}</b></div>
  ${p.pwk ? '' : `<div class="field" style="margin-top:10px"><label>Protège ton compte avec un mot de passe</label><input id="acc-pw" type="password" placeholder="6 caractères minimum"><button class="btn sm" id="acc-setpw" style="margin-top:8px;align-self:flex-start">Définir</button></div>`}
  <div class="row" style="margin-top:10px"><button class="btn ghost sm" id="acc-sync">↻ Synchroniser maintenant</button><button class="btn ghost sm" id="acc-out">Se déconnecter</button></div><button class="btn ghost sm danger-t" id="acc-del" style="margin-top:10px">🗑 Supprimer mon compte</button><p class="sub" style="margin-top:8px">Sur un autre appareil : « J'ai déjà un compte » au premier lancement. Notes, emploi du temps, documents (≤ 25 Mo) et sport suivent.</p></div>`;
}
function updateHTML() { if (!isTauri()) return `<h3>Mise à jour</h3><div class="box"><div class="mrow"><span>Version web</span><b>${esc(CONFIG.VERSION)}</b></div><p class="sub" style="margin-top:6px">Se met à jour toute seule à chaque ouverture.</p></div><br>`; return `<h3>Mise à jour</h3><div class="box"><div class="mrow"><span>Version installée</span><b>${esc(CONFIG.VERSION)}</b></div>${CONFIG.REPO ? '' : `<div class="field" style="margin-top:8px"><label>Dépôt GitHub des versions (ex : pseudo/re-uuind)</label><input id="upd-repo" value="${esc(get().settings.repo || '')}" placeholder="pseudo/re-uuind"></div>`}<div id="upd-res" class="sub" style="margin:8px 0"></div><button class="btn sm" id="upd-check">🔄 Vérifier les mises à jour</button></div><br>`; }
let updInfo = null;
async function doUpdateCheck(silent) {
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
const TW_H = [...Array(24)].map((_, i) => String(i).padStart(2, '0')), TW_M = [...Array(12)].map((_, i) => String(i * 5).padStart(2, '0')), TW_IH = 40;
function timeWheel(inp) {
  if (inp.dataset.tw) return; inp.dataset.tw = '1'; inp.style.display = 'none';
  const w = document.createElement('div'); w.className = 'tw';
  w.innerHTML = `<div class="twc">${TW_H.map(x => `<div>${x}</div>`).join('')}</div><b>:</b><div class="twc">${TW_M.map(x => `<div>${x}</div>`).join('')}</div>`;
  inp.after(w);
  const [ch, cm] = w.querySelectorAll('.twc');
  const idx = c => Math.max(0, Math.min(c.children.length - 1, Math.round(c.scrollTop / TW_IH)));
  const paint = () => [ch, cm].forEach(c => { const i = idx(c); [...c.children].forEach((d, j) => d.classList.toggle('on', j === i)); });
  const place = () => { const [h, m] = (inp.value || '08:00').split(':').map(Number); ch.scrollTop = (h || 0) * TW_IH; cm.scrollTop = (Math.round((m || 0) / 5) % 12) * TW_IH; paint(); };
  let t;
  const settle = () => { paint(); clearTimeout(t); t = setTimeout(() => { const v = TW_H[idx(ch)] + ':' + TW_M[idx(cm)]; if (inp.value !== v) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); } }, 140); };
  ch.addEventListener('scroll', settle, { passive: true }); cm.addEventListener('scroll', settle, { passive: true });
  [ch, cm].forEach(c => c.addEventListener('click', e => { const i = [...c.children].indexOf(e.target); if (i >= 0) c.scrollTo({ top: i * TW_IH, behavior: 'smooth' }); }));
  requestAnimationFrame(place);
}
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.matches?.('input[type=time]')) timeWheel(n); n.querySelectorAll?.('input[type=time]').forEach(timeWheel); }))).observe(document.body, { childList: true, subtree: true });

// ---------- mise à jour : proposée toute seule au lancement ----------
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
function installSheet() {
  if (modalEl.classList.contains('on')) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  get().settings.installAsked = Date.now(); saveNow();
  openModal(`<h2>📲 Ajouter à l'écran d'accueil</h2><p class="sub">Pour l'ouvrir comme une vraie app, en plein écran, avec son icône.</p>${ios ? '<ol class="steps"><li>Touche le bouton <b>Partager</b> ⬆️ en bas de Safari.</li><li>Choisis <b>Sur l\'écran d\'accueil</b>.</li><li>Touche <b>Ajouter</b>.</li></ol>' : deferredInstall ? '' : '<ol class="steps"><li>Ouvre le menu ⋮ du navigateur.</li><li>Choisis <b>Installer l\'application</b> ou <b>Ajouter à l\'écran d\'accueil</b>.</li></ol>'}<div class="row" style="margin-top:12px"><button class="btn" id="in-go">${deferredInstall ? '📲 Installer' : 'Compris'}</button><button class="btn ghost" id="in-no">Plus tard</button></div>`, sh => {
    $('#in-no', sh).onclick = closeModal;
    $('#in-go', sh).onclick = async () => { if (deferredInstall) { deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch { /* */ } deferredInstall = null; } closeModal(); };
  });
}
function updateSheet(u) {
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

// ---------- démarrage ----------
(async function init() {
  S.load(); Sound.enabled = get().settings.sound; Sound.init(); applyBg();
  go(isLand() && get().profile.onboarded ? 'home' : 'sched');
  if (!get().profile.onboarded) onboarding(); else { if (ui.tab === 'home') renderHome(); ensureAccount(); setTimeout(() => socLoad(), 1500); loadPolls().then(() => ui.tab === 'sched' && renderSched()); loadClassUpdates().then(() => { askGroups(); ui.tab === 'sched' && renderSched(); }); syncIcs(); setInterval(() => { if (!document.hidden) { loadClassUpdates(); syncIcs(); } }, 120000); }
  tick(); setInterval(tick, 30000);
  Sync.onApply = () => { Ring.update(); updateHB(); render(); }; Sync.start(); pollInbox();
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
  const beat = () => { if (!document.hidden && online() && get().profile.token) api.ping().catch(() => {}); }; beat(); setInterval(beat, 60000); document.addEventListener('visibilitychange', beat);
  if ('Notification' in window && Notification.permission === 'default' && get().profile.onboarded) { /* demandé dans Réglages */ }
  window.addEventListener('beforeunload', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.__reuuind = { ui, go, get }; // debug
})();
