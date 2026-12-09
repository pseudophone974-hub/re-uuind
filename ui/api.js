// Couche réseau. Sans URL de serveur => mode démo 100 % local (comptes fictifs).
// Avec l'URL de ton Worker Cloudflare (réglages) => vrai mode en ligne.
import { get, uid, iso, addDays, mondayOf, putBlob, getBlob } from './store.js';
import { CONFIG } from './config.js';

const DEFAULT_AVG = { boy: 35, girl: 75 }; // jours, utilisé tant que peu de données communautaires

async function http(path, method = 'GET', body) {
  const s = get();
  const r = await fetch(apiUrl().replace(/\/$/, '') + path, {
    method, headers: { 'content-type': 'application/json', 'x-token': s.profile.token || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  return r.json();
}

// ===== mode démo local =====
const MK = 're-uuind:mock';
const demoSchedule = [
  ['Maths', 0, '08:00', '10:00'], ['EPS', 0, '10:15', '12:00', 'Tenue de sport'], ['Atelier labo', 1, '09:00', '12:00', 'EPI'],
  ['Anglais', 2, '08:00', '09:30'], ['Topographie', 3, '13:30', '16:30'], ['Physique', 4, '08:00', '11:00'],
];
function mockDb() {
  let db = JSON.parse(localStorage.getItem(MK) || 'null');
  if (db) return db;
  const mon = iso(mondayOf(new Date()));
  const mkUser = (handle, emoji, color, share, seen = 0) => ({ handle, emoji, color, share, seen, followers: [], schedule: demoSchedule.map(([title, d, start, end, need]) => ({ id: uid(), cat: 'pro', title, date: iso(addDays(new Date(mon + 'T12:00'), d)), start, end, repeat: 'weekly', need })) });
  db = {
    users: { lea: mkUser('lea', '🐸', '#7fe3a0', true, 1), noah: mkUser('noah', '🦊', '#ffb36b', true, -600e3), ines: mkUser('ines', '🐙', '#ff9ec2', false, -3 * 3600e3) },
    posts: [], polls: [], likes: {}, stats: { boy: [28, 35, 42, 30, 38], girl: [60, 90, 75, 70] },
  };
  db.posts.push({ id: uid(), user: 'lea', type: 'schedule', caption: "Mon emploi du temps de BUT S1 — dispo pour tout le monde 📅", payload: db.users.lea.schedule, t: Date.now() - 3600e3, likes: 4 });
  db.posts.push({ id: uid(), user: 'noah', type: 'text', caption: "Rappel : rendu du TP de topographie vendredi !", t: Date.now() - 7200e3, likes: 2 });
  db.polls.push({ id: uid(), group: 'lea', eventKey: 'Atelier labo', question: "Pour « Atelier labo » on a besoin des EPI ?", yes: ['lea', 'noah'], no: [], t: Date.now() - 5000e3 });
  localStorage.setItem(MK, JSON.stringify(db)); return db;
}
const sv = db => localStorage.setItem(MK, JSON.stringify(db));
const wait = v => new Promise(r => setTimeout(() => r(v), 120));

const offline = () => { throw new Error('Disponible avec le compte en ligne'); };
const mock = {
  myCode: offline, friends: async () => [], friendAdd: offline, friendRemove: offline, joinLookup: offline, classMembers: async () => [], annList: async () => [], annPost: offline, annDel: offline,
  async register(handle, emoji, pw) {
    const db = mockDb();
    if (db.users[handle] && db.users[handle].pw && pw && db.users[handle].pw !== pw) throw new Error('Ce pseudo est déjà pris');
    if (!db.users[handle]) db.users[handle] = { handle, emoji, color: '#fff', share: false, followers: [], schedule: [], pw };
    sv(db); return wait({ handle, token: 'demo' });
  },
  async ping() { return {}; },
  async login(handle, pw) { const db = mockDb(), u = db.users[handle]; if (!u || !u.pw || u.pw !== pw) throw new Error('Pseudo ou mot de passe incorrect'); return wait({ handle, token: 'demo', emoji: u.emoji, avatar: u.avatar }); },
  async syncGet(meta) { const d = mockDb().snap?.[get().profile.handle] || { t: 0, data: null }; return meta ? { t: d.t } : d; },
  async syncPut(data) { const db = mockDb(), me = get().profile.handle; (db.snap ||= {})[me] = { t: Date.now(), data }; sv(db); return { t: db.snap[me].t }; },
  async fileInit(f) { const db = mockDb(); (db.files ||= {})[f.id] = { name: f.name, size: f.size, mime: f.mime, n: Math.ceil(f.size / 524288) }; sv(db); return { n: Math.ceil(f.size / 524288) }; },
  async fileChunk(id, i, d) { await putBlob(`mf:${id}:${i}`, d); return {}; },
  async fileMeta(id) { const m = mockDb().files?.[id]; if (!m) throw new Error('Fichier expiré ou introuvable'); return m; },
  async fileChunkGet(id, i) { return { d: await getBlob(`mf:${id}:${i}`) }; },
  async send(conv, text, file) {
    const db = mockDb(), me = get().profile.handle, m = { id: uid(), conv, from: me, t: Date.now(), text: text || '', file: file || null };
    if (conv.startsWith('dm:')) { const o = conv.split(':').slice(1).find(x => x !== me); if (db.users[o] && !db.users[o].followers.includes(me)) throw new Error('Suis cette personne pour lui écrire'); }
    (db.msgs ||= []).push(m); if (file) (db.files ||= {})[file.id] ||= { name: file.name, size: file.size, mime: file.mime, n: Math.ceil(file.size / 524288) }; sv(db);
    const other = conv.startsWith('dm:') ? conv.split(':').slice(1).find(x => x !== me) : null;
    if (other && db.users[other] && ['lea', 'noah', 'ines'].includes(other)) setTimeout(() => { const d2 = mockDb(); d2.msgs.push({ id: uid(), conv, from: other, t: Date.now(), text: ['👍', 'Ok merci !', 'Haha oui', 'Je regarde ça ce soir 📚'][Math.floor(Math.random() * 4)], file: null }); sv(d2); }, 1400);
    return { id: m.id, t: m.t };
  },
  async inbox(since, ch) { const me = get().profile.handle, c = new Set((ch || []).map(x => 'ch:' + x)); return (mockDb().msgs || []).filter(m => m.t >= since && (m.conv.startsWith('dm:') ? m.conv.split(':').slice(1).includes(me) : c.has(m.conv))); },
  async signalSend() { return {}; }, async signalPoll() { return []; },
  async feed() { const db = mockDb(), me = get().profile.handle; return wait(db.posts.filter(p => p.t > Date.now() - 48 * 3600e3 && (p.user === me || db.users[p.user]?.followers.includes(me))).sort((a, b) => b.t - a.t).map(p => ({ ...p, author: pub(db.users[p.user] || { handle: p.user, emoji: get().profile.emoji, avatar: get().profile.avatar, followers: [] }), liked: !!db.likes[p.id], likes: p.likes + (db.likes[p.id] ? 1 : 0) }))); },
  async users() { const db = mockDb(); return wait(Object.values(db.users).map(pub)); },
  async user(h) { const db = mockDb(); const u = db.users[h]; return wait({ ...pub(u), posts: db.posts.filter(p => p.user === h), canCopy: !!u.share && h !== get().profile.handle, followed: u.followers.includes(get().profile.handle) }); },
  async deleteAccount() { const db = mockDb(); delete db.users[get().profile.handle]; sv(db); return wait({ ok: true }); },
  async followReqs() { return wait([]); },
  async answerReq() { return wait({ ok: true }); },
  async follow(h) { const db = mockDb(), me = get().profile.handle, u = db.users[h]; const i = u.followers.indexOf(me); i < 0 ? u.followers.push(me) : u.followers.splice(i, 1); sv(db); return wait({ followed: i < 0 }); },
  async like(id) { const db = mockDb(); db.likes[id] = !db.likes[id]; sv(db); return wait({ liked: db.likes[id] }); },
  async post(p) { const db = mockDb(); const o = { id: uid(), user: get().profile.handle, likes: 0, t: Date.now(), ...p }; if (p.type === 'class') { const c = db.classes?.[p.classId]; if (!c) throw new Error('Classe introuvable'); o.payload = { classId: c.id, code: c.code, name: c.name, groups: c.groups, n: c.events.length, owner: c.owner }; } db.posts.push(o); if (p.type === 'schedule') db.users[o.user].schedule = p.payload; sv(db); return wait(o); },
  // --- classes (démo locale) ---
  async createClass(c) { const db = mockDb(), id = uid().slice(0, 12); (db.classes ||= {})[id] = { ...c, id, owner: get().profile.handle, ver: 1, t: Date.now() }; sv(db); return wait({ id, ver: 1 }); },
  async classGet(id) { const db = mockDb(), c = db.classes?.[id]; if (!c) throw new Error('Classe introuvable'); const me = get().profile.handle; return wait({ ...c, members: Object.keys(c.members || {}).length, myGrp: c.members?.[me] || null, mine: c.owner === me }); },
  async classUpdate(id, c) { const db = mockDb(), o = db.classes[id]; if (o.owner !== get().profile.handle) throw new Error('Seul le créateur peut publier la version officielle'); Object.assign(o, c, { ver: o.ver + 1, t: Date.now() }); sv(db); return wait({ ver: o.ver }); },
  async classJoin(id, grp) { const db = mockDb(), c = db.classes?.[id]; if (!c) throw new Error('Classe introuvable'); (c.members ||= {})[get().profile.handle] = grp; sv(db); return wait({ ok: true }); },
  async classLeave(id) { const db = mockDb(); delete db.classes?.[id]?.members?.[get().profile.handle]; sv(db); return wait({ ok: true }); },
  async classPropose() { return wait({ ok: true }); },
  async myClasses() { const db = mockDb(), me = get().profile.handle; return wait(Object.values(db.classes || {}).filter(c => c.owner === me || c.members?.[me]).map(({ id, code, name, groups, owner, ver, t, members }) => ({ id, code, name, groups, owner, ver, t, grp: members?.[me] || null }))); },
  async proposals() { return wait([]); },
  async classNote(classId, scope, eventKey, text) { const db = mockDb(), c = db.classes[classId]; (db.cnotes ||= []).push({ id: uid(), classId, code: c.code, scope: scope.includes('*') ? '*' : ',' + scope.join(',') + ',', eventKey, author: get().profile.handle, t: Date.now(), text }); sv(db); return wait({ ok: true }); },
  async classPoll(classId, scope, eventKey, question) { const db = mockDb(), c = db.classes[classId]; db.polls.push({ id: uid(), classId, code: c.code, scope: scope.includes('*') ? '*' : ',' + scope.join(',') + ',', eventKey, question, author: get().profile.handle, yes: [], no: [], t: Date.now() }); sv(db); return wait({ ok: true }); },
  async classFeed() { const db = mockDb(), mine = await this.myClasses(), vis = x => { const c = mine.find(k => k.id === x.classId); return c && (x.scope === '*' || !c.grp || x.scope.includes(',' + c.grp + ',')); }; return wait({ notes: (db.cnotes || []).filter(vis), polls: db.polls.filter(p => p.classId && vis(p)) }); },
  async copySchedule(h) { const db = mockDb(); const u = db.users[h]; if (!u.share) throw new Error("Cette personne n'autorise pas la copie"); return wait(u.schedule); },
  async setAvatar(av) { const db = mockDb(), me = get().profile.handle; if (db.users[me]) { db.users[me].avatar = av; sv(db); } return wait({}); },
  async setShare(share, schedule) { const db = mockDb(), me = get().profile.handle; if (db.users[me]) { db.users[me].share = share; if (schedule) db.users[me].schedule = schedule; sv(db); } return wait({}); },
  async polls(groups) { const db = mockDb(); return wait(db.polls.filter(p => groups.includes(p.group))); },
  async createPoll(group, eventKey, question) { const db = mockDb(); const p = { id: uid(), group, eventKey, question, yes: [], no: [], t: Date.now() }; db.polls.push(p); sv(db); return wait(p); },
  async vote(id, v) { const db = mockDb(), me = get().profile.handle, p = db.polls.find(x => x.id === id); p.yes = p.yes.filter(x => x !== me); p.no = p.no.filter(x => x !== me); (v ? p.yes : p.no).push(me); sv(db); return wait(p); },
  async haircutAvg(sex) { const db = mockDb(); const a = db.stats[sex] || []; return wait({ days: a.length >= 3 ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : DEFAULT_AVG[sex], n: a.length }); },
  async haircutLog(sex, days) { const db = mockDb(); (db.stats[sex] ||= []).push(days); sv(db); return wait({}); },
};
const seenOf = u => u.seen === 1 ? Date.now() : u.seen > 1 ? u.seen : u.seen < 0 ? Date.now() + u.seen : 0; // démo : lea toujours en ligne
const pub = u => { const me = get().profile.handle, f = u.followers.includes(me); return { seen: f || u.handle === me ? seenOf(u) : 0, followed: f, handle: u.handle, emoji: u.emoji, avatar: u.avatar, color: u.color, share: u.share, followers: u.followers.length }; };

const real = {
  register: (handle, emoji, pw) => http('/register', 'POST', { handle, emoji, pw }),
  login: (handle, pw) => http('/login', 'POST', { handle, pw }),
  syncGet: meta => http('/sync' + (meta ? '?meta=1' : '')), syncPut: data => http('/sync', 'POST', { data }),
  fileInit: f => http('/files/init', 'POST', f), fileChunk: (id, i, d) => http(`/files/${id}/${i}`, 'POST', { d }),
  fileMeta: id => http('/files/' + id), fileChunkGet: (id, i) => http(`/files/${id}/${i}`),
  send: (conv, text, file) => http('/messages', 'POST', { conv, text, file }),
  inbox: (since, ch) => http(`/inbox?since=${since}&ch=${(ch || []).join(',')}`),
  signalSend: (to, data) => http('/signal', 'POST', { to, data }), signalPoll: () => http('/signal'),
  ping: () => http('/ping', 'POST'),
  feed: () => http('/feed'), users: () => http('/users'), user: h => http('/users/' + encodeURIComponent(h)),
  follow: h => http(`/users/${encodeURIComponent(h)}/follow`, 'POST'), deleteAccount: () => http('/me/delete', 'POST', {}), followReqs: () => http('/me/requests'), answerReq: (h, ok) => http('/me/requests/' + encodeURIComponent(h), 'POST', { ok }), like: id => http(`/posts/${id}/like`, 'POST'),
  post: p => http('/posts', 'POST', p),
  createClass: c => http('/classes', 'POST', c), classGet: (id, sync) => http('/classes/' + id + (sync ? '?sync=1' : '')),
  classUpdate: (id, c) => http(`/classes/${id}/update`, 'POST', c), classJoin: (id, grp) => http(`/classes/${id}/join`, 'POST', { grp }),
  classLeave: id => http(`/classes/${id}/leave`, 'POST'), classPropose: (id, events, msg) => http(`/classes/${id}/propose`, 'POST', { events, msg }),
  icsText: async u => { const r = await fetch(apiUrl().replace(/\/$/, '') + '/ics?url=' + encodeURIComponent(u), { headers: { 'x-token': get().profile.token || '' } }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status); return r.text(); },
  classFeedsGet: id => http(`/classes/${id}/feeds`), classFeedsSet: (id, feeds, read = true) => http(`/classes/${id}/feeds`, 'POST', { feeds, read, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  myClasses: (on = []) => http('/me/classes?on=' + encodeURIComponent(on.join(','))), proposals: since => http('/me/proposals?since=' + (since || 0)),
  classNote: (id, scope, eventKey, text) => http(`/classes/${id}/notes`, 'POST', { scope, eventKey, text }), classFeed: () => http('/me/classfeed'),
  classPoll: (classId, scope, eventKey, question) => http('/polls', 'POST', { classId, scope, eventKey, question }),
  setAvatar: avatar => http('/me/avatar', 'POST', { avatar }),
  setBanner: banner => http('/me/banner', 'POST', { banner }),
  classSearch: q => http('/classes/search?q=' + encodeURIComponent(q)), classRequest: (id, grp) => http(`/classes/${id}/request`, 'POST', { grp }),
  myRequests: () => http('/me/requests'), reqApprove: (id, u) => http(`/classes/${id}/requests/${u}/approve`, 'POST', {}), reqReject: (id, u) => http(`/classes/${id}/requests/${u}/reject`, 'POST', {}),
  classDelete: id => http(`/classes/${id}/delete`, 'POST', {}), classDelVote: id => http(`/classes/${id}/delvote`, 'POST', {}),
  linkGet: id => http(`/classes/${id}/link`), linkSet: (id, url) => http(`/classes/${id}/link`, 'POST', { url }), invite: (id, handle) => http(`/classes/${id}/invite`, 'POST', { handle }),
  myCode: () => http('/me/code'), friends: () => http('/friends'), friendAdd: code => http('/friends/add', 'POST', { code }), friendRemove: handle => http('/friends/remove', 'POST', { handle }),
  joinLookup: code => http('/join/' + encodeURIComponent(code)), classMembers: id => http(`/classes/${id}/members`),
  annList: since => http('/me/ann?since=' + (since || 0)), annPost: (id, o) => http(`/classes/${id}/ann`, 'POST', o), annDel: id => http(`/ann/${id}/delete`, 'POST', {}),
  setShare: (share, schedule) => http('/me/share', 'POST', { share, schedule }),
  polls: groups => http('/polls?groups=' + groups.map(encodeURIComponent).join(',')),
  createPoll: (group, eventKey, question) => http('/polls', 'POST', { group, eventKey, question }),
  vote: (id, v) => http(`/polls/${id}/vote`, 'POST', { v }),
  haircutAvg: async sex => { try { return await http('/stats/haircut?sex=' + sex); } catch { return { days: DEFAULT_AVG[sex], n: 0 }; } },
  haircutLog: (sex, days) => http('/stats/haircut', 'POST', { sex, days }),
};

export const apiUrl = () => get().settings.apiUrl || CONFIG.API_URL || '';
export const online = () => !!apiUrl();
// Proxy : appelle la bonne implémentation ; hors-ligne => erreur douce
export const api = new Proxy({}, { get: (_, k) => (...a) => (online() ? real : mock)[k](...a) });
export { DEFAULT_AVG };
