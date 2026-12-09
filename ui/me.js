// Page « Moi », réglages, première ouverture
import { get, save, saveNow, iso } from './store.js';
import { api, online } from './api.js';
import { derivePw, Sync, CONFIG } from './cloud.js';
import { Sound } from './sound.js';
import { $, $$, esc, ui, ctx, toast, openModal, closeModal, confirmSheet, pickImages, fileToDataUrl, avatarHTML, timeAgo, isTauri } from './kit.js';
import { myClasses, ensureAccount, syncIcs, cutDone, cutInfo } from './data.js';
import { classesSheet, joinSheet, createClassSheet, friendsSheet, loadFriends, addFriendSheet, searchSheet, classSheet, gLabel, nodesOf } from './social.js';
import { updInfo, doUpdateCheck, updateSheet } from './platform.js';

const EMOJIS = ['🙂', '😎', '🦊', '🐸', '🐙', '🦄', '🐼', '🐱', '🌸', '⚡', '🔥', '🎧'];
const ACCENTS = ['#5b5bd6', '#2f7de1', '#0e9f8e', '#3d9a4f', '#e8790c', '#e0457b', '#8e44ad'];
const syncLabel = () => ({ idle: 'en attente', sync: 'synchronisation…', ok: '✓ à jour', err: '⚠ ' + Sync.error })[Sync.status];
const li = (id, ic, t, sub, extra = '') => `<button class="li" id="${id}"><span class="ic">${ic}</span><span class="tx"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span>${extra}<span class="go">›</span></button>`;

export function renderMe() {
  const P = $('#p-me'), s = get(), p = s.profile, cls = myClasses(), on = online() && p.token, ics = s.settings.ics;
  P.innerHTML = `<div class="head"><h1>Moi</h1></div>
  <div class="card me2"><div class="mban" data-banner style="${p.banner ? `background-image:url(${p.banner})` : ''}"><span class="chip">🖼 Bannière</span></div><div class="mrow2"><button data-avatar aria-label="Changer ma photo">${avatarHTML(p, 'big')}</button><div><h2>@${esc(p.handle || 'invité')}</h2><span class="sub">${on ? `☁️ ${syncLabel()}` : online() ? 'Non connecté' : '🧪 Mode démo'}</span></div></div></div>
  <div class="stitle">Mon groupe</div><div class="list">${cls.map(c => `<button class="li" data-cls="${c.id}"><span class="ic">${c.kind === 'project' ? '👥' : '🏫'}</span><span class="tx"><b>${esc(c.code)}</b><small>${c.kind === 'project' ? 'Groupe de discussion' : c.grp ? esc(gLabel(c.grp)) : c.groups?.length ? 'Choisis ton groupe' : 'Classe'}</small></span><span class="go">›</span></button>`).join('')}${li('m-find', '🔎', cls.length ? 'Trouver une autre classe' : 'Trouver ma classe', 'Chercher par nom ou avec un code')}${li('m-new', '➕', 'Créer une classe ou un groupe', 'Sous-groupes ou discussion de projet')}</div>
  <div class="stitle">Mon emploi du temps pro</div><div class="list">${li('m-sched', '📅', ics?.url ? `Synchronisé · ${ics.n || 0} cours` : 'Pas encore synchronisé', ics?.url ? 'Ouvre ton groupe pour changer le lien' : 'Ouvre le groupe le plus précis de ta classe → bouton « Mon emploi du temps »')}</div>
  <div class="stitle">Mes amis</div><div class="list">${li('m-fr', '👥', 'Mes amis', 'Ajouter avec un code ami')}</div>
  <div class="stitle">Réglages</div><div class="list">${li('m-look', '🎨', 'Apparence', 'Clair, sombre, couleur')}${li('m-rem', '⏰', 'Rappels et notifications', 'Ce soir à ' + (s.settings.evening || '18:30'))}${li('m-cut', '✂️', 'Rappel coiffeur', p.lastCut ? 'Dernière fois : ' + p.lastCut : 'Facultatif')}${li('m-acc', '🔐', 'Compte et synchronisation', on ? syncLabel() : 'Se connecter')}${li('m-upd', '⬆️', 'Version et mises à jour', 'Version ' + esc(CONFIG.VERSION))}</div>
  <p class="sub" style="text-align:center;margin-top:18px">re-uuind ${esc(CONFIG.VERSION)} · tes données restent privées</p>`;
  if (on && !p.bannerLoaded) { p.bannerLoaded = true; api.user(p.handle).then(u => { if (u.banner && u.banner !== p.banner) { p.banner = u.banner; saveNow(); renderMe(); } }).catch(() => {}); }
}
export function bindMe() {
  $('#p-me').addEventListener('click', e => {
    const t = e.target, id = t.closest('[id]')?.id;
    if (t.closest('[data-banner]')) return changeBanner();
    if (t.closest('[data-avatar]')) return changeAvatar();
    const cl = t.closest('[data-cls]'); if (cl) return classSheet(cl.dataset.cls);
    if (id === 'm-sched') { const c = myClasses().find(x => x.kind !== 'project' && x.grp && x.groups.includes(x.grp)); if (!c) return toast('Choisis d\'abord ton groupe le plus précis dans ta classe'); ui.conv = `ch:${c.id}-${nodesOf(c.groups).indexOf(c.grp)}`; return ctx.go('msg'); }
    ({ 'm-find': () => searchSheet(), 'm-new': createClassSheet, 'm-fr': () => online() && get().profile.token ? friendsSheet() : toast('Disponible avec le compte en ligne'), 'm-look': lookSheet, 'm-rem': remSheet, 'm-cut': cutSheet, 'm-acc': accSheet, 'm-upd': updSheet })[id]?.();
  });
}
async function changeBanner() { const [f] = await pickImages(false); if (!f) return; try { const p = get().profile; p.banner = await fileToDataUrl(f, 800, 0.72, false, 150000); saveNow(); if (online() && p.token) await api.setBanner(p.banner); Sound.play('success'); renderMe(); } catch (er) { toast(er.message); } }
async function changeAvatar() { const [f] = await pickImages(false); if (!f) return; try { const p = get().profile; p.avatar = await fileToDataUrl(f, 192, 0.8, true, 40000); p.avatarSynced = false; saveNow(); Sound.play('success'); await ensureAccount(); ctx.render(); } catch (er) { toast(er.message); } }

function lookSheet() {
  const st = get().settings;
  openModal(`<h2>🎨 Apparence</h2><br><div class="field"><label>Thème</label><div class="seg">${[['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(([k, l]) => `<button class="${(st.mode || 'auto') === k ? 'on' : ''}" data-m="${k}">${l}</button>`).join('')}</div></div>
  <div class="field"><label>Couleur</label><div class="swatches">${ACCENTS.map(c => `<button class="sw ${(st.accent || ACCENTS[0]) === c ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div><br><button class="btn block" id="l-x">OK</button>`, sh => {
    $('#l-x', sh).onclick = closeModal;
    $$('[data-m]', sh).forEach(b => b.onclick = () => { st.mode = b.dataset.m; saveNow(); ctx.applyTheme(); $$('[data-m]', sh).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-c]', sh).forEach(b => b.onclick = () => { st.accent = b.dataset.c; saveNow(); ctx.applyTheme(); $$('[data-c]', sh).forEach(x => x.classList.toggle('on', x === b)); });
  });
}
function remSheet() {
  const s = get(), p = s.profile;
  openModal(`<h2>⏰ Rappels</h2><p class="sub">Pour tes « à ne pas oublier ».</p><br>
  <div class="field"><label>Rappel du soir (sans date)</label><input id="r-ev" type="time" value="${s.settings.evening || '18:30'}"></div>
  <div class="field"><label>Rappel d'un jour précis</label><select id="r-qm"><option value="after-class" ${p.quickMode === 'after-class' ? 'selected' : ''}>Après mon dernier cours</option><option value="time" ${p.quickMode !== 'after-class' ? 'selected' : ''}>À une heure précise</option></select></div>
  <div class="field" id="r-tw" style="display:${p.quickMode === 'after-class' ? 'none' : 'flex'}"><label>Heure</label><input id="r-t" type="time" value="${p.quickTime || '17:00'}"></div>
  <label class="opt" style="cursor:pointer"><input type="checkbox" id="r-nt" ${s.settings.notifs ? 'checked' : ''}><span><b>Notifications</b></span></label>
  <label class="opt" style="cursor:pointer"><input type="checkbox" id="r-sd" ${s.settings.sound ? 'checked' : ''}><span><b>Sons</b></span></label>
  <div class="row"><button class="btn" id="r-ok">Enregistrer</button><button class="btn ghost" id="r-no">Annuler</button></div>`, sh => {
    $('#r-no', sh).onclick = closeModal; $('#r-qm', sh).onchange = e => { $('#r-tw', sh).style.display = e.target.value === 'after-class' ? 'none' : 'flex'; };
    $('#r-ok', sh).onclick = () => { s.settings.evening = $('#r-ev', sh).value || '18:30'; p.quickMode = $('#r-qm', sh).value; p.quickTime = $('#r-t', sh).value || '17:00'; s.settings.notifs = $('#r-nt', sh).checked; s.settings.sound = $('#r-sd', sh).checked; Sound.enabled = s.settings.sound; saveNow(); if (s.settings.notifs && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission(); Sound.play('success'); closeModal(); ctx.render(); };
  });
}
function cutSheet() {
  const p = get().profile;
  openModal(`<h2>✂️ Rappel coiffeur</h2><p class="sub">Facultatif : je te rappelle quand c'est l'heure d'y retourner, d'après la moyenne des autres.</p><br>
  <div class="field"><label>Je suis</label><div class="seg">${[['garçon', 'Garçon'], ['fille', 'Fille']].map(([k, l]) => `<button class="${p.sex === k ? 'on' : ''}" data-s="${k}">${l}</button>`).join('')}</div></div>
  <div class="field"><label>Dernière fois</label><input id="c-l" type="date" value="${p.lastCut || ''}" max="${iso(new Date())}"></div><div class="field"><label>Prochain rendez-vous (facultatif)</label><input id="c-n" type="date" value="${p.nextCut || ''}"></div>
  <div class="row"><button class="btn" id="c-ok">Enregistrer</button>${p.lastCut ? '<button class="btn ghost" id="c-done">✂️ J\'y suis allé</button>' : ''}<button class="btn ghost" id="c-x">Fermer</button></div>`, sh => {
    let sex = p.sex; $$('[data-s]', sh).forEach(b => b.onclick = () => { sex = b.dataset.s; $$('[data-s]', sh).forEach(x => x.classList.toggle('on', x === b)); });
    $('#c-x', sh).onclick = closeModal; const d = $('#c-done', sh); if (d) d.onclick = () => { closeModal(); cutDone(); };
    $('#c-ok', sh).onclick = async () => { p.sex = sex; p.lastCut = $('#c-l', sh).value || null; p.nextCut = $('#c-n', sh).value || null; ui.cutAvg = null; saveNow(); await cutInfo(); closeModal(); ctx.render(); toast('Enregistré'); };
  });
}
export function icsSheet() {
  const sub = get().settings.ics || {};
  openModal(`<h2>🔗 Mon emploi du temps (ADE)</h2><p class="sub">Colle le lien d'export iCal de ton emploi du temps. Il se met à jour tout seul. Tu as une classe ? C'est le créateur de la classe qui le relie pour tout le monde.</p>
  <ol class="steps"><li>Sur ADE, ouvre ton groupe.</li><li>Options → <b>Exporter vers agenda</b>, toute l'année, génère l'URL et copie-la.</li></ol>
  <div class="field"><label>Lien</label><input id="ics-u" value="${esc(sub.url || '')}" placeholder="https://…" autocapitalize="off"></div>${sub.url ? `<p class="sub">${sub.err ? '⚠️ ' + esc(sub.err) : `✓ ${sub.n || 0} cours · mis à jour ${sub.t ? timeAgo(sub.t) : '—'}`}</p>` : ''}
  <div class="row"><button class="btn" id="ics-ok">${sub.url ? 'Mettre à jour' : 'Connecter'}</button>${sub.url ? '<button class="btn ghost" id="ics-off">Arrêter</button>' : ''}<button class="btn ghost" id="ics-x">Fermer</button></div>`, sh => {
    $('#ics-x', sh).onclick = closeModal;
    const off = $('#ics-off', sh); if (off) off.onclick = () => { const s = get(); s.events = s.events.filter(e => e.source !== 'ics'); delete s.settings.ics; save(); closeModal(); ctx.render(); toast('Lien retiré'); };
    $('#ics-ok', sh).onclick = async () => {
      const u = $('#ics-u', sh).value.trim(); if (!/^https?:\/\//.test(u)) return toast('Colle le lien complet (https://…)'); if (!online() || !get().profile.token) return toast('Il faut le compte en ligne');
      const b = $('#ics-ok', sh); b.disabled = true; b.textContent = 'Lecture…'; get().settings.ics = { url: u, t: 0 };
      try { const n = await syncIcs(true); Sound.play('success'); toast(`✓ ${n} cours importés`); closeModal(); ctx.render(); } catch (er) { b.disabled = false; b.textContent = 'Connecter'; toast('Impossible : ' + er.message); }
    };
  });
}
function accSheet() {
  const p = get().profile, on = online() && p.token;
  if (!on) return loginFlow();
  openModal(`<h2>🔐 Compte</h2><div class="list" style="margin-top:12px"><div class="li"><span class="tx"><b>@${esc(p.handle)}</b><small>Synchro : <span id="acc-st">${syncLabel()}</span></small></span></div></div>
  ${p.pwk ? '' : `<div class="field"><label>Protège ton compte avec un mot de passe</label><input id="acc-pw" type="password" placeholder="6 caractères minimum"><button class="btn sm" id="acc-setpw" style="margin-top:8px;align-self:flex-start">Définir</button></div>`}
  <div class="row"><button class="btn ghost sm" id="acc-sync">↻ Synchroniser</button><button class="btn ghost sm" id="acc-out">Se déconnecter</button></div><br>
  <button class="btn ghost sm danger-t" id="acc-del">🗑 Supprimer mon compte</button><p class="sub" style="margin-top:8px">Sur un autre appareil : « J'ai déjà un compte » au premier lancement. Tes cours, rappels et ton sport te suivent.</p><br><button class="btn ghost block" id="acc-x">Fermer</button>`, sh => {
    $('#acc-x', sh).onclick = closeModal;
    $('#acc-sync', sh).onclick = async () => { await Sync.tick(); $('#acc-st', sh).textContent = syncLabel(); toast(Sync.status === 'ok' ? 'Synchronisé ✓' : syncLabel()); };
    $('#acc-out', sh).onclick = () => confirmSheet('Se déconnecter ?', 'Se déconnecter', () => { localStorage.clear(); indexedDB.deleteDatabase('re-uuind-docs'); location.reload(); }, 'Les données de cet appareil seront effacées. Elles restent sur ton compte.');
    const sp = $('#acc-setpw', sh); if (sp) sp.onclick = async () => { const pw = $('#acc-pw', sh).value; if (pw.length < 6) return toast('6 caractères minimum'); p.pwk = await derivePw(p.handle, pw); try { await api.register(p.handle, p.emoji, p.pwk); saveNow(); toast('Mot de passe défini ✓'); accSheet(); } catch (er) { toast(er.message); } };
    $('#acc-del', sh).onclick = () => {
      openModal(`<h2>🗑 Supprimer mon compte</h2><p class="sub">Ton compte, tes messages et tes fichiers en ligne seront effacés <b>définitivement</b>. Si tu as créé une classe, elle passe à un autre membre. Pour confirmer, écris ton pseudo : <b>${esc(p.handle)}</b></p><br><div class="field"><input id="del-h" autocapitalize="off" placeholder="${esc(p.handle)}"></div><div class="row"><button class="btn danger" id="del-go">Supprimer pour toujours</button><button class="btn ghost" id="del-x">Annuler</button></div>`, s2 => {
        $('#del-x', s2).onclick = closeModal;
        $('#del-go', s2).onclick = async () => { if ($('#del-h', s2).value.trim().toLowerCase() !== p.handle.toLowerCase()) return toast('Écris ton pseudo exactement'); const b = $('#del-go', s2); b.disabled = true; b.textContent = 'Suppression…'; try { await api.deleteAccount(); } catch (er) { b.disabled = false; b.textContent = 'Supprimer pour toujours'; return toast('Impossible : ' + er.message); } localStorage.clear(); try { indexedDB.deleteDatabase('re-uuind-docs'); } catch { /* */ } location.reload(); };
      });
    };
  });
}
function updSheet() {
  const web = !isTauri();
  openModal(`<h2>⬆️ Version</h2><div class="list" style="margin-top:12px"><div class="li"><span class="tx"><b>Version installée</b></span><b>${esc(CONFIG.VERSION)}</b></div></div>${web ? '<p class="sub">La version web se met à jour toute seule à chaque ouverture.</p>' : `${CONFIG.REPO ? '' : `<div class="field"><label>Dépôt GitHub des versions</label><input id="upd-repo" value="${esc(get().settings.repo || '')}" placeholder="pseudo/re-uuind"></div>`}<div id="upd-res" class="sub" style="margin:8px 0"></div><button class="btn sm" id="upd-check">🔄 Vérifier les mises à jour</button>`}<br><br><button class="btn ghost block" id="u-x">Fermer</button>`, sh => {
    $('#u-x', sh).onclick = closeModal; const ck = $('#upd-check', sh); if (ck) ck.onclick = () => doUpdateCheck(false);
    sh.addEventListener('click', e => { if (e.target.closest('#upd-dl') && updInfo?.url) updateSheet(updInfo); });
  });
}

// ---------- première ouverture ----------
export function loginFlow() {
  openModal(`<h2>🔑 Se connecter</h2><p class="sub">Retrouve ton agenda, tes rappels et ton sport sur cet appareil.</p><br>
  <div class="field"><label>Pseudo</label><input id="l-h" placeholder="ton pseudo" autocapitalize="off"></div><div class="field"><label>Mot de passe</label><input id="l-p" type="password" autocomplete="current-password"></div>
  <div class="row"><button class="btn" id="l-ok">Se connecter</button><button class="btn ghost" id="l-no">Retour</button></div>`, sh => {
    $('#l-no', sh).onclick = () => get().profile.onboarded ? closeModal() : onboarding();
    $('#l-ok', sh).onclick = async () => {
      const h = $('#l-h', sh).value.trim().toLowerCase(), pw = $('#l-p', sh).value; if (!h || !pw) return toast('Remplis les deux champs');
      try {
        const pwk = await derivePw(h, pw), r = await api.login(h, pwk), s = get(), p = s.profile; Object.assign(p, { handle: h, token: r.token, pwk, emoji: r.emoji || p.emoji, avatar: r.avatar || p.avatar, avatarSynced: true });
        const snap = await api.syncGet(); if (snap.data) Sync.apply(snap.data); else p.onboarded = true; s.syncT = snap.t || 0; s.pushedRev = s.rev; saveNow();
        document.body.classList.remove('setup'); closeModal(); Sound.play('success'); toast('Connecté ✓'); ctx.applyTheme(); ctx.go('today'); ctx.loadAll();
      } catch (er) { toast(er.message || 'Connexion impossible'); }
    };
  }, { dismiss: false });
}
const OB_KEY = 're-uuind:onboard';
export function onboarding() {
  const p = get().profile;
  let d = { step: 1, handle: p.handle || '', emoji: p.emoji || '🙂' };
  try { d = { ...d, ...JSON.parse(localStorage.getItem(OB_KEY) || '{}') }; } catch { /* */ }
  const keep = () => { try { localStorage.setItem(OB_KEY, JSON.stringify(d)); } catch { /* */ } };
  const dots = n => `<div class="obdots"><i class="${n === 1 ? 'on' : ''}"></i><i class="${n === 2 ? 'on' : ''}"></i></div>`;
  const finish = after => { Object.assign(p, { quickMode: 'after-class', onboarded: true }); saveNow(); localStorage.removeItem(OB_KEY); closeModal(); Sound.play('success'); ctx.render(); ensureAccount().then(() => ctx.loadAll()); if (after) setTimeout(after, 250); };
  const step1 = () => { d.step = 1; keep(); openModal(`${dots(1)}<h2>👋 Bienvenue</h2><p class="sub">Un agenda de cours simple, partagé avec ta classe. Crée ton compte en 10 secondes.</p><br>
    <div class="field"><label>Ton pseudo</label><input id="o-h" value="${esc(d.handle)}" placeholder="ex : lea_42" maxlength="20" autocapitalize="off" autocomplete="username"></div>
    <div class="field"><label>Mot de passe</label><input id="o-pw" type="password" autocomplete="new-password" placeholder="6 caractères minimum"></div>
    <div class="field"><label>Avatar</label><div class="row">${EMOJIS.map(e => `<button class="ico ${d.emoji === e ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
    <button class="btn block" id="o-n">Continuer →</button><button class="btn ghost sm block" id="o-login" style="margin-top:8px">J'ai déjà un compte</button>`, sh => {
    $('#o-login', sh).onclick = loginFlow; $('#o-h', sh).oninput = e => { d.handle = e.target.value; keep(); };
    $$('[data-e]', sh).forEach(b => b.onclick = () => { d.emoji = b.dataset.e; keep(); $$('[data-e]', sh).forEach(x => x.classList.toggle('on', x === b)); });
    const btn = $('#o-n', sh); let busy = false;
    btn.onclick = async () => {
      if (busy) return; const h = $('#o-h', sh).value.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''), pw = $('#o-pw', sh).value;
      if (h.length < 2) return toast('Pseudo : 2 caractères minimum (lettres, chiffres, _)'); if (pw.length < 6) return toast('Mot de passe : 6 caractères minimum');
      busy = true; btn.disabled = true; btn.textContent = 'Création du compte…';
      try {
        d.handle = h; d.pwk = await derivePw(h, pw);
        if (online()) { try { const r = await api.register(h, d.emoji, d.pwk); d.token = r.token; } catch (er) { if (/pris|409|déjà/i.test(er.message)) { busy = false; btn.disabled = false; btn.textContent = 'Continuer →'; return toast("Ce pseudo est déjà pris. Si c'est ton compte, touche « J'ai déjà un compte »."); } throw er; } }
        Object.assign(p, { handle: d.handle, emoji: d.emoji, pwk: d.pwk, token: d.token || p.token }); saveNow(); keep(); step2();
      } catch (er) { busy = false; btn.disabled = false; btn.textContent = 'Continuer →'; toast('Problème : ' + (er.message || er)); }
    };
  }, { dismiss: false }); };
  const step2 = () => { d.step = 2; keep(); openModal(`${dots(2)}<h2>🏫 Ta classe</h2><p class="sub">Ton emploi du temps vient du groupe de ta classe : un bouton pour le synchroniser.</p><br>
    <button class="opt" id="o-find"><span style="font-size:26px">🔎</span><span><b>Chercher ma classe</b><small>Taper son nom et demander à la rejoindre</small></span></button>
    <button class="opt" id="o-join"><span style="font-size:26px">🔑</span><span><b>J'ai un code de classe</b><small>Donné par ton délégué ou un camarade</small></span></button>
    <button class="opt" id="o-new"><span style="font-size:26px">✨</span><span><b>Je crée la classe</b><small>Avec ses sous-groupes</small></span></button>
    <button class="btn ghost block" id="o-later" style="margin-top:6px">Plus tard</button>`, sh => {
    $('#o-find', sh).onclick = () => finish(() => searchSheet()); $('#o-join', sh).onclick = () => finish(() => joinSheet()); $('#o-new', sh).onclick = () => finish(() => createClassSheet()); $('#o-later', sh).onclick = () => finish();
  }, { dismiss: false }); };
  document.body.classList.add('setup'); (d.step === 2 && p.pwk ? step2 : step1)();
}
