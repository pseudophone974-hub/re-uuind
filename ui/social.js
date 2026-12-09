// Messages (discussions, annonces de classe), amis par code, classes
import * as S from './store.js';
import { get, save, saveNow, uid, iso } from './store.js';
import { api, online } from './api.js';
import { uploadFile, downloadFile, CLOUD_MAX } from './cloud.js';
import { makeP2P } from './p2p.js';
import { Sound } from './sound.js';
import { $, $$, esc, ui, ctx, toast, openModal, closeModal, confirmSheet, isOpen, fmtDate, hhmm, timeAgo, fmtSize, scopeLabel, avatarHTML } from './kit.js';
import { myClasses, evOfGroup, syncClassToSched, loadAnn, annCache, annUnread, markAnnSeen, loadClassUpdates } from './data.js';
import { openViewer } from './viewer.js';

const chat = () => get().chat;
const convOf = c => (chat().convs[c] ||= { msgs: [], read: 0 });
const lastT = c => { const m = chat().convs[c]?.msgs; return m?.length ? m[m.length - 1].t : 0; };
const unreadOf = c => { const v = chat().convs[c]; return v ? v.msgs.filter(m => m.t > v.read && m.from !== get().profile.handle).length : 0; };
const unreadTotal = () => Object.keys(chat().convs).reduce((n, c) => n + unreadOf(c), 0);
export const msgBadge = () => !!get() && (unreadTotal() > 0 || annUnread() > 0);
const friends = () => get().friendsCache || [];
const classOfConv = c => c.startsWith('ch:') ? get().classes[c.slice(3, 15)] : null;
function convTitle(c) {
  if (c.startsWith('dm:')) return '@' + c.split(':').slice(1).find(x => x !== get().profile.handle);
  const cl = classOfConv(c); if (!cl) return 'Classe'; const k = c.slice(16); return k !== '' ? `${cl.code} · ${cl.groups[+k] || ''}` : `${cl.code} · toute la classe`;
}
const convIcon = c => c.startsWith('dm:') ? (() => { const h = c.split(':').slice(1).find(x => x !== get().profile.handle), f = friends().find(x => x.handle === h); return avatarHTML(f || { handle: h }, 'sm'); })() : '<div class="av sm">🏫</div>';
const dmId = o => ['dm', ...[get().profile.handle, o].sort()].join(':');
const fIcon = f => /pdf/.test(f.mime) ? '📕' : /image/.test(f.mime) ? '🖼' : /word|doc/.test(f.mime) ? '📘' : /zip|rar|7z/.test(f.mime) ? '🗜' : /video/.test(f.mime) ? '🎞' : '📄';

// ---------- réseau des messages ----------
const P2P = makeP2P((to, data) => api.signalSend(to, data).catch(() => {}));
let sigBoost = 0, inboxBusy = false, pollN = 0;
export async function pollInbox() {
  const me = get().profile; if (!me.handle || inboxBusy || !online() || !me.token) return; inboxBusy = true;
  try {
    const ch = chat(), r = await api.inbox(Math.max(0, ch.since - 2000), []); let fresh = 0, others = 0;
    for (const m of r) { const v = convOf(m.conv); if (v.msgs.some(x => x.id === m.id)) continue; v.msgs.push(m); fresh++; if (m.from !== me.handle) others++; ch.since = Math.max(ch.since, m.t); }
    if (fresh) {
      Object.values(ch.convs).forEach(v => v.msgs.sort((x, y) => x.t - y.t));
      if (ui.tab === 'msg' && ui.conv && !document.hidden) convOf(ui.conv).read = Date.now() + 1;
      saveNow(); if (others) Sound.play('pop'); ctx.renderTabs(); if (ui.tab === 'msg') renderMsg(true);
    }
  } catch { /* hors-ligne */ } finally { inboxBusy = false; }
}
async function pollSignals() { try { for (const s of await api.signalPoll()) P2P.signal(s.from, s.data).catch(() => {}); } catch { /* */ } }
export function startMsgPolling() {
  setInterval(() => { pollN++; const open = ui.tab === 'msg' && !document.hidden; if (open ? pollN % 2 === 0 : pollN % 15 === 0) pollInbox(); if (online() && (P2P.offers.size || Date.now() < sigBoost)) pollSignals(); if (open && ui.msgTab === 'ann' && pollN % 6 === 0) loadAnn().then(() => renderMsg(true)); }, 3000);
}
export const openAnnouncements = () => { ui.msgTab = 'ann'; ctx.go('msg'); };

// ---------- écran Messages ----------
const msgHTML = (m, i, arr) => {
  const me = get().profile.handle, mine = m.from === me, ch = m.conv.startsWith('ch:'), prev = arr[i - 1], sep = !prev || new Date(prev.t).toDateString() !== new Date(m.t).toDateString() ? `<div class="dsep">${fmtDate(iso(new Date(m.t)))}</div>` : '';
  const file = m.file ? `<div class="fcard" data-mid="${m.id}"><span class="fi">${fIcon(m.file)}</span><div class="fm"><b>${esc(m.file.name)}</b><small>${fmtSize(m.file.size || 0)}${m.file.p2p ? ' · envoi direct' : ''}</small></div>${mine && m.file.p2p ? '' : '<button class="btn sm" data-getfile>Ouvrir</button>'}</div>` : '';
  return sep + `<div class="bub ${mine ? 'mine' : ''}">${ch && !mine ? `<span class="who">@${esc(m.from)}</span>` : ''}${m.text ? esc(m.text) : ''}${file}<small>${hhmm(m.t)}</small></div>`;
};
export function renderMsg(soft) {
  const P = $('#p-msg'), logged = online() && get().profile.token;
  if (!logged) { P.innerHTML = `<div class="head"><h1>Messages</h1></div><div class="empty"><big>💬</big>Les messages et les annonces demandent le compte en ligne.<br>Connecte-toi dans l'onglet Moi.</div>`; return; }
  if (ui.conv && !soft) { convOf(ui.conv).read = Date.now() + 1; saveNow(); }
  if (ui.conv) return renderThread(P, soft);
  const dot = annUnread() > 0, cls = myClasses();
  if (ui.msgTab === 'ann') markAnnSeen();
  let body;
  if (ui.msgTab === 'ann') {
    const list = annCache();
    body = `<button class="btn block" data-newann style="margin-bottom:12px">📢 Publier une annonce</button>${list.map(a => `<div class="card ann ${a.imp ? 'imp' : ''}"><div class="mt">${a.imp ? '<span class="chip bad">Important</span>' : ''}<span class="chip ac">🏫 ${esc(a.code)}</span><span class="chip">${esc(scopeLabel(a.scope === '*' ? ['*'] : a.scope.split(',').filter(Boolean)))}</span><span class="grow"></span>${timeAgo(a.t)}</div>${a.title ? `<h3>${esc(a.title)}</h3>` : ''}<p>${esc(a.text)}</p>${a.file ? `<div class="fcard" data-annfile="${a.id}"><span class="fi">${fIcon(a.file)}</span><div class="fm"><b>${esc(a.file.name)}</b><small>${fmtSize(a.file.size || 0)}</small></div><button class="btn sm">Ouvrir</button></div>` : ''}<div class="mt" style="margin-top:8px">@${esc(a.author)}<span class="grow"></span>${a.canDel ? `<button class="chip" data-anndel="${a.id}">Supprimer</button>` : ''}</div></div>`).join('') || `<div class="empty"><big>📢</big>Aucune annonce.<br>Un prof ou un élève peut en publier une pour la classe ou un groupe, sans mélanger avec le reste.</div>`}`;
  } else {
    const convIds = new Set(Object.keys(chat().convs).filter(c => c.startsWith('dm:')));
    friends().forEach(f => convIds.add(dmId(f.handle)));
    const dms = [...convIds].sort((a, b) => lastT(b) - lastT(a));
    const clsRows = cls.flatMap(c => [`ch:${c.id}`, ...c.groups.map((g, i) => ({ id: `ch:${c.id}-${i}`, g })).filter(x => !c.grp || x.g === c.grp || c.owner === get().profile.handle).map(x => x.id)]);
    const row = c => { const v = chat().convs[c], l = v?.msgs[v.msgs.length - 1], u = unreadOf(c); return `<button class="li" data-conv="${c}">${convIcon(c)}<span class="tx"><b>${esc(convTitle(c))}</b><small>${l ? esc(l.text || '📎 ' + (l.file?.name || 'fichier')) : 'Aucun message'}</small></span>${l ? `<small>${hhmm(l.t)}</small>` : ''}${u ? `<span class="bdg">${u}</span>` : ''}</button>`; };
    body = `${cls.length ? `<div class="stitle">Mes classes</div><div class="list">${clsRows.map(row).join('')}</div>` : ''}
    <div class="stitle">Mes amis <button class="chip ac" data-addfriend style="margin-left:auto">＋ Ajouter avec un code</button></div>
    ${dms.length ? `<div class="list">${dms.map(row).join('')}</div>` : `<div class="card sub" style="text-align:center">Pas encore d'ami. Échange ton code ami avec quelqu'un pour discuter. Personne ne peut te trouver sans ce code.</div>`}`;
  }
  P.innerHTML = `<div class="head"><h1>Messages</h1></div><div class="seg"><button class="${ui.msgTab === 'chat' ? 'on' : ''}" data-mtab="chat">Discussions${unreadTotal() ? '<i class="dot"></i>' : ''}</button><button class="${ui.msgTab === 'ann' ? 'on' : ''}" data-mtab="ann">Annonces${dot && ui.msgTab !== 'ann' ? '<i class="dot"></i>' : ''}</button></div>${body}`;
}
function renderThread(P, soft) {
  const keep = soft && $('#c-t') ? $('#c-t').value : ui.draft || '', old = $('#msgs'), atBottom = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80, v = convOf(ui.conv), isDm = ui.conv.startsWith('dm:');
  P.innerHTML = `<div class="head"><h1>Messages</h1></div><div class="thread"><div class="thead"><button class="ibtn" data-cback aria-label="Retour">‹</button>${convIcon(ui.conv)}<b>${esc(convTitle(ui.conv))}</b></div><div class="msgs" id="msgs">${v.msgs.map(msgHTML).join('') || `<div class="empty"><big>👋</big>Écris le premier message.${isDm ? '' : '<br><small>Seuls les membres de cette classe voient cette discussion.</small>'}</div>`}</div><div class="compose"><button class="ibtn" data-attach aria-label="Joindre un fichier">📎</button><textarea id="c-t" rows="1" placeholder="Message">${esc(keep)}</textarea><button class="ibtn ac" data-send aria-label="Envoyer">➤</button></div></div>`;
  const ms = $('#msgs'); if (ms && (atBottom || !soft)) ms.scrollTop = ms.scrollHeight;
  const ct = $('#c-t'); if (ct) { ct.oninput = () => { ui.draft = ct.value; ct.style.height = 'auto'; ct.style.height = Math.min(120, ct.scrollHeight) + 'px'; }; ct.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !/Android|iPhone|iPad/i.test(navigator.userAgent)) { e.preventDefault(); sendText(); } }; if (!soft) ct.focus?.(); }
}
async function sendMsg(text, file) { try { await api.send(ui.conv, text, file); } catch (er) { toast('Envoi impossible : ' + er.message); return false; } await pollInbox(); return true; }
async function sendText() { const ct = $('#c-t'), t = (ct?.value || '').trim(); if (!t || !ui.conv) return; ct.value = ''; ui.draft = ''; Sound.play('swoosh'); if (!(await sendMsg(t))) { ct.value = t; ui.draft = t; } }
async function attachFile() {
  if (!ui.conv) return; const i = Object.assign(document.createElement('input'), { type: 'file' });
  i.onchange = async () => {
    const f = i.files[0]; if (!f) return; const mime = f.type || '';
    try {
      if (f.size <= CLOUD_MAX) { toast('Envoi du fichier…'); const id = await uploadFile(f, { onProgress: p => toast(`Envoi ${Math.round(p * 100)} %`) }); await sendMsg('', { id, name: f.name, size: f.size, mime, p2p: false }); Sound.play('success'); }
      else { const id = crypto.randomUUID(); P2P.offer(id, f); await sendMsg('', { id, name: f.name, size: f.size, mime, p2p: true }); toast('Gros fichier : transfert direct, garde l\'app ouverte.'); }
    } catch (er) { toast('Fichier non envoyé : ' + er.message); }
  };
  i.click();
}
async function fetchMsgFile(m) {
  if (m.file.p2p) { if (m.from === get().profile.handle) { toast("C'est ton envoi : il part quand l'ami le demande."); return null; } sigBoost = Date.now() + 120000; toast('Connexion directe…'); return (await P2P.request(m.from, m.file.id, p => toast(`Réception ${Math.round(p * 100)} %`))).blob; }
  toast('Téléchargement…'); return (await downloadFile(m.file.id, p => toast(`Téléchargement ${Math.round(p * 100)} %`))).blob;
}
export function bindMsg() {
  $('#p-msg').addEventListener('click', async e => {
    const t = e.target;
    const tb = t.closest('[data-mtab]'); if (tb) { ui.msgTab = tb.dataset.mtab; if (ui.msgTab === 'ann') loadAnn().then(() => ui.tab === 'msg' && renderMsg(true)); return renderMsg(); }
    const c = t.closest('[data-conv]'); if (c) { ui.conv = c.dataset.conv; ui.draft = ''; Sound.play('swoosh'); convOf(ui.conv); return renderMsg(); }
    if (t.closest('[data-cback]')) { ui.conv = null; return renderMsg(); }
    if (t.closest('[data-send]')) return sendText();
    if (t.closest('[data-attach]')) return attachFile();
    if (t.closest('[data-addfriend]')) return addFriendSheet();
    if (t.closest('[data-newann]')) return annSheet();
    const ad = t.closest('[data-anndel]'); if (ad) return confirmSheet('Supprimer cette annonce ?', 'Supprimer', async () => { try { await api.annDel(ad.dataset.anndel); await loadAnn(); renderMsg(true); } catch (er) { toast(er.message); } });
    const af = t.closest('[data-annfile]'); if (af) { const a = annCache().find(x => x.id === af.dataset.annfile); if (!a) return; try { toast('Téléchargement…'); const r = await downloadFile(a.file.id); openViewer(r.blob, a.file.name); } catch (er) { toast('Impossible : ' + er.message); } return; }
    const g = t.closest('[data-getfile]'); if (g) {
      const m = chat().convs[ui.conv]?.msgs.find(x => x.id === g.closest('[data-mid]').dataset.mid); if (!m) return;
      try { const b = await fetchMsgFile(m); if (b) openViewer(b, m.file.name); } catch (er) { toast('Impossible : ' + er.message); }
    }
  });
}

// ---------- annonces ----------
function annSheet() {
  const cls = myClasses(); if (!cls.length) return toast("Rejoins d'abord une classe (onglet Moi)");
  let cid = cls[0].id, scope = ['*'], file = null;
  const draw = sh => {
    const c = get().classes[cid];
    sh.innerHTML = `<h2>📢 Nouvelle annonce</h2><p class="sub">Seule l'audience choisie la verra.</p><br>
    ${cls.length > 1 ? `<div class="field"><label>Classe</label><select id="a-c">${cls.map(x => `<option value="${x.id}" ${x.id === cid ? 'selected' : ''}>${esc(x.code)}</option>`).join('')}</select></div>` : ''}
    <div class="field"><label>Pour qui ?</label><div class="gchips"><button class="gchip ${scope.includes('*') ? 'on' : ''}" data-sc="*">Toute la classe</button>${c.groups.map(g => `<button class="gchip ${scope.includes(g) ? 'on' : ''}" data-sc="${esc(g)}">Groupe ${esc(g)}</button>`).join('')}</div></div>
    <div class="field"><label>Titre (facultatif)</label><input id="a-t" maxlength="80" placeholder="Cours annulé, rendu décalé…"></div>
    <div class="field"><label>Message</label><textarea id="a-x" maxlength="1500" placeholder="Écris ton annonce…"></textarea></div>
    <label class="opt" style="cursor:pointer"><input type="checkbox" id="a-i"><span><b>Important</b><small>Mis en avant et notifié</small></span></label>
    <div class="row" style="margin-bottom:12px"><button class="btn ghost sm" id="a-f">📎 ${file ? esc(file.name) : 'Joindre un fichier (PDF…)'}</button></div>
    <div class="row"><button class="btn" id="a-ok">Publier</button><button class="btn ghost" id="a-no">Annuler</button></div>`;
    const keep = () => { sh._t = $('#a-t', sh).value; sh._x = $('#a-x', sh).value; sh._i = $('#a-i', sh).checked; };
    if (sh._t) $('#a-t', sh).value = sh._t; if (sh._x) $('#a-x', sh).value = sh._x; if (sh._i) $('#a-i', sh).checked = true;
    const ac = $('#a-c', sh); if (ac) ac.onchange = () => { keep(); cid = ac.value; scope = ['*']; draw(sh); };
    $$('[data-sc]', sh).forEach(b => b.onclick = () => { keep(); const k = b.dataset.sc; if (k === '*') scope = ['*']; else { scope = scope.filter(x => x !== '*'); scope = scope.includes(k) ? scope.filter(x => x !== k) : [...scope, k]; if (!scope.length) scope = ['*']; } draw(sh); });
    $('#a-no', sh).onclick = closeModal;
    $('#a-f', sh).onclick = () => { const i = Object.assign(document.createElement('input'), { type: 'file' }); i.onchange = () => { const f = i.files[0]; if (!f) return; if (f.size > CLOUD_MAX) return toast('Fichier trop lourd (25 Mo max)'); keep(); file = f; draw(sh); }; i.click(); };
    $('#a-ok', sh).onclick = async () => {
      const text = $('#a-x', sh).value.trim(), title = $('#a-t', sh).value.trim(); if (!text && !file) return toast('Écris un message');
      const b = $('#a-ok', sh); b.disabled = true; b.textContent = 'Envoi…';
      try {
        let fobj = null; if (file) { const id = await uploadFile(file, { onProgress: p => toast(`Envoi ${Math.round(p * 100)} %`) }); fobj = { id, name: file.name, size: file.size, mime: file.type || '' }; }
        await api.annPost(cid, { scope, title, text, imp: $('#a-i', sh).checked, file: fobj }); await loadAnn(); Sound.play('success'); closeModal(); ui.msgTab = 'ann'; ctx.go('msg'); toast('Annonce publiée');
      } catch (er) { b.disabled = false; b.textContent = 'Publier'; toast('Impossible : ' + er.message); }
    };
  };
  openModal('', draw);
}

// ---------- amis (par code) ----------
export async function loadFriends() { if (!online() || !get().profile.token) return; try { get().friendsCache = await api.friends(); saveNow(); } catch { /* */ } }
export async function addFriendSheet() {
  let code = ''; try { code = (await api.myCode()).code; } catch { /* */ }
  openModal(`<h2>👥 Ajouter un ami</h2><p class="sub">Personne ne peut te trouver sans ton code. Donne-le seulement à ceux que tu veux ajouter.</p><br>
  <div class="field"><label>Mon code ami</label><div class="row"><span class="code">${esc(code || '······')}</span><button class="btn ghost sm" id="f-copy">Copier</button></div></div>
  <div class="field"><label>Le code de ton ami</label><input id="f-code" placeholder="ABC123" maxlength="8" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;letter-spacing:.2em;font-weight:800"></div>
  <div class="row"><button class="btn" id="f-ok">Ajouter</button><button class="btn ghost" id="f-no">Fermer</button></div>`, sh => {
    $('#f-no', sh).onclick = closeModal;
    $('#f-copy', sh).onclick = async () => { try { if (navigator.share) await navigator.share({ text: `Mon code ami re-uuind : ${code}` }); else { await navigator.clipboard.writeText(code); toast('Code copié'); } } catch { /* annulé */ } };
    $('#f-ok', sh).onclick = async () => {
      const c = $('#f-code', sh).value.trim(); if (!c) return toast('Entre son code');
      try { const r = await api.friendAdd(c); await loadFriends(); Sound.play('success'); toast(`@${r.handle} ajouté`); closeModal(); ui.conv = dmId(r.handle); convOf(ui.conv); ctx.go('msg'); } catch (er) { toast(er.message); }
    };
  });
}
export async function friendsSheet() {
  await loadFriends(); const list = friends();
  openModal(`<h2>👥 Mes amis</h2><br>${list.map(f => `<div class="li" style="padding:8px 0">${avatarHTML(f, 'sm')}<span class="tx"><b>@${esc(f.handle)}</b></span><button class="btn ghost sm" data-w="${esc(f.handle)}">Écrire</button><button class="btn ghost sm danger-t" data-rm="${esc(f.handle)}">Retirer</button></div>`).join('') || '<p class="sub">Aucun ami pour l\'instant.</p>'}<br><div class="row"><button class="btn" id="fr-add">＋ Ajouter avec un code</button><button class="btn ghost" id="fr-x">Fermer</button></div>`, sh => {
    $('#fr-x', sh).onclick = closeModal; $('#fr-add', sh).onclick = addFriendSheet;
    $$('[data-w]', sh).forEach(b => b.onclick = () => { closeModal(); ui.conv = dmId(b.dataset.w); convOf(ui.conv); ctx.go('msg'); });
    $$('[data-rm]', sh).forEach(b => b.onclick = () => confirmSheet(`Retirer @${b.dataset.rm} ?`, 'Retirer', async () => { try { await api.friendRemove(b.dataset.rm); await loadFriends(); toast('Retiré'); friendsSheet(); } catch (er) { toast(er.message); } }));
  });
}

// ---------- classes ----------
const gchips = (groups, cur, attr = 'g') => groups.map(g => `<button class="gchip ${cur === g ? 'on' : ''}" data-${attr}="${esc(g)}">${esc(g)}</button>`).join('');
export function groupSheet(id, after) {
  const c = get().classes[id]; if (!c) return; let grp = c.grp;
  openModal(`<h2>🔀 Mon groupe · ${esc(c.code)}</h2><p class="sub">Tu reçois les cours de ton groupe et ceux de toute la classe. Tu peux changer quand tu veux.</p><br><div class="gchips" id="g-l">${gchips(c.groups, grp)}</div>
  <br><div class="row"><button class="btn" id="g-ok">Valider</button><button class="btn ghost" id="g-no">Plus tard</button></div>`, sh => {
    $('#g-l', sh).onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; grp = b.dataset.g; $$('.gchip', sh).forEach(x => x.classList.toggle('on', x === b)); };
    $('#g-no', sh).onclick = () => { c.askedGrp = true; save(); closeModal(); };
    $('#g-ok', sh).onclick = async () => { if (!grp) return toast('Choisis ton groupe'); try { await api.classJoin(id, grp); } catch (er) { return toast(er.message); } c.grp = grp; c.askedGrp = true; syncClassToSched(c); save(); Sound.play('success'); closeModal(); ctx.render(); after?.(); };
  });
}
export function askGroups() { if (isOpen() || !get().profile.onboarded) return; const c = myClasses().find(x => !x.grp && !x.askedGrp && x.groups?.length > 1 && x.owner !== get().profile.handle); if (c) groupSheet(c.id); }

export async function joinSheet(prefill = '') {
  openModal(`<h2>🏫 Rejoindre une classe</h2><p class="sub">Demande le code à 6 caractères à ton délégué ou à celui qui a créé la classe.</p><br>
  <div class="field"><label>Code de la classe</label><input id="j-code" value="${esc(prefill)}" placeholder="K7M2QX" maxlength="8" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;letter-spacing:.2em;font-weight:800"></div>
  <div id="j-res"></div><div class="row"><button class="btn" id="j-go">Chercher</button><button class="btn ghost" id="j-no">Annuler</button></div>`, sh => {
    $('#j-no', sh).onclick = closeModal;
    let found = null, grp = null;
    const showClass = () => {
      const c = found; $('#j-res', sh).innerHTML = `<div class="card"><b style="font-size:18px">${esc(c.code)}</b>${c.name ? `<div class="sub">${esc(c.name)}</div>` : ''}<small>${c.members} membre${c.members > 1 ? 's' : ''} · créée par @${esc(c.owner)}</small></div><div class="field"><label>Tu es dans quel groupe ?</label><div class="gchips" id="j-g">${gchips(c.groups, grp)}</div></div><label class="opt"><input type="checkbox" id="j-use" checked><span><b>Mettre les cours dans mon agenda</b></span></label>`;
      $('#j-go', sh).textContent = 'Rejoindre'; $('#j-g', sh).onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; grp = b.dataset.g; $$('#j-g .gchip', sh).forEach(x => x.classList.toggle('on', x === b)); };
    };
    $('#j-go', sh).onclick = async () => {
      if (!found) { const code = $('#j-code', sh).value.trim(); if (code.length < 6) return toast('Le code a 6 caractères'); try { found = await api.joinLookup(code); grp = found.myGrp || null; $('#j-code', sh).disabled = true; showClass(); } catch (er) { toast(er.message); } return; }
      if (!grp) return toast('Choisis ton groupe');
      try { await api.classJoin(found.id, grp); } catch (er) { return toast(er.message); }
      const s = get(); s.classes[found.id] = { id: found.id, code: found.code, name: found.name, groups: found.groups, owner: found.owner, ver: found.ver, events: found.events, grp, use: $('#j-use', sh).checked, jcode: $('#j-code', sh).value.toUpperCase() };
      syncClassToSched(s.classes[found.id]); save(); Sound.play('success'); closeModal(); toast(`Bienvenue dans ${found.code}`); ctx.render(); ctx.loadAll?.();
    };
    if (prefill.length >= 6) $('#j-go', sh).click();
  });
}
export function createClassSheet() {
  openModal(`<h2>🏫 Créer une classe</h2><p class="sub">Tu pourras ensuite relier l'emploi du temps de la fac (ADE) pour tout le monde. Seuls ceux qui ont le code peuvent la rejoindre.</p><br>
  <div class="field"><label>Nom court</label><input id="n-code" placeholder="GCCB1" maxlength="20"></div>
  <div class="field"><label>Nom complet (facultatif)</label><input id="n-name" placeholder="BUT Génie civil — 1re année" maxlength="80"></div>
  <div class="field"><label>Groupes (séparés par des virgules)</label><input id="n-grp" placeholder="A1, A2, B1, B2"></div>
  <div class="row"><button class="btn" id="n-ok">Créer</button><button class="btn ghost" id="n-no">Annuler</button></div>`, sh => {
    $('#n-no', sh).onclick = closeModal;
    $('#n-ok', sh).onclick = async () => {
      const code = $('#n-code', sh).value.trim(); if (!code) return toast('Donne un nom court');
      const groups = [...new Set($('#n-grp', sh).value.split(/[,;]+/).map(x => x.trim()).filter(Boolean))].slice(0, 16), g = groups.length ? groups : ['Tous'];
      try {
        const r = await api.createClass({ code, name: $('#n-name', sh).value.trim(), groups: g, events: [] }); await api.classJoin(r.id, g[0]).catch(() => {});
        const s = get(); s.classes[r.id] = { id: r.id, code, name: $('#n-name', sh).value.trim(), groups: g, owner: s.profile.handle, ver: 1, events: [], grp: g[0], use: true, jcode: r.jcode }; save(); Sound.play('success'); closeModal(); ctx.render(); classManage(r.id, true);
      } catch (er) { toast(er.message); }
    };
  });
}
export async function classesSheet() {
  const draw = sh => {
    const list = myClasses();
    sh.innerHTML = `<h2>🏫 Mes classes</h2><br>${list.map(c => `<button class="li" data-cl="${c.id}"><span class="ic">🏫</span><span class="tx"><b>${esc(c.code)}</b><small>${c.grp ? 'Groupe ' + esc(c.grp) : 'Pas de groupe choisi'}${c.owner === get().profile.handle ? ' · créateur' : ''}</small></span><span class="go">›</span></button>`).join('') || '<p class="sub">Tu n\'as pas encore de classe.</p>'}<br>
    <div class="row"><button class="btn" id="c-join">Rejoindre avec un code</button><button class="btn ghost" id="c-new">Créer une classe</button></div><br><button class="btn ghost block" id="c-x">Fermer</button>`;
    $('#c-x', sh).onclick = closeModal; $('#c-join', sh).onclick = () => joinSheet(); $('#c-new', sh).onclick = createClassSheet;
    $$('[data-cl]', sh).forEach(b => b.onclick = () => classSheet(b.dataset.cl));
  };
  openModal('', draw);
}
export function classSheet(id) {
  const c = get().classes[id]; if (!c) return; const mine = c.owner === get().profile.handle;
  openModal(`<h2>🏫 ${esc(c.code)}</h2><p class="sub">${esc(c.name || '')}</p><br>
  ${c.jcode ? `<div class="field"><label>Code pour inviter</label><div class="row"><span class="code">${esc(c.jcode)}</span><button class="btn ghost sm" id="k-copy">Partager</button></div><small>Seuls ceux qui ont ce code peuvent rejoindre.</small></div>` : ''}
  <div class="field"><label>Mon groupe</label><div class="gchips">${gchips(c.groups, c.grp)}</div></div>
  <label class="opt" style="cursor:pointer"><input type="checkbox" id="k-use" ${c.use ? 'checked' : ''}><span><b>Cours dans mon agenda</b></span></label>
  <div class="list"><button class="li" id="k-mem"><span class="ic">👥</span><span class="tx"><b>Membres</b></span><span class="go">›</span></button>${mine ? '<button class="li" id="k-man"><span class="ic">⚙️</span><span class="tx"><b>Réglages de la classe</b><small>Groupes, lien ADE, cours</small></span><span class="go">›</span></button>' : ''}</div>
  <div class="row"><button class="btn ghost danger-t" id="k-leave">Quitter la classe</button><button class="btn ghost" id="k-x">Fermer</button></div>`, sh => {
    $('#k-x', sh).onclick = closeModal;
    const cp = $('#k-copy', sh); if (cp) cp.onclick = async () => { const t = `Rejoins ma classe ${c.code} sur re-uuind avec le code : ${c.jcode}`; try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(c.jcode); toast('Code copié'); } } catch { /* */ } };
    $$('[data-g]', sh).forEach(b => b.onclick = async () => { try { await api.classJoin(id, b.dataset.g); } catch (er) { return toast(er.message); } c.grp = b.dataset.g; syncClassToSched(c); save(); Sound.play('success'); classSheet(id); ctx.render(); });
    $('#k-use', sh).onchange = e => { c.use = e.target.checked; syncClassToSched(c); save(); ctx.render(); };
    $('#k-mem', sh).onclick = () => membersSheet(id);
    const mg = $('#k-man', sh); if (mg) mg.onclick = () => classManage(id);
    $('#k-leave', sh).onclick = () => confirmSheet(`Quitter ${c.code} ?`, 'Quitter', async () => { try { await api.classLeave(id); } catch { /* */ } const s = get(); s.events = s.events.filter(e => e.source !== 'class:' + id); delete s.classes[id]; save(); toast('Classe quittée'); ctx.render(); });
  });
}
async function membersSheet(id) {
  const c = get().classes[id]; let list = []; try { list = await api.classMembers(id); } catch (er) { return toast(er.message); }
  const me = get().profile.handle;
  openModal(`<h2>👥 ${esc(c.code)} · ${list.length} membre${list.length > 1 ? 's' : ''}</h2><p class="sub">Les membres d'une classe se voient entre eux, mais restent invisibles pour le reste de l'app.</p><br>${list.map(m => `<div class="li" style="padding:8px 0">${avatarHTML(m, 'sm')}<span class="tx"><b>@${esc(m.handle)}${m.owner ? ' · créateur' : ''}</b><small>${m.grp ? 'Groupe ' + esc(m.grp) : ''}</small></span>${m.handle !== me ? `<button class="btn ghost sm" data-w="${esc(m.handle)}">Écrire</button>` : ''}</div>`).join('')}<br><button class="btn ghost block" id="m-x">Fermer</button>`, sh => {
    $('#m-x', sh).onclick = () => classSheet(id);
    $$('[data-w]', sh).forEach(b => b.onclick = () => { closeModal(); ui.conv = dmId(b.dataset.w); convOf(ui.conv); ctx.go('msg'); });
  });
}
async function classManage(id, fresh) {
  const c = get().classes[id]; if (!c) return; let feeds = {}; try { (await api.classFeedsGet(id)).forEach(f => feeds[f.grp] = f.url); } catch { /* */ }
  const slots = [['*', 'Toute la classe (un seul lien pour tous)'], ...c.groups.map(g => [g, 'Groupe ' + g])];
  openModal(`<h2>⚙️ ${esc(c.code)}</h2>${fresh ? '<p class="sub">Classe créée ✓ Relie maintenant l\'emploi du temps de la fac : il se mettra à jour tout seul chez tout le monde.</p>' : ''}${c.jcode ? `<p class="sub">Code pour inviter : <b>${esc(c.jcode)}</b></p>` : ''}<br>
  <div class="stitle" style="margin-top:0">Lien ADE (iCal)</div>
  <ol class="steps"><li>Sur ADE, ouvre le groupe voulu.</li><li>Options → <b>Exporter vers agenda</b>, toute l'année, génère l'URL et copie-la.</li></ol>
  ${slots.map(([g, l], i) => `<div class="field"><label>${esc(l)}</label><input data-feed="${esc(g)}" value="${esc(feeds[g] || '')}" placeholder="https://…" autocapitalize="off"></div>`).join('')}
  <div class="row" style="margin-bottom:14px"><button class="btn" id="m-save">Enregistrer et lire</button></div>
  <div class="stitle">Cours ajoutés à la main</div>${(c.events || []).filter(e => !e.ade).map(e => `<div class="li" style="padding:8px 0"><span class="tx"><b>${esc(e.title)}</b><small>${fmtDate(e.date)} ${e.start || ''} · ${esc(scopeLabel(e.grp))}</small></span><button class="btn ghost sm danger-t" data-delev="${esc(e.id)}">✕</button></div>`).join('') || '<p class="sub">Aucun.</p>'}
  <div class="row" style="margin-top:8px"><button class="btn ghost sm" id="m-add">＋ Ajouter un cours</button><button class="btn ghost" id="m-x" style="margin-left:auto">Fermer</button></div>`, sh => {
    $('#m-x', sh).onclick = () => classSheet(id);
    $('#m-save', sh).onclick = async () => {
      const f = {}; $$('[data-feed]', sh).forEach(i => { if (i.value.trim()) f[i.dataset.feed] = i.value.trim(); });
      const b = $('#m-save', sh); b.disabled = true; b.textContent = 'Lecture…';
      try { const r = await api.classFeedsSet(id, f, true); const full = await api.classGet(id, false); Object.assign(c, { events: full.events, ver: full.ver }); syncClassToSched(c); save(); Sound.play('success'); toast(Object.keys(f).length ? `✓ ${r.n || 0} cours lus` : 'Lien retiré'); classManage(id); ctx.render(); }
      catch (er) { b.disabled = false; b.textContent = 'Enregistrer et lire'; toast(er.message); }
    };
    $$('[data-delev]', sh).forEach(b => b.onclick = async () => { const evs = c.events.filter(e => e.id !== b.dataset.delev); try { const r = await api.classUpdate(id, { code: c.code, name: c.name, groups: c.groups, events: evs }); c.events = evs; c.ver = r.ver; syncClassToSched(c); save(); classManage(id); ctx.render(); } catch (er) { toast(er.message); } });
    $('#m-add', sh).onclick = () => classEventForm(id);
  });
}
function classEventForm(id) {
  const c = get().classes[id]; let scope = ['*'];
  openModal(`<h2>＋ Cours pour ${esc(c.code)}</h2><br><div class="field"><label>Titre</label><input id="e-t" placeholder="Maths — TD"></div><div class="field"><label>Date</label><input id="e-d" type="date" value="${iso(new Date())}"></div>
  <div class="row"><div class="field" style="flex:1"><label>Début</label><input id="e-s" type="time" value="08:00"></div><div class="field" style="flex:1"><label>Fin</label><input id="e-e" type="time" value="10:00"></div></div>
  <div class="field"><label>Répétition</label><select id="e-r"><option value="weekly">Toutes les semaines</option><option value="none">Une seule fois</option></select></div>
  <div class="field"><label>Pour qui ?</label><div class="gchips" id="e-g"><button class="gchip on" data-sc="*">Toute la classe</button>${c.groups.map(g => `<button class="gchip" data-sc="${esc(g)}">${esc(g)}</button>`).join('')}</div></div>
  <div class="row"><button class="btn" id="e-ok">Ajouter</button><button class="btn ghost" id="e-no">Annuler</button></div>`, sh => {
    $('#e-no', sh).onclick = () => classManage(id);
    $('#e-g', sh).onclick = e => { const b = e.target.closest('[data-sc]'); if (!b) return; const k = b.dataset.sc; if (k === '*') scope = ['*']; else { scope = scope.filter(x => x !== '*'); scope = scope.includes(k) ? scope.filter(x => x !== k) : [...scope, k]; if (!scope.length) scope = ['*']; } $$('#e-g .gchip', sh).forEach(x => x.classList.toggle('on', scope.includes(x.dataset.sc))); };
    $('#e-ok', sh).onclick = async () => {
      const title = $('#e-t', sh).value.trim(); if (!title) return toast('Donne un titre');
      const ev = { id: uid().slice(0, 12), title, date: $('#e-d', sh).value, start: $('#e-s', sh).value, end: $('#e-e', sh).value, repeat: $('#e-r', sh).value, kind: 'cours', room: '', grp: scope };
      const evs = [...c.events, ev]; try { const r = await api.classUpdate(id, { code: c.code, name: c.name, groups: c.groups, events: evs }); c.events = evs; c.ver = r.ver; syncClassToSched(c); save(); toast('Cours ajouté'); classManage(id); ctx.render(); } catch (er) { toast(er.message); }
    };
  });
}
