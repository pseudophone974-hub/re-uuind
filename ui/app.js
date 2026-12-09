// re-uuind — coque de l'app, pages « Aujourd'hui » et « Agenda »
import * as S from './store.js';
import { get, save, saveNow, uid, iso, parse, addDays, mondayOf, occursOn } from './store.js';
import { api, online } from './api.js';
import { Sync } from './cloud.js';
import { Sound } from './sound.js';
import { $, $$, esc, ui, ctx, toast, openModal, closeModal, pickSheet, confirmSheet, isOpen, fmtDate, DAYS, hhmm, timeAgo, subjectColor, scopeLabel, MONTHS } from './kit.js';
import { migrate11, dayEvents, dayNotes, nextUp, rel, pendingQuick, addQuick, doneQuick, tick, myClasses, pollFor, notesFor, loadClassUpdates, loadClassFeed, loadAnn, annCache, annUnread, cutInfo, cutDone, parseICS, syncIcs, ensureAccount, dismissLog } from './data.js';
import { renderSport, bindSport } from './sport.js';
import { loadReqs, renderMsg, bindMsg, msgBadge, pollInbox, startMsgPolling, askGroups, openAnnouncements } from './social.js';
import { renderMe, bindMe, onboarding } from './me.js';
import { initPlatform } from './platform.js';

const ICON = {
  today: '<svg viewBox="0 0 24 24"><path d="M4 11l8-6.5 8 6.5v8.5H4z"/><path d="M10 20v-5.5h4V20"/></svg>',
  agenda: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
  msg: '<svg viewBox="0 0 24 24"><path d="M4 5.5h16v11H10l-5 4v-4H4z"/></svg>',
  sport: '<svg viewBox="0 0 24 24"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>',
  me: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.7"/><path d="M4.5 20c.7-4 3.6-6 7.5-6s6.8 2 7.5 6"/></svg>',
};
const TABS = [['today', "Aujourd'hui"], ['agenda', 'Agenda'], ['msg', 'Messages'], ['sport', 'Sport'], ['me', 'Moi']];
const RENDER = { today: renderToday, agenda: renderAgenda, msg: renderMsg, sport: renderSport, me: renderMe };

// ---------- apparence ----------
export function applyTheme() {
  const st = get().settings, m = st.mode || 'auto', dark = m === 'dark' || (m === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.dataset.mode = dark ? 'dark' : 'light'; document.documentElement.style.setProperty('--ac', st.accent || '#5b5bd6');
  $('meta[name=theme-color]')?.setAttribute('content', dark ? '#0f0f11' : '#f5f4f1');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

// ---------- navigation ----------
function renderTabs() {
  const badge = msgBadge();
  $('#rail').innerHTML = TABS.map(([k, l]) => `<button class="tab ${ui.tab === k ? 'on' : ''}" data-tab="${k}" aria-label="${l}">${ICON[k]}${k === 'msg' && badge ? '<i class="dot"></i>' : ''}<span>${l}</span></button>`).join('');
}
function go(tab) {
  if (tab !== ui.tab) Sound.play('swoosh');
  ui.tab = tab; $$('.page').forEach(p => p.classList.toggle('on', p.id === 'p-' + tab)); renderTabs(); render();
}
function render() { try { RENDER[ui.tab](); } catch (e) { console.error(e); } renderTabs(); }
ctx.render = render; ctx.go = go; ctx.renderTabs = renderTabs;
$('#rail').addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) go(t.dataset.tab); });

// ---------- cartes ----------
const clsOf = ev => ev.source?.startsWith('class:') ? get().classes[ev.source.slice(6)] : null;
function evHTML(ev, date) {
  const now = new Date(), past = iso(date) < iso(now) || (iso(date) === iso(now) && ev.end && ev.end < hhmm(now.getTime())), cls = clsOf(ev), p = pollFor(ev), n = notesFor(ev).length;
  const room = String(ev.need || '').replace(/^📍\s*/, '');
  return `<button class="ev ${ev.kind === 'eval' ? 'eval' : ev.kind === 'event' ? 'event' : ''} ${past ? 'past' : ''}" data-ev="${esc(ev.id)}" data-date="${iso(date)}" style="--c:${ev.virtual ? '#c88a2b' : subjectColor(ev.title)}">
    <div class="tm">${ev.start || '·'}${ev.end ? `<small>${ev.end}</small>` : ''}</div>
    <div class="bd"><b>${esc(ev.title)}</b><div class="mt">${room ? `<span class="chip">📍 ${esc(room)}</span>` : ''}${ev.kind === 'eval' ? '<span class="chip bad">📝 Évaluation</span>' : ''}${ev.kind === 'event' ? '<span class="chip warn">⭐ Événement</span>' : ''}${cls ? `<span class="chip">🏫 ${esc(cls.code)}${cls.grp ? ' · ' + esc(cls.grp) : ''}</span>` : ''}${n ? `<span class="chip ac">ℹ️ ${n}</span>` : ''}${p ? '<span class="chip ac">🗳 vote</span>' : ''}</div></div></button>`;
}
const noteHTML = n => `<div class="ev note"><button class="chk" data-done="${n.id}" aria-label="Fait"></button><div class="bd"><b>${esc(n.title)}</b><div class="mt"><span class="chip warn">⏰ ${n.date ? (n.date < iso(new Date()) ? 'en retard' : 'rappel') : 'ce soir'}</span></div></div></div>`;
const quickBar = () => `<div class="quick"><input id="q-new" placeholder="Ex : rendre le TP, appeler la banque…" maxlength="120" enterkeyhint="done"><button class="btn" data-qadd>＋</button></div>`;

// ---------- Aujourd'hui ----------
function renderToday() {
  const P = $('#p-today'), s = get(), me = s.profile, now = new Date(), today = iso(now), h = now.getHours();
  const { next, exam } = nextUp(), evs = dayEvents(now), quick = pendingQuick();
  const imp = annCache().filter(a => a.imp && a.t > Date.now() - 7 * 864e5 && !(s.settings.annRead || []).includes(a.id)).slice(0, 2);
  const greet = h < 6 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
  let hero;
  if (next) {
    const e = next.e, room = String(e.need || '').replace(/^📍\s*/, '');
    hero = `<button class="hero ev-h" data-ev="${esc(e.id)}" data-date="${iso(next.d)}" style="width:100%;text-align:left"><small>Prochain cours · ${rel(next.i)}</small><h2>${esc(e.title)}</h2><div class="mt"><span class="chip">🕗 ${e.start}${e.end ? ' – ' + e.end : ''}</span>${room ? `<span class="chip">📍 ${esc(room)}</span>` : ''}${next.i ? `<span class="chip">${fmtDate(iso(next.d))}</span>` : ''}</div></button>`;
  } else hero = `<div class="hero"><small>Prochain cours</small><h2>Rien de prévu 🎉</h2><small>Rejoins ta classe dans Messages, puis synchronise ton emploi du temps.</small></div>`;
  P.innerHTML = `<div class="head"><div><h1>${greet}${me.handle ? ' ' + esc(me.handle) : ''}</h1><span class="sub">${fmtDate(today)}</span></div><div class="grow"></div><button class="ibtn" data-search aria-label="Rechercher">🔍</button></div>
  ${ui.classUps.length ? `<button class="banner" data-ups>🔔 Ton emploi du temps a changé <span class="grow"></span>Voir ›</button>` : ''}
  ${imp.map(a => `<button class="banner bad" data-ann="${a.id}">📢 <span><b>${esc(a.code)}</b> · ${esc(a.title || a.text.slice(0, 70))}</span><span class="grow"></span>›</button>`).join('')}
  ${hero}
  ${exam && (!next || next.e.id !== exam.e.id) ? `<button class="banner bad" data-ev="${esc(exam.e.id)}" data-date="${iso(exam.d)}">📝 <span><b>${esc(exam.e.title)}</b> · ${exam.i === 0 ? "aujourd'hui" : 'J-' + exam.i}</span></button>` : ''}
  <div class="stitle">Aujourd'hui</div>${evs.map(e => evHTML(e, now)).join('') || '<div class="card sub" style="text-align:center">Journée libre ✨</div>'}
  <div class="stitle">À ne pas oublier</div>${quickBar()}${quick.map(noteHTML).join('') || '<div class="sub" style="padding:2px 6px">Rien à rappeler. Note ici ce que tu ne veux pas oublier : je te le rappelle ce soir.</div>'}`;
}

// ---------- Agenda ----------
const weekDays = () => { const mon = addDays(mondayOf(new Date()), ui.weekOff * 7); return [...Array(7)].map((_, i) => addDays(mon, i)); };
function renderAgenda() {
  const P = $('#p-agenda'), days = weekDays(), today = iso(new Date()), a = days[0], b = days[6];
  if (ui.selDay == null) ui.selDay = 0;
  const label = ui.weekOff === 0 ? 'Cette semaine' : `${a.getDate()}${a.getMonth() === b.getMonth() ? '' : ' ' + MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
  const sel = days[ui.selDay], list = d => { const ev = dayEvents(d, ui.cat), nt = ui.cat === 'pro' ? [] : dayNotes(d); return ev.map(e => evHTML(e, d)).join('') + nt.map(noteHTML).join(''); };
  P.innerHTML = `<div class="head"><button class="ibtn" data-wk="-1" aria-label="Semaine précédente">‹</button><div style="text-align:center;flex:0 1 auto"><h1 style="font-size:22px">${label}</h1></div><button class="ibtn" data-wk="1" aria-label="Semaine suivante">›</button><div class="grow"></div>${ui.weekOff ? '<button class="btn ghost sm" data-wk="0">Aujourd\'hui</button>' : ''}<button class="ibtn" data-search aria-label="Rechercher">🔍</button><button class="ibtn ac" data-add aria-label="Ajouter">＋</button></div>
  <div class="seg">${[['all', 'Tout'], ['pro', '🎓 Cours'], ['perso', '🏠 Perso']].map(([k, l]) => `<button class="${ui.cat === k ? 'on' : ''}" data-cat="${k}">${l}</button>`).join('')}</div>
  <div class="days">${days.map((d, i) => `<button class="dchip ${ui.selDay === i ? 'on' : ''} ${iso(d) === today ? 'today' : ''}" data-day="${i}">${DAYS[i]}<b>${d.getDate()}</b>${dayEvents(d, ui.cat).length ? '<i></i>' : ''}</button>`).join('')}</div>
  <div class="daylist">${list(sel) || `<div class="empty"><big>🌿</big>Rien ce jour-là.<br><button class="btn sm" data-add style="margin-top:12px">＋ Ajouter</button></div>`}</div>
  <div class="wkgrid">${days.map(d => `<div class="${iso(d) === today ? 'today' : ''}"><h3>${DAYS[(d.getDay() + 6) % 7]} ${d.getDate()}</h3>${list(d) || '<small>—</small>'}</div>`).join('')}</div>`;
}

// ---------- formulaires ----------
const selDate = () => iso(weekDays()[ui.selDay || 0]);
export function eventForm(ev, cat) {
  cat = cat || ev?.cat || 'pro';
  const e = ev || { title: '', date: selDate(), start: '08:00', end: '09:00', repeat: cat === 'perso' ? 'none' : 'weekly', need: '' };
  openModal(`<h2>${ev ? 'Modifier' : cat === 'sport' ? 'Nouvelle séance' : 'Nouvel événement'}</h2><p class="sub">${{ pro: 'Cours / travail', perso: 'Perso', sport: 'Sport' }[cat]}</p>
  <div class="field"><label>Titre</label><input id="f-t" value="${esc(e.title)}" placeholder="${cat === 'pro' ? 'Maths, TP, réunion…' : cat === 'sport' ? 'Musculation, course…' : 'Dentiste, sortie…'}"></div>
  <div class="field"><label>Date</label><input id="f-d" type="date" value="${e.date}"></div>
  <div class="row"><div class="field" style="flex:1"><label>Début</label><input id="f-s" type="time" value="${e.start || ''}"></div><div class="field" style="flex:1"><label>Fin</label><input id="f-e" type="time" value="${e.end || ''}"></div></div>
  <div class="field"><label>Répétition</label><select id="f-r">${[['weekly', 'Toutes les semaines'], ['monthly', 'Tous les mois'], ['yearly', 'Tous les ans'], ['none', 'Une seule fois']].map(([k, l]) => `<option value="${k}" ${e.repeat === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="field"><label>Salle / à prévoir (facultatif)</label><input id="f-n" value="${esc(String(e.need || '').replace(/^📍\s*/, ''))}" placeholder="Salle, EPI, calculatrice…"></div>
  ${cat === 'sport' ? '' : `<div class="field"><label>Type</label><select id="f-k">${[['', '📘 Normal'], ['eval', '📝 Évaluation'], ['event', '⭐ Événement']].map(([k, l]) => `<option value="${k}" ${(e.kind || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`}
  <div class="row"><button class="btn" id="f-ok">Enregistrer</button><button class="btn ghost" id="f-no">Annuler</button></div>`, sh => {
    $('#f-no', sh).onclick = closeModal;
    $('#f-ok', sh).onclick = () => {
      const title = $('#f-t', sh).value.trim(); if (!title) return toast('Donne un titre');
      const v = { title, date: $('#f-d', sh).value, start: $('#f-s', sh).value, end: $('#f-e', sh).value, repeat: $('#f-r', sh).value, need: $('#f-n', sh).value.trim() };
      if ($('#f-k', sh)) v.kind = $('#f-k', sh).value;
      if (ev) Object.assign(ev, v); else get().events.push({ id: uid(), cat, ...v });
      save(); Sound.play('success'); closeModal(); render();
    };
  });
}
ctx.eventForm = eventForm;
function quickSheet() {
  let when = '';
  openModal(`<h2>⚡ À ne pas oublier</h2><p class="sub">Je te le rappelle, jusqu'à ce que tu le coches.</p><br><div class="field"><label>Quoi ?</label><input id="qs-t" placeholder="Rendre le TP, acheter un câble…" maxlength="120"></div>
  <div class="field"><label>Quand ?</label><div class="gchips"><button class="gchip on" data-w="">Ce soir</button><button class="gchip" data-w="tomorrow">Demain</button><button class="gchip" data-w="pick">Une date…</button></div><input id="qs-d" type="date" style="display:none;margin-top:8px"></div>
  <div class="row"><button class="btn" id="qs-ok">Ajouter</button><button class="btn ghost" id="qs-no">Annuler</button></div>`, sh => {
    $$('[data-w]', sh).forEach(b => b.onclick = () => { when = b.dataset.w; $$('[data-w]', sh).forEach(x => x.classList.toggle('on', x === b)); $('#qs-d', sh).style.display = when === 'pick' ? 'block' : 'none'; });
    $('#qs-no', sh).onclick = closeModal;
    $('#qs-ok', sh).onclick = () => { const d = when === 'tomorrow' ? iso(addDays(new Date(), 1)) : when === 'pick' ? $('#qs-d', sh).value : ''; if (!addQuick($('#qs-t', sh).value, d)) return toast('Écris quelque chose'); Sound.play('success'); closeModal(); render(); };
    setTimeout(() => $('#qs-t', sh).focus(), 80);
  });
}
function importICS() {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: '.ics,text/calendar' });
  i.onchange = async () => { const f = i.files[0]; if (!f) return; try { const list = parseICS(await f.text()); if (!list.length) return toast('Aucun événement dans ce fichier'); list.forEach(e => get().events.push({ ...e, cat: 'pro' })); save(); render(); toast(`📥 ${list.length} événements importés`); } catch { toast('Fichier illisible'); } };
  i.click();
}
function addSheet() {
  pickSheet('Ajouter', [['pro', '🎓 Cours ou travail', 'Un cours, un TD, une évaluation…'], ['perso', '🏠 Perso', 'Rendez-vous, sortie, anniversaire…'], ['quick', '⚡ Rappel rapide', 'Une petite chose à ne pas oublier'], ['ics', '📥 Importer un fichier .ics', 'Depuis un autre agenda']], '', k => k === 'quick' ? quickSheet() : k === 'ics' ? importICS() : eventForm(null, k));
}

// ---------- détail d'un événement ----------
const pollHTML = p => {
  const me = get().profile.handle, t = p.yes.length + p.no.length || 1, mine = p.yes.includes(me) ? 'y' : p.no.includes(me) ? 'n' : '';
  return `<div class="poll" data-poll="${p.id}"><b>🗳 ${esc(p.question)}</b><small style="display:block;margin:2px 0 8px">par @${esc(p.author)} · ${scopeLabel(p.scope === '*' ? ['*'] : p.scope.split(',').filter(Boolean))}</small><div class="row"><button class="btn sm ${mine === 'y' ? '' : 'ghost'}" data-vote="1">👍 Oui (${p.yes.length})</button><button class="btn sm ${mine === 'n' ? '' : 'ghost'}" data-vote="0">👎 Non (${p.no.length})</button></div></div>`;
};
function eventSheet(id, dateStr) {
  const s = get(); const ev = s.events.find(x => x.id === id) || dayEvents(parse(dateStr)).find(x => x.id === id); if (!ev) return;
  if (ev.virtual) return openModal(`<h2>${esc(ev.title)}</h2><p class="sub">${fmtDate(ev.date)}<br>${esc(ev.note || '')}</p><br><div class="row"><button class="btn" id="c-done">✂️ J'y suis allé</button><button class="btn ghost" id="c-x">Fermer</button></div>`, sh => { $('#c-x', sh).onclick = closeModal; $('#c-done', sh).onclick = () => { closeModal(); cutDone(); }; });
  const cls = clsOf(ev), room = String(ev.need || '').replace(/^📍\s*/, ''), p = pollFor(ev), notes = notesFor(ev), local = !ev.source;
  openModal(`<h2>${esc(ev.title)}</h2><p class="sub">${fmtDate(dateStr)}${ev.start ? ' · ' + ev.start + (ev.end ? ' – ' + ev.end : '') : ''}</p>
  <div class="mt" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0">${room ? `<span class="chip">📍 ${esc(room)}</span>` : ''}${cls ? `<span class="chip">🏫 ${esc(cls.code)} · ${esc(scopeLabel(ev.cgrp))}</span>` : ''}${ev.source === 'ics' ? '<span class="chip">🔗 lien ADE</span>' : ''}${ev.kind === 'eval' ? '<span class="chip bad">📝 Évaluation</span>' : ''}</div>
  ${notes.map(n => `<div class="poll"><small>ℹ️ @${esc(n.author)} · ${timeAgo(n.t)}</small><div style="white-space:pre-wrap">${esc(n.text)}</div></div>`).join('')}${p ? pollHTML(p) : ''}
  ${cls && online() ? `<div class="field" style="margin-top:12px"><label>Une info ou une question pour ceux qui ont ce cours (${esc(scopeLabel(ev.cgrp))})</label><input id="q-t" placeholder="On a besoin des EPI ?" maxlength="160"><div class="row" style="margin-top:8px"><button class="btn sm" id="q-note">ℹ️ Partager l'info</button><button class="btn ghost sm" id="q-go">🗳 Question oui/non</button></div><small>Vu seulement par les élèves de ce cours.</small></div>` : ''}
  <div class="row" style="margin-top:14px">${local ? '<button class="btn ghost sm" id="e-edit">Modifier</button><button class="btn ghost sm danger-t" id="e-del">Supprimer</button>' : ''}<button class="btn ghost sm" id="e-x">Fermer</button></div>`, sh => {
    $('#e-x', sh).onclick = closeModal;
    const ed = $('#e-edit', sh); if (ed) ed.onclick = () => eventForm(ev);
    const dl = $('#e-del', sh); if (dl) dl.onclick = () => { s.events = s.events.filter(x => x.id !== id); save(); closeModal(); render(); };
    const ask = async isNote => {
      const q = $('#q-t', sh).value.trim(); if (!q) return toast(isNote ? "Écris l'info" : 'Écris ta question');
      try { isNote ? await api.classNote(cls.id, ev.cgrp || ['*'], ev.title, q) : await api.classPoll(cls.id, ev.cgrp || ['*'], ev.title, q); await loadClassFeed(); Sound.play('success'); toast('Publié pour ' + scopeLabel(ev.cgrp)); closeModal(); render(); } catch (er) { toast('Impossible : ' + er.message); }
    };
    const qg = $('#q-go', sh); if (qg) qg.onclick = () => ask(false); const qn = $('#q-note', sh); if (qn) qn.onclick = () => ask(true);
    $$('[data-vote]', sh).forEach(b => b.onclick = async () => { try { await api.vote(b.closest('[data-poll]').dataset.poll, b.dataset.vote === '1'); await loadClassFeed(); Sound.play('vote'); closeModal(); eventSheet(id, dateStr); } catch (er) { toast(er.message); } });
  });
}
function changesSheet() {
  openModal(`<h2>🔔 Changements dans ton emploi du temps</h2><p class="sub">Déjà appliqués à ton agenda.</p><br>${ui.classUps.map(u => `<div class="card"><b>${esc(u.code)}</b><ul style="margin:6px 0 0 18px;padding:0">${u.lines.slice(0, 10).map(l => `<li>${esc(l)}</li>`).join('')}${u.lines.length > 10 ? `<li>… et ${u.lines.length - 10} autres</li>` : ''}</ul></div>`).join('')}<button class="btn block" id="ch-ok">OK, compris</button>`, sh => { $('#ch-ok', sh).onclick = () => { ui.classUps.slice().forEach(u => dismissLog(u.key)); closeModal(); render(); }; });
}

// ---------- recherche ----------
function openSearch() {
  openModal(`<div class="field"><input id="q-in" placeholder="Rechercher un cours, un rappel, une discussion…" autocomplete="off"></div><div id="q-res"></div>`, sh => {
    const inp = $('#q-in', sh), res = $('#q-res', sh);
    const run = () => {
      const q = inp.value.trim().toLowerCase(); if (!q) { res.innerHTML = '<p class="sub">Tape pour chercher dans ton agenda, tes rappels et tes messages.</p>'; return; }
      const s = get(), has = x => String(x || '').toLowerCase().includes(q), out = [];
      s.events.filter(e => SPORTLESS(e) && (has(e.title) || has(e.need))).slice(0, 8).forEach(e => { const d = nextDateOf(e); out.push(['📅', e.title, d ? fmtDate(iso(d)) : '', () => { if (d) { ui.weekOff = Math.round((mondayOf(d) - mondayOf(new Date())) / (7 * 864e5)); ui.selDay = (d.getDay() + 6) % 7; } go('agenda'); }]); });
      s.notes.filter(n => n.quick && !n.stop && has(n.title)).slice(0, 5).forEach(n => out.push(['⚡', n.title, 'à ne pas oublier', () => go('today')]));
      Object.entries(s.chat.convs).forEach(([c, v]) => { const hit = v.msgs.filter(m => has(m.text) || has(m.file?.name)).slice(-1); if (hit.length) out.push(['💬', hit[0].text || hit[0].file.name, 'message', () => { ui.conv = c; go('msg'); }]); });
      window.__qres = out; res.innerHTML = out.map((o, i) => `<button class="li" data-qi="${i}"><span class="ic">${o[0]}</span><span class="tx"><b>${esc(o[1])}</b><small>${esc(o[2])}</small></span></button>`).join('') || '<p class="sub">Aucun résultat.</p>';
    };
    inp.oninput = run; run(); setTimeout(() => inp.focus(), 60);
    res.onclick = e => { const b = e.target.closest('[data-qi]'); if (b) { const f = window.__qres[+b.dataset.qi][3]; closeModal(); f(); } };
  });
}
const SPORTLESS = e => e.cat !== 'sport';
function nextDateOf(ev) { const t0 = new Date(); t0.setHours(0, 0, 0, 0); for (let i = 0; i < 400; i++) { const d = addDays(t0, i); if (occursOn(ev, d)) return d; } return ev.date ? parse(ev.date) : null; }

// ---------- clics ----------
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('[data-search]')) return openSearch();
  const ev = t.closest('[data-ev]'); if (ev && !t.closest('[data-done]')) return eventSheet(ev.dataset.ev, ev.dataset.date);
  const dn = t.closest('[data-done]'); if (dn) { Sound.play('success'); doneQuick(dn.dataset.done); return render(); }
  if (t.closest('[data-qadd]')) { const i = $('#q-new'); if (addQuick(i.value, '')) { Sound.play('success'); render(); } return; }
  if (t.closest('[data-ups]')) return changesSheet();
  const an = t.closest('[data-ann]'); if (an) { const s = get(); (s.settings.annRead ||= []).push(an.dataset.ann); saveNow(); ui.msgTab = 'ann'; go('msg'); return; }
  if (ui.tab === 'agenda') {
    const w = t.closest('[data-wk]'); if (w) { ui.weekOff = w.dataset.wk === '0' ? 0 : ui.weekOff + +w.dataset.wk; if (ui.weekOff === 0) ui.selDay = (new Date().getDay() + 6) % 7; return render(); }
    const c = t.closest('[data-cat]'); if (c) { ui.cat = c.dataset.cat; return render(); }
    const d = t.closest('[data-day]'); if (d) { ui.selDay = +d.dataset.day; return render(); }
    if (t.closest('[data-add]')) return addSheet();
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'q-new') { if (addQuick(e.target.value, '')) { Sound.play('success'); render(); } }
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); openSearch(); }
});
bindSport(); bindMsg(); bindMe();

// ---------- démarrage ----------
async function loadAll() {
  cutInfo().then(render); loadAnn().then(() => ui.tab === 'today' && render());
  loadReqs().then(() => ctx.renderTabs());
  loadClassUpdates().then(() => { render(); askGroups(); });
  syncIcs(); pollInbox();
}
ctx.loadAll = loadAll; ctx.applyTheme = applyTheme;
(function init() {
  S.load(); migrate11(); Sound.enabled = get().settings.sound; Sound.init(); applyTheme(); annCache();
  go('today');
  if (!get().profile.onboarded) onboarding(); else { ensureAccount().then(loadAll); }
  tick(); setInterval(tick, 30000);
  setInterval(() => { if (!document.hidden && get().profile.onboarded) { loadAnn(); } }, 90000);
  Sync.onApply = () => { applyTheme(); render(); }; Sync.start(); startMsgPolling(); initPlatform();
  const beat = () => { if (!document.hidden && online() && get().profile.token) api.ping().catch(() => {}); }; beat(); setInterval(beat, 60000); document.addEventListener('visibilitychange', beat);
  window.addEventListener('beforeunload', saveNow); document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.__reuuind = { ui, go, get, render };
})();
export { loadAll };
