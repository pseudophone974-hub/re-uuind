// Messages (discussions, annonces de classe), amis par code, classes
import * as S from './store.js';
import { get, save, saveNow, uid, iso } from './store.js';
import { api, online } from './api.js';
import { uploadFile, downloadFile, CLOUD_MAX } from './cloud.js';
import { makeP2P } from './p2p.js';
import { Sound } from './sound.js';
import { $, $$, esc, ui, ctx, toast, openModal, closeModal, confirmSheet, isOpen, fmtDate, hhmm, timeAgo, fmtSize, scopeLabel, avatarHTML } from './kit.js';
import { myClasses, syncClassToSched, loadAnn, annCache, annUnread, markAnnSeen, loadClassUpdates, applyGroupLink } from './data.js';
import { openViewer } from './viewer.js';

const chat = () => get().chat;
export const nodesOf = groups => { const o = []; for (const g of groups || []) { const p = g.split('/'); for (let i = 1; i <= p.length; i++) { const k = p.slice(0, i).join('/'); if (!o.includes(k)) o.push(k); } } return o; };
export const prefixes = g => { const p = String(g || '').split('/').filter(Boolean); return p.map((_, i) => p.slice(0, i + 1).join('/')); };
export const gLabel = g => String(g || '').split('/').join(' › ');
export const retMs = (size, mime) => Math.max(/^image\//.test(mime || '') ? 864e5 : 1728e5, 6048e5 * Math.min(1, 1048576 / Math.max(1, size || 1)));
export const fmtLeft = ms => { const m = Math.max(0, Math.floor(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? `${d} j ${h} h` : h ? `${h} h ${m % 60} min` : `${m} min`; };
const convOf = c => (chat().convs[c] ||= { msgs: [], read: 0 });
const lastT = c => { const m = chat().convs[c]?.msgs; return m?.length ? m[m.length - 1].t : 0; };
const unreadOf = c => { const v = chat().convs[c]; return v ? v.msgs.filter(m => m.t > v.read && m.from !== get().profile.handle).length : 0; };
const unreadTotal = () => Object.keys(chat().convs).reduce((n, c) => n + unreadOf(c), 0);
export const msgBadge = () => !!get() && (unreadTotal() > 0 || annUnread() > 0 || (ui.reqs || []).some(r => !r.voted));
const friends = () => get().friendsCache || [];
const parseCh = c => { const m = /^ch:([a-z0-9]{12})(?:-(\d+))?$/.exec(c || ''); return m ? { cid: m[1], idx: m[2] == null ? null : +m[2] } : null; };
const classOfConv = c => { const p = parseCh(c); return p ? get().classes[p.cid] : null; };
const nodeOfConv = c => { const p = parseCh(c), cl = classOfConv(c); return p && cl && p.idx != null ? nodesOf(cl.groups)[p.idx] : null; };
function convTitle(c) {
  if (c.startsWith('dm:')) return '@' + c.split(':').slice(1).find(x => x !== get().profile.handle);
  const cl = classOfConv(c); if (!cl) return 'Groupe'; const nd = nodeOfConv(c); return cl.kind === 'project' ? cl.code : nd ? `${cl.code} · ${gLabel(nd)}` : `${cl.code} · toute la classe`;
}
const convIcon = c => c.startsWith('dm:') ? (() => { const h = c.split(':').slice(1).find(x => x !== get().profile.handle), f = friends().find(x => x.handle === h); return avatarHTML(f || { handle: h }, 'sm'); })() : `<div class="av sm">${classOfConv(c)?.kind === 'project' ? '👥' : nodeOfConv(c) ? '🔹' : '🏫'}</div>`;
const dmId = o => ['dm', ...[get().profile.handle, o].sort()].join(':');
const fIcon = f => /pdf/.test(f.mime) ? '📕' : /image/.test(f.mime) ? '🖼' : /word|doc/.test(f.mime) ? '📘' : /zip|rar|7z/.test(f.mime) ? '🗜' : /video/.test(f.mime) ? '🎞' : '📄';
const myChans = () => myClasses().flatMap(c => { const nd = nodesOf(c.groups), out = [`ch:${c.id}`]; if (c.kind !== 'project') prefixes(c.grp).forEach(p => { const i = nd.indexOf(p); if (i >= 0) out.push(`ch:${c.id}-${i}`); }); return out; });
const ttlHTML = (f, t0) => f.exp && !f.p2p ? `<div class="ttl" data-exp="${f.exp}" data-t0="${t0}"><span class="bar"><i></i></span><small></small></div>` : '';
export function tickTtl() { const now = Date.now(); $$('.ttl').forEach(el => { const exp = +el.dataset.exp, t0 = +el.dataset.t0, left = exp - now, fc = el.closest('.fcard'); el.querySelector('i').style.width = Math.max(0, Math.min(100, left / Math.max(1, exp - t0) * 100)) + '%'; el.querySelector('small').textContent = left > 0 ? '⏳ Supprimé dans ' + fmtLeft(left) : 'Fichier supprimé'; el.classList.toggle('low', left > 0 && left < 864e5); if (left <= 0 && fc) fc.classList.add('gone'); }); }
export async function loadReqs() { if (!online() || !get().profile.token) return; try { ui.reqs = await api.myRequests(); } catch { /* */ } }
export const gchips = (groups, cur, attr = 'g') => groups.map(g => `<button class="gchip ${cur === g ? 'on' : ''}" data-${attr}="${esc(g)}">${esc(gLabel(g))}</button>`).join('');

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
  setInterval(() => { pollN++; const open = ui.tab === 'msg' && !document.hidden; if (open ? pollN % 2 === 0 : pollN % 15 === 0) pollInbox(); if (online() && (P2P.offers.size || Date.now() < sigBoost)) pollSignals(); if (open && ui.msgTab === 'ann' && pollN % 6 === 0) loadAnn().then(() => renderMsg(true)); if (pollN % 5 === 0) tickTtl(); if (pollN % 10 === 0 && !document.hidden) loadReqs().then(() => { ctx.renderTabs(); if (open && !ui.conv && ui.msgTab === 'chat') renderMsg(true); }); }, 3000);
}
export const openAnnouncements = () => { ui.msgTab = 'ann'; ctx.go('msg'); };

// ---------- écran Messages ----------
const msgHTML = (m, i, arr) => {
  const me = get().profile.handle, mine = m.from === me, ch = m.conv.startsWith('ch:'), prev = arr[i - 1], sep = !prev || new Date(prev.t).toDateString() !== new Date(m.t).toDateString() ? `<div class="dsep">${fmtDate(iso(new Date(m.t)))}</div>` : '';
  const file = m.file ? `<div class="fcard" data-mid="${m.id}"><span class="fi">${fIcon(m.file)}</span><div class="fm"><b>${esc(m.file.name)}</b><small>${fmtSize(m.file.size || 0)}${m.file.p2p ? ' · envoi direct' : ''}</small>${ttlHTML(m.file, m.t)}</div>${mine && m.file.p2p ? '' : '<button class="btn sm" data-getfile>Ouvrir</button>'}</div>` : '';
  return sep + `<div class="bub ${mine ? 'mine' : ''}">${ch && !mine ? `<span class="who" data-prof="${esc(m.from)}">@${esc(m.from)}</span>` : ''}${m.text ? esc(m.text) : ''}${file}<small>${hhmm(m.t)}</small></div>`;
};
export function renderMsg(soft) {
  const P = $('#p-msg'), logged = online() && get().profile.token;
  if (!logged) { P.innerHTML = `<div class="head"><h1>Messages</h1></div><div class="empty"><big>💬</big>Les messages et les groupes demandent le compte en ligne.<br>Connecte-toi dans l'onglet Moi.</div>`; return; }
  if (ui.conv && !soft) { convOf(ui.conv).read = Date.now() + 1; saveNow(); }
  if (ui.conv) { renderThread(P, soft); tickTtl(); return; }
  const cls = myClasses();
  if (ui.msgTab === 'ann') markAnnSeen();
  let body;
  if (ui.msgTab === 'ann') {
    const list = annCache();
    body = `<button class="btn block" data-newann style="margin-bottom:12px">📢 Publier une annonce</button>${list.map(a => `<div class="card ann ${a.imp ? 'imp' : ''}"><div class="mt">${a.imp ? '<span class="chip bad">Important</span>' : ''}<span class="chip ac">🏫 ${esc(a.code)}</span><span class="chip">${a.scope === '*' ? 'Toute la classe' : esc(a.scope.split(',').filter(Boolean).map(gLabel).join(', '))}</span><span class="grow"></span>${timeAgo(a.t)}</div>${a.title ? `<h3>${esc(a.title)}</h3>` : ''}<p>${esc(a.text)}</p>${a.file ? `<div class="fcard" data-annfile="${a.id}"><span class="fi">${fIcon(a.file)}</span><div class="fm"><b>${esc(a.file.name)}</b><small>${fmtSize(a.file.size || 0)}</small>${ttlHTML(a.file, a.t)}</div><button class="btn sm">Ouvrir</button></div>` : ''}<div class="mt" style="margin-top:8px">@${esc(a.author)}<span class="grow"></span>${a.canDel ? `<button class="chip" data-anndel="${a.id}">Supprimer</button>` : ''}</div></div>`).join('') || `<div class="empty"><big>📢</big>Aucune annonce.<br>Une annonce n'est vue que par la classe ou le groupe choisi.</div>`}`;
  } else {
    const convIds = new Set(Object.keys(chat().convs).filter(c => c.startsWith('dm:'))); friends().forEach(f => convIds.add(dmId(f.handle)));
    const dms = [...convIds].sort((a, b) => lastT(b) - lastT(a));
    const row = c => { const v = chat().convs[c], l = v?.msgs[v.msgs.length - 1], u = unreadOf(c); return `<button class="li" data-conv="${c}">${convIcon(c)}<span class="tx"><b>${esc(convTitle(c))}</b><small>${l ? esc(l.text || '📎 ' + (l.file?.name || 'fichier')) : 'Aucun message'}</small></span>${l ? `<small>${hhmm(l.t)}</small>` : ''}${u ? `<span class="bdg">${u}</span>` : ''}</button>`; };
    const reqs = ui.reqs || [], classes = cls.filter(c => c.kind !== 'project'), projects = cls.filter(c => c.kind === 'project');
    const chOf = c => myChans().filter(x => parseCh(x).cid === c.id);
    body = `${reqs.length ? `<div class="stitle">Demandes pour rejoindre</div><div class="list">${reqs.map((r, i) => `<div class="li">${avatarHTML({ handle: r.user, emoji: r.emoji, avatar: r.avatar }, 'sm')}<span class="tx"><b>@${esc(r.user)}</b><small>veut rejoindre ${esc(r.code)}${r.grp ? ' · ' + esc(gLabel(r.grp)) : ''}${r.owner ? '' : ` · ${r.votes}/5 validations`}</small></span>${r.voted ? '<small>✓ validé</small>' : `<button class="btn sm" data-rqok="${i}">Accepter</button>`}${r.owner ? `<button class="btn ghost sm" data-rqno="${i}">✕</button>` : ''}</div>`).join('')}</div>` : ''}
    ${classes.map(c => `<div class="stitle">🏫 ${esc(c.code)}${c.grp ? ` · ${esc(gLabel(c.grp))}` : ''}<button class="chip" data-info="${c.id}" style="margin-left:auto">Infos</button></div><div class="list">${chOf(c).map(row).join('')}</div>`).join('')}
    ${projects.length ? `<div class="stitle">Groupes</div><div class="list">${projects.flatMap(chOf).map(row).join('')}</div>` : ''}
    ${!cls.length ? `<div class="card sub" style="text-align:center;margin-top:10px"><b>Pas encore de groupe</b><br>Cherche ta classe, ou crées-en une, pour avoir ton emploi du temps et tes discussions.<div class="row" style="justify-content:center;margin-top:10px"><button class="btn sm" data-search>🔎 Chercher ma classe</button><button class="btn ghost sm" data-newclass>Créer</button></div></div>` : ''}
    <div class="stitle">Mes amis <button class="chip ac" data-addfriend style="margin-left:auto">＋ Code ami</button></div>
    ${dms.length ? `<div class="list">${dms.map(row).join('')}</div>` : `<div class="card sub" style="text-align:center">Pas encore d'ami. Échange ton code ami pour discuter. Personne ne peut te trouver sans ce code.</div>`}`;
  }
  P.innerHTML = `<div class="head"><h1>Messages</h1><button class="ibtn ac" data-plus aria-label="Nouveau">＋</button></div><div class="seg"><button class="${ui.msgTab === 'chat' ? 'on' : ''}" data-mtab="chat">Discussions${unreadTotal() ? '<i class="dot"></i>' : ''}</button><button class="${ui.msgTab === 'ann' ? 'on' : ''}" data-mtab="ann">Annonces${annUnread() > 0 && ui.msgTab !== 'ann' ? '<i class="dot"></i>' : ''}</button></div>${body}`;
  tickTtl();
}
function leafInfo(conv) {
  const p = parseCh(conv), cl = classOfConv(conv); if (!p || !cl || cl.kind === 'project' || p.idx == null) return null;
  const nd = nodesOf(cl.groups)[p.idx]; return nd && nd === cl.grp && cl.groups.includes(nd) ? cl : null;
}
function renderThread(P, soft) {
  const keep = soft && $('#c-t') ? $('#c-t').value : ui.draft || '', old = $('#msgs'), atBottom = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80, v = convOf(ui.conv), isDm = ui.conv.startsWith('dm:'), leaf = leafInfo(ui.conv), pc = parseCh(ui.conv);
  ui.links ||= {}; let tools = '';
  if (leaf) { const L = ui.links[leaf.id]; if (L === undefined) { ui.links[leaf.id] = null; api.linkGet(leaf.id).then(r => { ui.links[leaf.id] = r; if (ui.conv === leafConv(leaf)) renderMsg(true); }).catch(() => {}); }
    tools = L?.link ? `<button class="btn sm" data-synclink>📅 Synchro</button><button class="ibtn" data-editlink aria-label="Changer le lien">✎</button>` : `<button class="chip ac" data-editlink>＋ Lien emploi du temps</button>`; }
  P.innerHTML = `<div class="head"><h1>Messages</h1></div><div class="thread"><div class="thead"><button class="ibtn" data-cback aria-label="Retour">‹</button>${convIcon(ui.conv)}<b>${esc((() => { const nd = nodeOfConv(ui.conv); return nd ? gLabel(nd) : convTitle(ui.conv).replace(/ · toute la classe$/, ' · classe'); })())}</b>${tools}${pc ? `<button class="ibtn" data-info="${pc.cid}" aria-label="Infos">ⓘ</button>` : ''}</div><div class="msgs" id="msgs">${v.msgs.map(msgHTML).join('') || `<div class="empty"><big>👋</big>Écris le premier message.${isDm ? '' : '<br><small>Seuls les membres de ce groupe voient cette discussion.</small>'}</div>`}</div><div class="compose"><button class="ibtn" data-attach aria-label="Joindre un fichier">📎</button><textarea id="c-t" rows="1" placeholder="Message">${esc(keep)}</textarea><button class="ibtn ac" data-send aria-label="Envoyer">➤</button></div></div>`;
  const ms = $('#msgs'); if (ms && (atBottom || !soft)) ms.scrollTop = ms.scrollHeight;
  const ct = $('#c-t'); if (ct) { ct.oninput = () => { ui.draft = ct.value; ct.style.height = 'auto'; ct.style.height = Math.min(120, ct.scrollHeight) + 'px'; }; ct.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !/Android|iPhone|iPad/i.test(navigator.userAgent)) { e.preventDefault(); sendText(); } }; if (!soft) ct.focus?.(); }
}
const leafConv = c => { const i = nodesOf(c.groups).indexOf(c.grp); return `ch:${c.id}-${i}`; };
function linkSheet(cl) {
  const L = ui.links?.[cl.id]?.link;
  openModal(`<h2>📅 Emploi du temps · ${esc(gLabel(cl.grp))}</h2><p class="sub">Ce lien est partagé avec les membres de ce groupe : ils pourront synchroniser leur emploi du temps en un bouton.</p>
  <ol class="steps"><li>Sur ADE, ouvre ton groupe.</li><li>Options → <b>Exporter vers agenda</b>, toute l'année, génère l'URL et copie-la.</li></ol>
  <div class="field"><label>Lien iCal</label><input id="l-u" value="${esc(L?.url || '')}" placeholder="https://…" autocapitalize="off"></div><div class="row"><button class="btn" id="l-ok">Enregistrer</button><button class="btn ghost" id="l-no">Annuler</button></div>`, sh => {
    $('#l-no', sh).onclick = closeModal;
    $('#l-ok', sh).onclick = async () => { const u = $('#l-u', sh).value.trim(); if (!/^https?:\/\//.test(u)) return toast('Colle le lien complet (https://…)'); try { await api.linkSet(cl.id, u); ui.links[cl.id] = await api.linkGet(cl.id); Sound.play('success'); closeModal(); renderMsg(true); toast('Lien partagé avec ton groupe'); } catch (er) { toast(er.message); } };
  });
}
async function sendMsg(text, file) { try { await api.send(ui.conv, text, file); } catch (er) { toast('Envoi impossible : ' + er.message); return false; } await pollInbox(); return true; }
async function sendText() { const ct = $('#c-t'), t = (ct?.value || '').trim(); if (!t || !ui.conv) return; ct.value = ''; ui.draft = ''; Sound.play('swoosh'); if (!(await sendMsg(t))) { ct.value = t; ui.draft = t; } }
async function attachFile() {
  if (!ui.conv) return; const i = Object.assign(document.createElement('input'), { type: 'file' });
  i.onchange = async () => {
    const f = i.files[0]; if (!f) return; const mime = f.type || '', isImg = /^image\//.test(mime);
    try {
      if (isImg && f.size > 20 * 1024 * 1024) return toast('Image trop lourde (20 Mo max)');
      if (f.size <= CLOUD_MAX) { toast(`Envoi… sera supprimé après ${fmtLeft(retMs(f.size, mime))}`); const id = await uploadFile(f, { onProgress: p => toast(`Envoi ${Math.round(p * 100)} %`) }); await sendMsg('', { id, name: f.name, size: f.size, mime, p2p: false }); Sound.play('success'); }
      else { const id = crypto.randomUUID(); P2P.offer(id, f); await sendMsg('', { id, name: f.name, size: f.size, mime, p2p: true }); toast('Gros fichier : transfert direct, garde l\'app ouverte.'); }
    } catch (er) { toast('Fichier non envoyé : ' + er.message); }
  };
  i.click();
}
async function fetchMsgFile(m) {
  if (m.file.p2p) { if (m.from === get().profile.handle) { toast("C'est ton envoi : il part quand l'ami le demande."); return null; } sigBoost = Date.now() + 120000; toast('Connexion directe…'); return (await P2P.request(m.from, m.file.id, p => toast(`Réception ${Math.round(p * 100)} %`))).blob; }
  if (m.file.exp && m.file.exp < Date.now()) { toast('Fichier supprimé (expiré)'); return null; }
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
    if (t.closest('[data-plus]')) return plusSheet();
    if (t.closest('[data-search]')) return searchSheet();
    if (t.closest('[data-newclass]')) return createClassSheet();
    if (t.closest('[data-addfriend]')) return addFriendSheet();
    if (t.closest('[data-newann]')) return annSheet();
    const inf = t.closest('[data-info]'); if (inf) return classSheet(inf.dataset.info);
    const pr = t.closest('[data-prof]'); if (pr) return profileSheet(pr.dataset.prof);
    const lk = leafInfo(ui.conv);
    if (t.closest('[data-editlink]') && lk) return linkSheet(lk);
    if (t.closest('[data-synclink]') && lk) { const L = ui.links?.[lk.id]?.link; if (!L) return; return confirmSheet('Remplacer mon emploi du temps pro ?', 'Remplacer', async () => { try { const n = await applyGroupLink(L.url); Sound.play('success'); toast(`✓ ${n} cours synchronisés`); ctx.render(); } catch (er) { toast('Impossible : ' + er.message); } }, `Ton emploi du temps pro actuel et son lien seront supprimés et remplacés par celui du groupe ${gLabel(lk.grp)}. Tes rappels et ta vie perso ne bougent pas.`); }
    const ro = t.closest('[data-rqok]'), rn = t.closest('[data-rqno]');
    if (ro || rn) { const r = (ui.reqs || [])[+(ro || rn).dataset[ro ? 'rqok' : 'rqno']]; if (!r) return; try { if (ro) { const x = await api.reqApprove(r.classId, r.user); toast(x.accepted ? `@${r.user} a rejoint ${r.code}` : `Validé (${x.votes}/5)`); } else { await api.reqReject(r.classId, r.user); toast('Demande refusée'); } await loadReqs(); ctx.renderTabs(); renderMsg(true); } catch (er) { toast(er.message); } return; }
    const ad = t.closest('[data-anndel]'); if (ad) return confirmSheet('Supprimer cette annonce ?', 'Supprimer', async () => { try { await api.annDel(ad.dataset.anndel); await loadAnn(); renderMsg(true); } catch (er) { toast(er.message); } });
    const af = t.closest('[data-annfile]'); if (af) { const a = annCache().find(x => x.id === af.dataset.annfile); if (!a) return; if (a.file.exp && a.file.exp < Date.now()) return toast('Fichier supprimé (expiré)'); try { toast('Téléchargement…'); const r = await downloadFile(a.file.id); openViewer(r.blob, a.file.name); } catch (er) { toast('Impossible : ' + er.message); } return; }
    const g = t.closest('[data-getfile]'); if (g) {
      const m = chat().convs[ui.conv]?.msgs.find(x => x.id === g.closest('[data-mid]').dataset.mid); if (!m) return;
      try { const b = await fetchMsgFile(m); if (b) openViewer(b, m.file.name); } catch (er) { toast('Impossible : ' + er.message); }
    }
  });
}

// ---------- annonces ----------
function annSheet() {
  const cls = myClasses().filter(c => c.kind !== 'project'); if (!cls.length) return toast("Rejoins d'abord une classe");
  let cid = cls[0].id, scope = ['*'], file = null;
  const draw = sh => {
    const c = get().classes[cid], nd = nodesOf(c.groups);
    sh.innerHTML = `<h2>📢 Nouvelle annonce</h2><p class="sub">Seule l'audience choisie la verra.</p><br>
    ${cls.length > 1 ? `<div class="field"><label>Classe</label><select id="a-c">${cls.map(x => `<option value="${x.id}" ${x.id === cid ? 'selected' : ''}>${esc(x.code)}</option>`).join('')}</select></div>` : ''}
    <div class="field"><label>Pour qui ?</label><div class="gchips"><button class="gchip ${scope.includes('*') ? 'on' : ''}" data-sc="*">Toute la classe</button>${nd.map(g => `<button class="gchip ${scope.includes(g) ? 'on' : ''}" data-sc="${esc(g)}">${esc(gLabel(g))}</button>`).join('')}</div></div>
    <div class="field"><label>Titre (facultatif)</label><input id="a-t" maxlength="80" placeholder="Cours annulé, rendu décalé…"></div>
    <div class="field"><label>Message</label><textarea id="a-x" maxlength="1500" placeholder="Écris ton annonce…"></textarea></div>
    <label class="opt" style="cursor:pointer"><input type="checkbox" id="a-i"><span><b>Important</b><small>Mis en avant et notifié</small></span></label>
    <div class="row" style="margin-bottom:12px"><button class="btn ghost sm" id="a-f">📎 ${file ? esc(file.name) : 'Joindre un PDF ou une image'}</button></div>
    <div class="row"><button class="btn" id="a-ok">Publier</button><button class="btn ghost" id="a-no">Annuler</button></div>`;
    const keep = () => { sh._t = $('#a-t', sh).value; sh._x = $('#a-x', sh).value; sh._i = $('#a-i', sh).checked; };
    if (sh._t) $('#a-t', sh).value = sh._t; if (sh._x) $('#a-x', sh).value = sh._x; if (sh._i) $('#a-i', sh).checked = true;
    const ac = $('#a-c', sh); if (ac) ac.onchange = () => { keep(); cid = ac.value; scope = ['*']; draw(sh); };
    $$('[data-sc]', sh).forEach(b => b.onclick = () => { keep(); const k = b.dataset.sc; if (k === '*') scope = ['*']; else { scope = scope.filter(x => x !== '*'); scope = scope.includes(k) ? scope.filter(x => x !== k) : [...scope, k]; if (!scope.length) scope = ['*']; } draw(sh); });
    $('#a-no', sh).onclick = closeModal;
    $('#a-f', sh).onclick = () => { const i = Object.assign(document.createElement('input'), { type: 'file' }); i.onchange = () => { const f = i.files[0]; if (!f) return; if (f.size > CLOUD_MAX || (/^image\//.test(f.type) && f.size > 20 * 1024 * 1024)) return toast('Fichier trop lourd'); keep(); file = f; draw(sh); }; i.click(); };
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

// ---------- amis (par code) + profils ----------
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
export async function profileSheet(h) {
  let u; try { u = await api.user(h); } catch (er) { return toast(er.message); }
  const me = h === get().profile.handle;
  openModal(`<div class="pban" style="${u.banner ? `background-image:url(${u.banner})` : ''}"></div><div class="pav">${avatarHTML(u, 'big')}</div><h2 style="text-align:center">@${esc(u.handle)}</h2><p class="sub" style="text-align:center">${u.friend ? '👥 Ami' : 'Même classe'}</p><br>${me ? '' : '<button class="btn block" id="p-w">Écrire</button><br>'}<button class="btn ghost block" id="p-x">Fermer</button>`, sh => {
    $('#p-x', sh).onclick = closeModal; const w = $('#p-w', sh); if (w) w.onclick = () => { closeModal(); ui.conv = dmId(h); convOf(ui.conv); ctx.go('msg'); };
  });
}

// ---------- créer / chercher / rejoindre ----------
function plusSheet() {
  openModal(`<h2>＋ Nouveau</h2><br><div class="list">
  <button class="li" id="x-s"><span class="ic">🔎</span><span class="tx"><b>Chercher ma classe</b><small>Taper son nom et demander à la rejoindre</small></span><span class="go">›</span></button>
  <button class="li" id="x-j"><span class="ic">🔑</span><span class="tx"><b>J'ai un code de classe</b></span><span class="go">›</span></button>
  <button class="li" id="x-c"><span class="ic">🏫</span><span class="tx"><b>Créer une classe</b><small>Avec sous-groupes (B, B1, B2…)</small></span><span class="go">›</span></button>
  <button class="li" id="x-p"><span class="ic">👥</span><span class="tx"><b>Nouveau groupe de discussion</b><small>Entre amis, pour un projet</small></span><span class="go">›</span></button>
  <button class="li" id="x-f"><span class="ic">➕</span><span class="tx"><b>Ajouter un ami</b><small>Avec son code ami</small></span><span class="go">›</span></button></div><br><button class="btn ghost block" id="x-x">Fermer</button>`, sh => {
    $('#x-x', sh).onclick = closeModal; $('#x-s', sh).onclick = () => searchSheet(); $('#x-j', sh).onclick = () => joinSheet(); $('#x-c', sh).onclick = createClassSheet; $('#x-p', sh).onclick = projectSheet; $('#x-f', sh).onclick = addFriendSheet;
  });
}
function askLeaf(groups, title, cb) {
  if (!groups.length) return cb('');
  let g = null;
  openModal(`<h2>${title}</h2><p class="sub">Choisis ton groupe le plus précis. Tu auras accès à la classe, à son groupe parent et à celui-ci.</p><br><div class="gchips" id="q-g">${gchips(groups, g)}</div><br><div class="row"><button class="btn" id="q-ok">Valider</button><button class="btn ghost" id="q-no">Annuler</button></div>`, sh => {
    $('#q-no', sh).onclick = closeModal; $('#q-g', sh).onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; g = b.dataset.g; $$('.gchip', sh).forEach(x => x.classList.toggle('on', x === b)); };
    $('#q-ok', sh).onclick = () => { if (!g) return toast('Choisis un groupe'); cb(g); };
  });
}
export function searchSheet() {
  openModal(`<h2>🔎 Chercher ma classe</h2><div class="field" style="margin-top:12px"><input id="s-q" placeholder="Ex : GCCB1, BUT génie civil…" autocomplete="off"></div><div id="s-r"><p class="sub">Tape au moins 2 lettres.</p></div><div class="row"><button class="btn ghost" id="s-code">J'ai un code</button><button class="btn ghost" id="s-x" style="margin-left:auto">Fermer</button></div>`, sh => {
    $('#s-x', sh).onclick = closeModal; $('#s-code', sh).onclick = () => joinSheet(); let tm = 0, list = [];
    const draw = () => { $('#s-r', sh).innerHTML = list.map((c, i) => `<div class="li" style="padding:8px 0"><span class="ic">🏫</span><span class="tx"><b>${esc(c.code)}</b><small>${esc(c.name || '')} ${c.members} membre${c.members > 1 ? 's' : ''}</small></span>${c.state === 'member' ? '<small>✓ Dedans</small>' : c.state === 'pending' ? '<small>⏳ Demandé</small>' : `<button class="btn sm" data-ask="${i}">Demander</button>`}</div>`).join('') || '<p class="sub">Aucune classe trouvée. Tu peux la créer.</p>'; $$('[data-ask]', sh).forEach(b => b.onclick = () => { const c = list[+b.dataset.ask]; askLeaf(c.groups, `Rejoindre ${esc(c.code)}`, async g => { try { await api.classRequest(c.id, g); Sound.play('success'); closeModal(); toast(`Demande envoyée à ${c.code}. Le créateur ou 5 membres doivent l'accepter.`); } catch (er) { toast(er.message); } }); }); };
    $('#s-q', sh).oninput = e => { clearTimeout(tm); const q = e.target.value.trim(); if (q.length < 2) { $('#s-r', sh).innerHTML = '<p class="sub">Tape au moins 2 lettres.</p>'; return; } tm = setTimeout(async () => { try { list = await api.classSearch(q); draw(); } catch (er) { toast(er.message); } }, 300); };
    $('#s-q', sh).focus?.();
  });
}
export async function joinSheet(prefill = '') {
  openModal(`<h2>🔑 Code de classe</h2><p class="sub">Le code à 6 caractères donné par ton délégué ou le créateur de la classe.</p><br>
  <div class="field"><label>Code</label><input id="j-code" value="${esc(prefill)}" placeholder="K7M2QX" maxlength="8" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;letter-spacing:.2em;font-weight:800"></div>
  <div id="j-res"></div><div class="row"><button class="btn" id="j-go">Chercher</button><button class="btn ghost" id="j-no">Annuler</button></div>`, sh => {
    $('#j-no', sh).onclick = closeModal;
    let found = null, grp = null;
    const showClass = () => { const c = found; $('#j-res', sh).innerHTML = `<div class="card"><b style="font-size:18px">${esc(c.code)}</b>${c.name ? `<div class="sub">${esc(c.name)}</div>` : ''}<small>${c.members} membre${c.members > 1 ? 's' : ''}</small></div>${c.groups.length ? `<div class="field"><label>Ton groupe (le plus précis)</label><div class="gchips" id="j-g">${gchips(c.groups, grp)}</div></div>` : ''}`; $('#j-go', sh).textContent = 'Rejoindre'; const jg = $('#j-g', sh); if (jg) jg.onclick = e => { const b = e.target.closest('[data-g]'); if (!b) return; grp = b.dataset.g; $$('#j-g .gchip', sh).forEach(x => x.classList.toggle('on', x === b)); }; };
    $('#j-go', sh).onclick = async () => {
      if (!found) { const code = $('#j-code', sh).value.trim(); if (code.length < 6) return toast('Le code a 6 caractères'); try { found = await api.joinLookup(code); grp = found.myGrp || null; $('#j-code', sh).disabled = true; showClass(); } catch (er) { toast(er.message); } return; }
      if (found.groups.length && !grp) return toast('Choisis ton groupe');
      try { await api.classJoin(found.id, grp || ''); } catch (er) { return toast(er.message); }
      await loadClassUpdates(); Sound.play('success'); closeModal(); toast(`Bienvenue dans ${found.code}`); ctx.render(); ctx.loadAll?.();
    };
    if (prefill.length >= 6) $('#j-go', sh).click();
  });
}
export function groupSheet(id, after) {
  const c = get().classes[id]; if (!c) return;
  askLeaf(c.groups, `🔀 Mon groupe · ${esc(c.code)}`, async g => { try { await api.classJoin(id, g); } catch (er) { return toast(er.message); } c.grp = g; c.askedGrp = true; save(); Sound.play('success'); closeModal(); ctx.render(); after?.(); });
}
export function askGroups() { if (isOpen() || !get().profile.onboarded) return; const c = myClasses().find(x => !x.grp && !x.askedGrp && x.groups?.length && x.kind !== 'project'); if (c) { c.askedGrp = true; save(); groupSheet(c.id); } }
export function createClassSheet() {
  let rows = [{ n: '', k: '' }];
  const draw = sh => {
    sh.innerHTML = `<h2>🏫 Créer une classe</h2><p class="sub">Les élèves se rangent dans un sous-groupe. Ex : « B » contient B1 et B2. Quelqu'un de B2 voit la classe, B et B2. Le lien d'emploi du temps se met dans le groupe le plus précis.</p><br>
    <div class="field"><label>Nom de la classe</label><input id="n-code" placeholder="GCCB1" maxlength="30"></div>
    <div class="field"><label>Nom complet (facultatif)</label><input id="n-name" placeholder="BUT Génie civil — 1re année" maxlength="80"></div>
    <div class="field"><label>Sous-groupes</label>${rows.map((r, i) => `<div class="trow"><input data-n="${i}" value="${esc(r.n)}" placeholder="Groupe (ex : B)" maxlength="12"><input data-k="${i}" value="${esc(r.k)}" placeholder="Sous-groupes (ex : B1, B2)"><button class="ibtn" data-del="${i}" aria-label="Retirer">✕</button></div>`).join('')}<button class="btn ghost sm" id="n-add" style="align-self:flex-start">＋ Ajouter un groupe</button><small>Laisse vide s'il n'y en a pas.</small></div>
    <div class="row"><button class="btn" id="n-ok">Créer</button><button class="btn ghost" id="n-no">Annuler</button></div>`;
    $('#n-code', sh).value = sh._c || ''; $('#n-name', sh).value = sh._nm || '';
    const keep = () => { sh._c = $('#n-code', sh).value; sh._nm = $('#n-name', sh).value; };
    $$('[data-n]', sh).forEach(i => i.oninput = () => { rows[+i.dataset.n].n = i.value; }); $$('[data-k]', sh).forEach(i => i.oninput = () => { rows[+i.dataset.k].k = i.value; });
    $$('[data-del]', sh).forEach(b => b.onclick = () => { keep(); rows.splice(+b.dataset.del, 1); if (!rows.length) rows = [{ n: '', k: '' }]; draw(sh); });
    $('#n-add', sh).onclick = () => { keep(); rows.push({ n: '', k: '' }); draw(sh); };
    $('#n-no', sh).onclick = closeModal;
    $('#n-ok', sh).onclick = () => {
      const code = $('#n-code', sh).value.trim(); if (!code) return toast('Donne un nom à la classe');
      const groups = rows.flatMap(r => { const n = r.n.trim(); if (!n) return []; const ks = [...new Set(r.k.split(/[,;]+/).map(x => x.trim()).filter(Boolean))]; return ks.length ? ks.map(k => `${n}/${k}`) : [n]; });
      const name = $('#n-name', sh).value.trim();
      const create = async grp => { try { const r = await api.createClass({ code, name, groups, grp }); await loadClassUpdates(); Sound.play('success'); closeModal(); ctx.render(); toast('Classe créée ✓'); classSheet(r.id); } catch (er) { toast(er.message); } };
      if (groups.length) askLeaf(groups, 'Ton groupe', create); else create('');
    };
  };
  openModal('', draw);
}
async function projectSheet() {
  await loadFriends(); const fr = friends(), pick = new Set();
  openModal(`<h2>👥 Nouveau groupe</h2><p class="sub">Une discussion entre les personnes que tu choisis, pour un projet par exemple.</p><br><div class="field"><label>Nom du groupe</label><input id="g-n" placeholder="Projet BIM" maxlength="30"></div>
  <div class="field"><label>Participants (tes amis)</label>${fr.map(f => `<label class="opt" style="cursor:pointer"><input type="checkbox" data-f="${esc(f.handle)}"><span><b>@${esc(f.handle)}</b></span></label>`).join('') || '<p class="sub">Ajoute d\'abord des amis avec leur code ami.</p>'}</div>
  <div class="row"><button class="btn" id="g-ok">Créer</button><button class="btn ghost" id="g-no">Annuler</button></div>`, sh => {
    $('#g-no', sh).onclick = closeModal; $$('[data-f]', sh).forEach(i => i.onchange = () => i.checked ? pick.add(i.dataset.f) : pick.delete(i.dataset.f));
    $('#g-ok', sh).onclick = async () => { const n = $('#g-n', sh).value.trim(); if (!n) return toast('Donne un nom au groupe'); try { const r = await api.createClass({ kind: 'project', code: n, members: [...pick] }); await loadClassUpdates(); Sound.play('success'); closeModal(); ui.conv = 'ch:' + r.id; convOf(ui.conv); ctx.go('msg'); } catch (er) { toast(er.message); } };
  });
}
export async function classesSheet() {
  const list = myClasses();
  openModal(`<h2>🏫 Mes groupes</h2><br>${list.map(c => `<button class="li" data-cl="${c.id}"><span class="ic">${c.kind === 'project' ? '👥' : '🏫'}</span><span class="tx"><b>${esc(c.code)}</b><small>${c.kind === 'project' ? 'Groupe de discussion' : c.grp ? esc(gLabel(c.grp)) : 'Pas de groupe choisi'}</small></span><span class="go">›</span></button>`).join('') || '<p class="sub">Tu n\'es dans aucune classe.</p>'}<br>
  <div class="row"><button class="btn" id="c-s">🔎 Chercher ma classe</button><button class="btn ghost" id="c-n">Créer</button></div><br><button class="btn ghost block" id="c-x">Fermer</button>`, sh => {
    $('#c-x', sh).onclick = closeModal; $('#c-s', sh).onclick = () => searchSheet(); $('#c-n', sh).onclick = createClassSheet; $$('[data-cl]', sh).forEach(b => b.onclick = () => classSheet(b.dataset.cl));
  });
}
export async function classSheet(id) {
  const c = get().classes[id]; if (!c) return; let mm; try { mm = await api.classMembers(id); } catch (er) { return toast(er.message); }
  const mine = c.owner === get().profile.handle, proj = c.kind === 'project', n = mm.list.length;
  openModal(`<h2>${proj ? '👥' : '🏫'} ${esc(c.code)}</h2><p class="sub">${esc(c.name || '')} ${n} membre${n > 1 ? 's' : ''}</p><br>
  ${!proj && c.jcode ? `<div class="field"><label>Code pour inviter</label><div class="row"><span class="code">${esc(c.jcode)}</span><button class="btn ghost sm" id="k-copy">Partager</button></div></div>` : ''}
  ${!proj && c.groups.length ? `<div class="field"><label>Mon groupe</label><div class="gchips">${gchips(c.groups, c.grp)}</div></div>` : ''}
  <div class="list"><button class="li" id="k-mem"><span class="ic">👥</span><span class="tx"><b>Membres</b></span><span class="go">›</span></button>${proj ? '<button class="li" id="k-inv"><span class="ic">➕</span><span class="tx"><b>Inviter un ami</b></span><span class="go">›</span></button>' : ''}</div>
  <div class="row" style="margin-top:12px">${mine ? '<button class="btn ghost danger-t" id="k-del">Supprimer le groupe</button>' : `<button class="btn ghost danger-t" id="k-vote">${mm.voted ? '↩ Retirer mon vote' : '🗳 Voter la suppression'} (${mm.dvotes}/${mm.need})</button>`}</div>
  <div class="row" style="margin-top:8px"><button class="btn ghost danger-t" id="k-leave">Quitter</button><button class="btn ghost" id="k-x" style="margin-left:auto">Fermer</button></div>
  ${mine ? '' : '<p class="sub" style="margin-top:8px">Le groupe est supprimé si 80 % des membres votent, ou si son créateur le décide.</p>'}`, sh => {
    $('#k-x', sh).onclick = closeModal;
    const cp = $('#k-copy', sh); if (cp) cp.onclick = async () => { const t = `Rejoins ma classe ${c.code} sur re-uuind avec le code : ${c.jcode}`; try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(c.jcode); toast('Code copié'); } } catch { /* */ } };
    $$('[data-g]', sh).forEach(b => b.onclick = async () => { try { await api.classJoin(id, b.dataset.g); } catch (er) { return toast(er.message); } c.grp = b.dataset.g; save(); Sound.play('success'); classSheet(id); ctx.render(); });
    $('#k-mem', sh).onclick = () => membersSheet(id, mm);
    const iv = $('#k-inv', sh); if (iv) iv.onclick = async () => { await loadFriends(); const fr = friends().filter(f => !mm.list.some(m => m.handle === f.handle)); openModal(`<h2>➕ Inviter</h2><br>${fr.map(f => `<div class="li" style="padding:8px 0">${avatarHTML(f, 'sm')}<span class="tx"><b>@${esc(f.handle)}</b></span><button class="btn sm" data-i="${esc(f.handle)}">Inviter</button></div>`).join('') || '<p class="sub">Aucun ami à inviter.</p>'}<br><button class="btn ghost block" id="i-x">Retour</button>`, s2 => { $('#i-x', s2).onclick = () => classSheet(id); $$('[data-i]', s2).forEach(b => b.onclick = async () => { try { await api.invite(id, b.dataset.i); toast('Invité ✓'); classSheet(id); } catch (er) { toast(er.message); } }); }); };
    const dl = $('#k-del', sh); if (dl) dl.onclick = () => confirmSheet(`Supprimer ${c.code} ?`, 'Supprimer', async () => { try { await api.classDelete(id); await loadClassUpdates(); ui.conv = null; toast('Groupe supprimé'); ctx.render(); } catch (er) { toast(er.message); } }, 'Les discussions et annonces du groupe seront effacées pour tout le monde.');
    const vt = $('#k-vote', sh); if (vt) vt.onclick = async () => { try { const r = await api.classDelVote(id); if (r.deleted) { await loadClassUpdates(); ui.conv = null; closeModal(); toast('Groupe supprimé (80 % ont voté)'); ctx.render(); } else { toast(`Vote enregistré (${r.votes}/${r.need})`); classSheet(id); } } catch (er) { toast(er.message); } };
    $('#k-leave', sh).onclick = () => confirmSheet(`Quitter ${c.code} ?`, 'Quitter', async () => { try { await api.classLeave(id); } catch { /* */ } await loadClassUpdates(); ui.conv = null; toast('Groupe quitté'); ctx.render(); });
  });
}
function membersSheet(id, mm) {
  const c = get().classes[id], me = get().profile.handle;
  openModal(`<h2>👥 ${esc(c.code)}</h2><p class="sub">Les membres se voient entre eux, mais restent invisibles pour le reste de l'app.</p><br>${mm.list.map(m => `<button class="li" data-prof="${esc(m.handle)}">${avatarHTML(m, 'sm')}<span class="tx"><b>@${esc(m.handle)}${m.owner ? ' · créateur' : ''}${m.handle === me ? ' (moi)' : ''}</b><small>${m.grp ? esc(gLabel(m.grp)) : ''}</small></span><span class="go">›</span></button>`).join('')}<br><button class="btn ghost block" id="m-x">Retour</button>`, sh => {
    $('#m-x', sh).onclick = () => classSheet(id); $$('[data-prof]', sh).forEach(b => b.onclick = () => profileSheet(b.dataset.prof));
  });
}
