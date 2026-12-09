// Logique métier (sans affichage) : agenda, classes, annonces, rappels, comptes
import { get, save, saveNow, uid, iso, parse, addDays, occursOn } from './store.js';
import { api, online, DEFAULT_AVG } from './api.js';
import { ui, toast, notify, hashStr, timeAgo, DAYS, ctx, isOpen, openModal, $, $$, esc, closeModal } from './kit.js';
import { Sound } from './sound.js';

// ---------- agenda ----------
export const SPORTLESS = e => e.cat !== 'sport';
export const dayEvents = (date, cat = 'all') => {
  const s = get(), d = new Date(date);
  const list = s.events.filter(e => SPORTLESS(e) && occursOn(e, d) && (cat === 'all' || e.cat === cat));
  if (cat !== 'pro') list.push(...virtualEvents().filter(e => occursOn(e, d)));
  return list.sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
};
export const dayNotes = date => get().notes.filter(n => n.quick && !n.stop && n.date === iso(date));
export function nextUp() {
  const s = get(), now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), cur = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  let next = null, exam = null;
  for (let i = 0; i < 10 && !next; i++) { const d = addDays(today, i), l = s.events.filter(e => SPORTLESS(e) && e.kind !== 'eval' && e.start && occursOn(e, d) && (i > 0 || e.start > cur)).sort((a, b) => a.start.localeCompare(b.start)); if (l.length) next = { e: l[0], i, d }; }
  for (let i = 0; i < 45 && !exam; i++) { const d = addDays(today, i), l = s.events.filter(e => e.kind === 'eval' && occursOn(e, d)); if (l.length) exam = { e: l[0], i, d }; }
  return { next, exam };
}
export const rel = i => i === 0 ? "aujourd'hui" : i === 1 ? 'demain' : `dans ${i} j`;

// ---------- coiffeur (rappel facultatif) ----------
const sexKey = () => (get().profile.sex === 'fille' ? 'girl' : 'boy');
export async function cutInfo() {
  const p = get().profile; if (!p.lastCut) { ui.cutInfo = null; return null; }
  if (!ui.cutAvg) ui.cutAvg = await api.haircutAvg(sexKey()).catch(() => ({ days: DEFAULT_AVG[sexKey()], n: 0 }));
  return ui.cutInfo = { remind: iso(addDays(parse(p.lastCut), ui.cutAvg.days)), planned: p.nextCut, avg: ui.cutAvg.days };
}
export async function cutDone() {
  const p = get().profile, today = iso(new Date());
  if (p.lastCut) { const d = Math.round((parse(today) - parse(p.lastCut)) / 864e5); if (d > 7 && d < 400) api.haircutLog(sexKey(), d).catch(() => {}); }
  p.lastCut = today; p.nextCut = null; ui.cutAvg = null; saveNow(); Sound.play('success'); await cutInfo(); toast('✂️ Noté ! Je te rappellerai à la bonne période.'); ctx.render();
}
export function virtualEvents() {
  const out = [], c = ui.cutInfo; if (!c) return out;
  if (c.planned) out.push({ id: 'cut-plan', cat: 'perso', title: '✂️ Coiffeur (prévu)', date: c.planned, repeat: 'none', virtual: true });
  out.push({ id: 'cut-rem', cat: 'perso', title: '✂️ Rappel coiffeur', date: c.remind, repeat: 'none', virtual: true, note: `Délai moyen : ${c.avg} j` });
  return out;
}

// ---------- rappels rapides (« à ne pas oublier ») ----------
export const pendingQuick = () => get().notes.filter(n => n.quick && !n.stop && (!n.date || n.date <= iso(new Date())));
export function addQuick(text, date) { const t = text.trim(); if (!t) return false; get().notes.push({ id: uid(), mode: 'note', title: t, body: '', date: date || '', quick: true, created: Date.now() }); save(); return true; }
export function doneQuick(id) { const n = get().notes.find(x => x.id === id); if (n) { n.stop = true; save(); } }
export function reminderTime(dateStr) {
  const p = get().profile;
  if (p.quickMode === 'after-class') { const d = parse(dateStr); const ends = get().events.filter(e => e.cat === 'pro' && e.end && occursOn(e, d)).map(e => e.end).sort(); if (ends.length) return ends[ends.length - 1]; }
  return p.quickTime || '17:00';
}
export async function tick() {
  const s = get(); if (!s.profile.onboarded) return;
  const now = new Date(), today = iso(now), hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const due = s.notes.filter(n => n.date === today && n.quick && !n.stop && !s.notified['n' + n.id + today]);
  if (due.length && hm >= reminderTime(today)) { due.forEach(n => s.notified['n' + n.id + today] = 1); notify('À ne pas oublier', due.map(n => n.title).join(' · ')); saveNow(); }
  const eve = s.settings.evening || '18:30';
  if (hm >= eve && !s.notified['eve' + today]) { const pend = s.notes.filter(n => n.quick && !n.date && !n.stop); if (pend.length) { s.notified['eve' + today] = 1; notify('Ce soir, à ne pas oublier', pend.map(n => n.title).join(' · ')); saveNow(); } }
  const ci = await cutInfo(); if (ci && today >= ci.remind && !s.notified['cut' + ci.remind]) { s.notified['cut' + ci.remind] = 1; notify('✂️ Coiffeur', `Ça fait un moment ! Délai moyen : ${ci.avg} jours.`); saveNow(); }
  const imp = ui.ann.filter(a => a.imp && !a.mine && a.t > (s.settings.annNotified || 0));
  if (imp.length) { s.settings.annNotified = Math.max(...imp.map(a => a.t)); saveNow(); notify('📢 Annonce importante', `${imp[0].code} : ${imp[0].title || imp[0].text.slice(0, 60)}`); }
}

// ---------- classes ----------
export const myClasses = () => Object.values(get().classes || {});
export const evOfGroup = (c, g = c.grp) => (c.events || []).filter(e => !g || e.grp.includes('*') || e.grp.includes(g));
export function syncClassToSched(c) {
  const s = get(), src = 'class:' + c.id;
  s.events = s.events.filter(e => e.source !== src);
  if (c.use && c.id) evOfGroup(c).forEach(e => s.events.push({ id: 'c' + c.id.slice(0, 6) + e.id, cat: 'pro', title: e.title, date: e.date, start: e.start, end: e.end, repeat: e.repeat, kind: e.kind === 'cours' ? '' : e.kind, need: e.room || '', source: src, cgrp: e.grp }));
}
const evSummary = e => { const d = parse(e.date); return `${DAYS[(d.getDay() + 6) % 7]} ${d.getDate()}/${d.getMonth() + 1}${e.start ? ' · ' + e.start + (e.end ? '–' + e.end : '') : ''}`; };
export function diffSummary(a, b) {
  const k = e => e.title + '|' + e.date + '|' + e.start, A = new Map(a.map(e => [e.id, e])), B = new Map(b.map(e => [e.id, e])), out = [];
  b.forEach(e => { const o = A.get(e.id); if (!o) out.push(`＋ ${e.title} · ${evSummary(e)}`); else if (k(o) !== k(e) || o.end !== e.end || o.kind !== e.kind || o.room !== e.room || o.grp.join() !== e.grp.join()) out.push(`✎ ${e.title} → ${evSummary(e)}`); });
  a.forEach(e => { if (!B.has(e.id)) out.push(`－ ${e.title} · ${evSummary(e)}`); });
  return out;
}
export async function loadClassUpdates() {
  if (!online() || !get().profile.token) return;
  const s = get(); let srv; try { srv = await api.myClasses(myClasses().filter(c => c.use).map(c => c.id)); } catch { return; }
  for (const c of srv) {
    const loc = s.classes[c.id]; if (!loc) continue; loc.jcode = c.jcode || loc.jcode;
    if (c.ver > (loc.ver || 0)) {
      try {
        const f = await api.classGet(c.id, true), mine = (f.groups || []).includes(loc.grp) || !loc.grp, lines = diffSummary(evOfGroup({ events: loc.events, grp: loc.grp }), evOfGroup({ events: f.events, grp: loc.grp }));
        Object.assign(loc, { code: f.code, name: f.name, groups: f.groups, events: f.events, ver: f.ver, owner: f.owner }); syncClassToSched(loc);
        if (lines.length && mine && loc.use) { s.classLog = [{ key: c.id + ':' + f.ver, code: f.code, lines, t: Date.now() }, ...(s.classLog || [])].slice(0, 20); }
        save();
      } catch { /* on réessaiera */ }
    }
  }
  ui.classUps = (s.classLog || []).filter(x => !(s.dismissed || []).includes(x.key));
}
export function dismissLog(key) { const s = get(); s.dismissed = [...(s.dismissed || []).slice(-100), key]; ui.classUps = ui.classUps.filter(x => x.key !== key); save(); }
export async function loadClassFeed() { if (!online() || !get().profile.token) return; try { ui.cfeed = await api.classFeed(); } catch { /* */ } }
export const pollFor = ev => { if (!ev.source?.startsWith('class:')) return null; const cid = ev.source.slice(6); return (ui.cfeed.polls || []).find(p => p.classId === cid && p.eventKey === ev.title); };
export const notesFor = ev => { if (!ev.source?.startsWith('class:')) return []; const cid = ev.source.slice(6); return (ui.cfeed.notes || []).filter(n => n.classId === cid && n.eventKey === ev.title); };

// ---------- annonces ----------
const ANN_KEY = 're-uuind:ann';
export function annCache() { if (!ui.annLoaded) { try { ui.ann = JSON.parse(localStorage.getItem(ANN_KEY) || '[]'); } catch { ui.ann = []; } ui.annLoaded = true; } return ui.ann; }
export async function loadAnn() {
  annCache(); if (!online() || !get().profile.token) return;
  try { ui.ann = await api.annList(0); try { localStorage.setItem(ANN_KEY, JSON.stringify(ui.ann.slice(0, 60))); } catch { /* */ } ctx.renderTabs(); } catch { /* */ }
}
export const annUnread = () => annCache().filter(a => !a.mine && a.t > (get().settings.annSeen || 0)).length;
export function markAnnSeen() { const s = get(); const t = Math.max(0, ...annCache().map(a => a.t)); if (t > (s.settings.annSeen || 0)) { s.settings.annSeen = t; saveNow(); ctx.renderTabs(); } }

// ---------- emploi du temps perso (lien ADE / iCal) ----------
export function parseICS(txt) {
  const lines = txt.replace(/\r/g, '').replace(/\n[ \t]/g, '').split('\n'), out = []; let cur = null;
  const dt = v => { const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/); if (!m) return null; if (m[7]) { const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); return { date: iso(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }; } return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : '' }; };
  const unesc = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') cur = {}; else if (l === 'END:VEVENT') { if (cur?.s && cur.title) out.push(cur); cur = null; }
    else if (cur) { const i = l.indexOf(':'); if (i < 0) continue; const name = l.slice(0, i).split(';')[0], v = l.slice(i + 1);
      if (name === 'SUMMARY') cur.title = unesc(v); else if (name === 'LOCATION') cur.note = unesc(v); else if (name === 'DTSTART') cur.s = dt(v); else if (name === 'DTEND') cur.e = dt(v);
      else if (name === 'RRULE') { const f = (v.match(/FREQ=(\w+)/) || [])[1]; cur.repeat = { WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }[f] || 'none'; } }
  }
  return out.slice(0, 1500).map(e => ({ id: uid(), title: e.title.slice(0, 80), date: e.s.date, start: e.s.time, end: e.e && e.e.date === e.s.date ? e.e.time : '', repeat: e.repeat || 'none', need: (e.note || '').slice(0, 60) }));
}
export async function syncIcs(force) {
  const s = get(), sub = s.settings.ics; if (!sub?.url || !online() || !s.profile.token) return;
  if (!force && Date.now() - (sub.t || 0) < 2 * 3600e3) return;
  try {
    const list = parseICS(await api.icsText(sub.url)); if (!list.length) throw new Error('aucun cours trouvé');
    s.events = s.events.filter(e => e.source !== 'ics');
    list.forEach(e => { const id = 'i' + hashStr(e.title + e.date + e.start); s.events.push({ ...e, id, cat: 'pro', source: 'ics', kind: /exam|[ée]val|contr[ôo]le|\bDS\b|\bCC\b|partiel/i.test(e.title) ? 'eval' : '' }); });
    sub.t = Date.now(); sub.n = list.length; sub.err = ''; save(); ctx.render(); return list.length;
  } catch (er) { sub.err = er.message; sub.t = Date.now(); save(); if (force) throw er; }
}

// ---------- compte ----------
export async function ensureAccount() { const p = get().profile; if (!p.handle || !p.pwk) return; try { if (!p.token) { const r = await api.register(p.handle, p.emoji, p.pwk); if (r.token) { p.token = r.token; saveNow(); } } if (p.avatar && !p.avatarSynced) { await api.setAvatar(p.avatar); p.avatarSynced = true; saveNow(); } } catch { /* hors-ligne */ } }
