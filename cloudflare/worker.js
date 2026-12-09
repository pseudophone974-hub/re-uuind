// re-uuind — API Cloudflare Workers + D1 (offre gratuite suffisante pour démarrer)
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-token', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...CORS } });
const err = (m, s = 400) => json({ error: m }, s);
const rid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const clip = (s, n) => String(s ?? '').slice(0, n);
const HANDLE = /^[a-z0-9_]{2,20}$/;
const MAX_SCHEDULE = 200;
const MAX_FILE = 25 * 1024 * 1024, CHUNK = 524288, USER_QUOTA = 250 * 1024 * 1024, DAY = 86400e3;
const HEX64 = /^[0-9a-f]{64}$/, FID = /^[a-zA-Z0-9-]{8,40}$/, CONV = /^(dm:[a-z0-9_]{2,20}:[a-z0-9_]{2,20}|ch:[a-z0-9]{12}(-[0-9]{1,2})?)$/;
const okImg = (u, cap) => typeof u === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u) && u.length <= cap;

const GRP = /^[A-Za-z0-9 _.-]{1,12}$/;
function cleanGroups(g) { return [...new Set((Array.isArray(g) ? g : []).map(x => clip(x, 12).trim()).filter(x => GRP.test(x)))].slice(0, 16); }
function cleanClassEvents(list, groups) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 600).map(e => {
    let g = Array.isArray(e.grp) ? e.grp.filter(x => x === '*' || groups.includes(x)) : ['*']; if (!g.length || g.includes('*')) g = ['*'];
    return { id: clip(e.id, 24) || rid(), title: clip(e.title, 60), date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : null, start: clip(e.start, 5), end: clip(e.end, 5), repeat: ['weekly', 'monthly', 'yearly', 'none'].includes(e.repeat) ? e.repeat : 'none', kind: ['cours', 'eval', 'event'].includes(e.kind) ? e.kind : 'cours', room: clip(e.room, 40), grp: g, ...(e.ade ? { ade: 1 } : {}) };
  }).filter(e => e.title && e.date);
}
const scopeStr = (scope, groups) => { const g = (Array.isArray(scope) ? scope : []).filter(x => groups.includes(x)); return !g.length || scope.includes('*') ? '*' : ',' + g.join(',') + ','; };
function cleanSchedule(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_SCHEDULE).map(e => ({ id: clip(e.id, 20) || rid(), cat: 'pro', title: clip(e.title, 60), date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : null, start: clip(e.start, 5), end: clip(e.end, 5), repeat: ['weekly', 'monthly', 'yearly', 'none'].includes(e.repeat) ? e.repeat : 'weekly', need: clip(e.need, 60) })).filter(e => e.title && e.date);
}

// ---- emplois du temps de la fac (ADE, Hyperplanning, Google Agenda…) au format iCal ----
async function fetchIcs(u) {
  let x; try { x = new URL(u); } catch { throw Object.assign(new Error('Lien invalide'), { status: 400 }); }
  if (x.protocol !== 'https:' && x.protocol !== 'http:') throw Object.assign(new Error('Lien invalide'), { status: 400 });
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(x.hostname)) throw Object.assign(new Error('Lien refusé'), { status: 400 });
  const r = await fetch(x.href, { headers: { 'user-agent': 're-uuind/1.0 (calendrier)' }, cf: { cacheTtl: 600 } });
  if (!r.ok) throw Object.assign(new Error('Le site de la fac a répondu ' + r.status), { status: 502 });
  const t = await r.text(); if (!t.includes('BEGIN:VCALENDAR')) throw Object.assign(new Error("Ce lien ne renvoie pas un emploi du temps (iCal)"), { status: 422 });
  return t.slice(0, 3e6);
}
function icsEvents(txt, tz) {
  const lines = txt.replace(/\r/g, '').replace(/\n[ \t]/g, '').split('\n'), out = []; let cur = null;
  const fmt = new Intl.DateTimeFormat('fr-CA', { timeZone: tz || 'Indian/Reunion', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const dt = v => { const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/); if (!m) return null;
    if (m[7]) { const p = Object.fromEntries(fmt.formatToParts(new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]))).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; }
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : '' }; };
  const un = v => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') cur = {}; else if (l === 'END:VEVENT') { if (cur?.s && cur.title) out.push(cur); cur = null; }
    else if (cur) { const i = l.indexOf(':'); if (i < 0) continue; const name = l.slice(0, i).split(';')[0], v = l.slice(i + 1);
      if (name === 'SUMMARY') cur.title = un(v); else if (name === 'LOCATION') cur.room = un(v); else if (name === 'DTSTART') cur.s = dt(v); else if (name === 'DTEND') cur.e = dt(v); }
  }
  return out.slice(0, 2000).map(e => ({ title: e.title.slice(0, 60), date: e.s.date, start: e.s.time, end: e.e && e.e.date === e.s.date ? e.e.time : '', room: (e.room || '').slice(0, 40) }));
}
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
// relit les liens ADE d'une classe (au plus toutes les 2 h) et met la classe à jour pour tous ses membres
async function refreshClassFeeds(DB, cid, force) {
  const feeds = (await DB.prepare('SELECT grp,url,tz,t FROM cfeeds WHERE class_id=?').bind(cid).all()).results; if (!feeds.length) return null;
  if (!force && feeds.every(f => f.t > Date.now() - 2 * 3600e3)) return null;
  const c = await DB.prepare('SELECT groups,data FROM classes WHERE id=?').bind(cid).first(); if (!c) return null;
  const all = new Map(); let errMsg = '';
  for (const f of feeds) {
    try { for (const e of icsEvents(await fetchIcs(f.url), f.tz)) { const k = e.title + '|' + e.date + '|' + e.start; const o = all.get(k); if (o) { if (!o.grp.includes('*')) o.grp = f.grp === '*' ? ['*'] : [...new Set([...o.grp, f.grp])]; } else all.set(k, { ...e, grp: [f.grp] }); } }
    catch (er) { errMsg = er.message; }
  }
  await DB.prepare('UPDATE cfeeds SET t=? WHERE class_id=?').bind(Date.now(), cid).run();
  if (errMsg && !all.size) return { error: errMsg };
  const groups = JSON.parse(c.groups), old = JSON.parse(c.data), manual = old.filter(e => !e.ade);
  const ade = [...all.values()].map(e => ({ id: 'a' + hash(e.title + e.date + e.start), title: e.title, date: e.date, start: e.start, end: e.end, repeat: 'none', kind: /exam|[ée]val|contr[ôo]le|\bDS\b|\bCC\b|partiel/i.test(e.title) ? 'eval' : 'cours', room: e.room, grp: e.grp.includes('*') || groups.every(g => e.grp.includes(g)) ? ['*'] : e.grp.filter(g => groups.includes(g)), ade: 1 }));
  const sig = x => JSON.stringify(x.filter(e => e.ade).map(e => [e.id, e.end, e.room, e.grp.join()]).sort());
  if (sig(old) === sig(ade)) return { changed: false, n: ade.length };
  await DB.prepare('UPDATE classes SET data=?,ver=ver+1,t=? WHERE id=?').bind(JSON.stringify([...manual, ...ade]), Date.now(), cid).run();
  return { changed: true, n: ade.length };
}

export default {
  async fetch(req, env, ctx) {
    ctx = ctx || { waitUntil: p => p };
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(req.url), path = url.pathname, m = req.method, DB = env.DB;
    let body = {};
    if (m === 'POST') { try { body = await req.json(); } catch { body = {}; } }
    const token = req.headers.get('x-token') || '';
    let me = null;
    if (token) { const th = await sha(token); me = await DB.prepare('SELECT handle FROM tokens WHERE hash=?').bind(th).first().then(r => r?.handle || null); if (!me) me = await DB.prepare('SELECT handle FROM users WHERE token_hash=?').bind(th).first().then(r => r?.handle || null); }
    const need = () => { if (!me) throw Object.assign(new Error('Connexion requise'), { status: 401 }); return me; };
    try {
      // --- comptes : pseudo + mot de passe. Le mot de passe est dérivé (PBKDF2) sur l'appareil : le serveur ne voit jamais le vrai mot de passe ---
      let mt;
      const follows = async (a, b) => !!(await DB.prepare('SELECT 1 x FROM follows WHERE follower=? AND followee=?').bind(a, b).first());
      // anti-bot : 3 essais libres, puis attente de 1 min, 5 min, 15 min (par pseudo, et plus large par adresse)
      const ip = req.headers.get('cf-connecting-ip') || 'x', wait = n => n >= 5 ? 900e3 : n === 4 ? 300e3 : n === 3 ? 60e3 : 0;
      const gate = async (k, lim) => { const r = await DB.prepare('SELECT n,t FROM attempts WHERE k=?').bind(k).first(); if (!r || Date.now() - r.t > 3600e3) return 0; const left = r.t + wait(Math.max(0, r.n - lim)) - Date.now(); return left > 0 ? left : 0; };
      const fail = async k => { const r = await DB.prepare('SELECT n,t FROM attempts WHERE k=?').bind(k).first(), n = r && Date.now() - r.t < 3600e3 ? r.n + 1 : 1; await DB.prepare('INSERT INTO attempts(k,n,t) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n,t=excluded.t').bind(k, n, Date.now()).run(); };
      const lockMsg = ms => err(`Trop d'essais. Réessaie dans ${ms >= 60e3 ? Math.ceil(ms / 60e3) + ' min' : Math.ceil(ms / 1e3) + ' s'}.`, 429);
      const newToken = async handle => { const t = rid() + rid() + rid(); await DB.prepare('INSERT INTO tokens(hash,handle,t) VALUES(?,?,?)').bind(await sha(t), handle, Date.now()).run(); return t; };
      if (path === '/register' && m === 'POST') {
        const handle = clip(body.handle, 20).toLowerCase(); if (!HANDLE.test(handle)) return err('Pseudo invalide');
        if (!HEX64.test(body.pw || '')) return err('Mot de passe invalide');
        const ex = await DB.prepare('SELECT handle,pw_hash FROM users WHERE handle=?').bind(handle).first();
        if (ex && ex.pw_hash) { const lk = Math.max(await gate('u:' + handle, 0), await gate('ip:' + ip, 7)); if (lk) return lockMsg(lk); }
        if (ex) { if (ex.pw_hash && ex.pw_hash === await sha(body.pw)) { await DB.prepare('DELETE FROM attempts WHERE k=?').bind('u:' + handle).run(); return json({ handle, token: await newToken(handle) }); } if (me === handle) { await DB.prepare('UPDATE users SET pw_hash=? WHERE handle=? AND pw_hash IS NULL').bind(await sha(body.pw), handle).run(); return json({ handle, token }); } if (ex.pw_hash) { await fail('u:' + handle); await fail('ip:' + ip); } return err('Ce pseudo est déjà pris', 409); }
        await DB.prepare('INSERT INTO users(handle,emoji,token_hash,created,pw_hash) VALUES(?,?,?,?,?)').bind(handle, clip(body.emoji, 8) || '🙂', '', Date.now(), await sha(body.pw)).run();
        return json({ handle, token: await newToken(handle) });
      }
      if (path === '/login' && m === 'POST') {
        const handle = clip(body.handle, 20).toLowerCase(), u = await DB.prepare('SELECT pw_hash,emoji,avatar FROM users WHERE handle=?').bind(handle).first();
        const lk = Math.max(await gate('u:' + handle, 0), await gate('ip:' + ip, 7)); if (lk) return lockMsg(lk);
        if (!u || !HEX64.test(body.pw || '') || u.pw_hash !== await sha(body.pw)) { await fail('u:' + handle); await fail('ip:' + ip); return err('Pseudo ou mot de passe incorrect', 401); }
        await DB.prepare('DELETE FROM attempts WHERE k=?').bind('u:' + handle).run();
        return json({ handle, token: await newToken(handle), emoji: u.emoji, avatar: u.avatar });
      }
      if (path === '/ping' && m === 'POST') { need(); await DB.prepare('UPDATE users SET seen=? WHERE handle=?').bind(Date.now(), me).run(); return json({ ok: 1 }); }
      // --- synchro de toutes les données entre appareils (instantané JSON) ---
      if (path === '/sync' && m === 'GET') { const who = need(), r = await DB.prepare('SELECT data,t FROM snap WHERE handle=?').bind(who).first(); if (url.searchParams.get('meta')) return json({ t: r?.t || 0 }); return json(r ? { t: r.t, data: r.data } : { t: 0, data: null }); }
      if (path === '/sync' && m === 'POST') {
        const who = need(), d = typeof body.data === 'string' ? body.data : ''; if (d.length > 1.8e6) return err('Données trop volumineuses pour la synchro', 413);
        const t = Date.now(); await DB.prepare('INSERT INTO snap(handle,data,t) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET data=excluded.data, t=excluded.t').bind(who, d, t).run(); return json({ t });
      }
      // --- fichiers (blocs de 768 Ko dans D1, 25 Mo max ; au-delà : envoi direct d'appareil à appareil) ---
      if (path === '/files/init' && m === 'POST') {
        const who = need(), id = clip(body.id, 40), size = +body.size, n = Math.ceil(size / CHUNK); if (!FID.test(id) || !(size > 0) || size > MAX_FILE) return err('Fichier trop gros pour le cloud (25 Mo max) — utilise l\'envoi direct');
        await DB.batch([DB.prepare('DELETE FROM fchunks WHERE fid IN (SELECT id FROM files WHERE kind=? AND t<?)').bind('msg', Date.now() - 30 * DAY), DB.prepare('DELETE FROM files WHERE kind=? AND t<?').bind('msg', Date.now() - 30 * DAY)]);
        const used = (await DB.prepare('SELECT COALESCE(SUM(size),0) s FROM files WHERE owner=? AND id<>?').bind(who, id).first()).s; if (used + size > USER_QUOTA) return err('Quota cloud atteint (250 Mo) — supprime d\'anciens fichiers', 413);
        await DB.batch([DB.prepare('DELETE FROM fchunks WHERE fid=?').bind(id), DB.prepare('INSERT INTO files(id,owner,name,size,mime,n,kind,t) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,size=excluded.size,mime=excluded.mime,n=excluded.n,t=excluded.t WHERE owner=?').bind(id, who, clip(body.name, 120), size, clip(body.mime, 80), n, body.kind === 'doc' ? 'doc' : 'msg', Date.now(), who)]);
        return json({ n, chunk: CHUNK });
      }
      if ((mt = path.match(/^\/files\/([a-zA-Z0-9-]{8,40})\/(\d+)$/)) && m === 'POST') { // bloc en base64 (stocké tel quel : aucun calcul côté Worker)
        const who = need(), f = await DB.prepare('SELECT owner,n FROM files WHERE id=?').bind(mt[1]).first(); if (!f || f.owner !== who) return err('Introuvable', 404);
        const d = typeof body.d === 'string' ? body.d : '', i = +mt[2]; if (i >= f.n || !d || d.length > 720000 || !/^[A-Za-z0-9+/=]+$/.test(d)) return err('Bloc invalide');
        await DB.prepare('INSERT OR REPLACE INTO fchunks(fid,i,data) VALUES(?,?,?)').bind(mt[1], i, d).run(); return json({ ok: 1 });
      }
      if ((mt = path.match(/^\/files\/([a-zA-Z0-9-]{8,40})$/)) && m === 'GET') {
        need(); const f = await DB.prepare('SELECT name,size,mime,n FROM files WHERE id=?').bind(mt[1]).first(); if (!f) return err('Fichier expiré ou introuvable', 404); return json(f);
      }
      if ((mt = path.match(/^\/files\/([a-zA-Z0-9-]{8,40})\/(\d+)$/)) && m === 'GET') {
        need(); const c = await DB.prepare('SELECT data FROM fchunks WHERE fid=? AND i=?').bind(mt[1], +mt[2]).first(); if (!c) return err('Bloc introuvable', 404); return json({ d: c.data });
      }
      // --- messages : messages privés (dm:a:b) et salons (ch:nom), façon Slack ---
      const CODE_AL = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      const mkCode = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), v => CODE_AL[v % CODE_AL.length]).join('');
      const codeOf = async who => { let r = await DB.prepare('SELECT code FROM fcodes WHERE handle=?').bind(who).first(); if (r) return r.code; for (let i = 0; i < 8; i++) { const c = mkCode(6); try { await DB.prepare('INSERT INTO fcodes(handle,code) VALUES(?,?)').bind(who, c).run(); return c; } catch { /* code déjà pris */ } } throw new Error('Réessaie'); };
      const jcodeOf = async cid => { const r = await DB.prepare('SELECT code FROM cjoin WHERE class_id=?').bind(cid).first(); if (r) return r.code; for (let i = 0; i < 8; i++) { const c = mkCode(6); try { await DB.prepare('INSERT INTO cjoin(code,class_id) VALUES(?,?)').bind(c, cid).run(); return c; } catch { /* pris */ } } return ''; };
      const shareClass = async (a, b) => !!(await DB.prepare('SELECT 1 x FROM (SELECT class_id c FROM members WHERE user=? UNION SELECT id FROM classes WHERE owner=?) p JOIN (SELECT class_id c FROM members WHERE user=? UNION SELECT id FROM classes WHERE owner=?) q ON p.c=q.c LIMIT 1').bind(a, a, b, b).first());
      const isFriend = async (a, b) => (await follows(a, b)) && (await follows(b, a));
      const canTalk = async (a, b) => a !== b && ((await isFriend(a, b)) || (await shareClass(a, b)));
      const chanOk = async (who, conv) => (await myChannels(who)).includes(conv);
      const myChannels = async who => {
        const rows = (await DB.prepare('SELECT c.id,c.groups,c.owner,m.grp FROM classes c LEFT JOIN members m ON m.class_id=c.id AND m.user=? WHERE c.owner=? OR m.user=?').bind(who, who, who).all()).results, out = [];
        for (const c of rows) { out.push('ch:' + c.id); const g = JSON.parse(c.groups); g.forEach((x, i) => { if (c.owner === who || c.grp === x) out.push('ch:' + c.id + '-' + i); }); }
        return out;
      };
      if (path === '/messages' && m === 'POST') {
        const who = need(), conv = clip(body.conv, 60); if (!CONV.test(conv)) return err('Conversation invalide');
        if (conv.startsWith('dm:') && !conv.split(':').slice(1).includes(who)) return err('Interdit', 403);
        const text = clip(body.text, 4000), f = body.file && FID.test(body.file.id || '') ? body.file : null; if (!text.trim() && !f) return err('Message vide');
        if (conv.startsWith('dm:')) { const other = conv.split(':').slice(1).find(x => x !== who); if (!(await DB.prepare('SELECT 1 x FROM users WHERE handle=?').bind(other).first())) return err('Utilisateur introuvable', 404); if (!(await canTalk(who, other))) return err("Ajoute cette personne avec son code ami pour lui écrire", 403); }
        else if (!(await chanOk(who, conv))) return err('Discussion réservée aux membres de la classe', 403);
        const id = rid(), t = Date.now(); await DB.prepare('INSERT INTO msgs(id,conv,sender,t,text,fid,fname,fsize,fmime,p2p) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id, conv, who, t, text, f?.id || null, clip(f?.name, 120), f ? +f.size || 0 : null, clip(f?.mime, 80), f?.p2p ? 1 : 0).run();
        if (Math.random() < 0.05) await DB.prepare('DELETE FROM msgs WHERE t<?').bind(t - 90 * DAY).run();
        return json({ id, t });
      }
      if (path === '/inbox' && m === 'GET') {
        const who = need(), since = Math.max(0, +url.searchParams.get('since') || 0), chs = await myChannels(who);
        const r = await DB.prepare(`SELECT * FROM msgs WHERE t>=? AND (conv LIKE ? OR conv LIKE ?${chs.length ? ` OR conv IN (${chs.map(() => '?').join(',')})` : ''}) ORDER BY t ASC LIMIT 300`).bind(since, `dm:${who}:%`, `dm:%:${who}`, ...chs).all();
        return json(r.results.map(x => ({ id: x.id, conv: x.conv, from: x.sender, t: x.t, text: x.text, file: x.fid ? { id: x.fid, name: x.fname, size: x.fsize, mime: x.fmime, p2p: !!x.p2p } : null })));
      }
      // --- signalisation pour les transferts directs (WebRTC) ---
      if (path === '/signal' && m === 'POST') {
        const who = need(), to = clip(body.to, 20); if (!HANDLE.test(to)) return err('Destinataire invalide'); if (!(await canTalk(who, to))) return err('Interdit', 403);
        await DB.prepare('DELETE FROM sig WHERE t<?').bind(Date.now() - 300e3).run();
        await DB.prepare('INSERT INTO sig(to_user,from_user,t,data) VALUES(?,?,?,?)').bind(to, who, Date.now(), clip(JSON.stringify(body.data), 12000)).run(); return json({ ok: 1 });
      }
      if (path === '/signal' && m === 'GET') {
        const who = need(), r = await DB.prepare('SELECT id,from_user,data FROM sig WHERE to_user=? ORDER BY id ASC LIMIT 100').bind(who).all();
        if (r.results.length) await DB.prepare('DELETE FROM sig WHERE to_user=? AND id<=?').bind(who, r.results[r.results.length - 1].id).run();
        return json(r.results.map(x => ({ from: x.from_user, data: JSON.parse(x.data) })));
      }
      // --- amis : on ne se trouve que par code ami ou dans une même classe. Aucune liste publique. ---
      if (path === '/me/code' && m === 'GET') { return json({ code: await codeOf(need()) }); }
      if (path === '/friends/add' && m === 'POST') {
        const who = need(), code = clip(body.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, '');
        const k = 'fa:' + who, lock = await gate(k, 5); if (lock) return lockMsg(lock);
        const r = code.length === 6 ? await DB.prepare('SELECT f.handle,u.emoji,u.avatar FROM fcodes f JOIN users u ON u.handle=f.handle WHERE f.code=?').bind(code).first() : null;
        if (!r) { await fail(k); return err('Code ami introuvable', 404); }
        if (r.handle === who) return err("C'est ton propre code");
        await DB.batch([DB.prepare('INSERT OR IGNORE INTO follows VALUES(?,?)').bind(who, r.handle), DB.prepare('INSERT OR IGNORE INTO follows VALUES(?,?)').bind(r.handle, who)]);
        return json({ handle: r.handle, emoji: r.emoji, avatar: r.avatar });
      }
      if (path === '/friends' && m === 'GET') {
        const who = need();
        return json((await DB.prepare('SELECT u.handle,u.emoji,u.avatar,u.seen FROM follows a JOIN follows b ON a.followee=b.follower AND a.follower=b.followee JOIN users u ON u.handle=a.followee WHERE a.follower=? ORDER BY u.handle').bind(who).all()).results);
      }
      if (path === '/friends/remove' && m === 'POST') {
        const who = need(), h = clip(body.handle, 20); await DB.batch([DB.prepare('DELETE FROM follows WHERE (follower=? AND followee=?) OR (follower=? AND followee=?)').bind(who, h, h, who)]); return json({ ok: true });
      }
      if ((mt = path.match(/^\/users\/([a-z0-9_]+)$/)) && m === 'GET') {
        const h = mt[1], who = need(); if (h !== who && !(await canTalk(who, h))) return err('Profil privé', 403);
        const u = await DB.prepare('SELECT handle,emoji,avatar,seen FROM users WHERE handle=?').bind(h).first(); if (!u) return err('Introuvable', 404);
        const fr = await isFriend(who, h); return json({ ...u, seen: fr || h === who ? u.seen : 0, friend: fr });
      }
      if (path === '/me/delete' && m === 'POST') {
        const who = need(), lk = x => '%' + x.replace(/[\\%_]/g, '\\$&') + '%';
        const run = (sql, ...a) => DB.prepare(sql).bind(...a).run();
        const mine = (await DB.prepare('SELECT id FROM posts WHERE user=?').bind(who).all()).results;
        for (const p of mine) await run('DELETE FROM likes WHERE post_id=?', p.id);
        const fl = (await DB.prepare('SELECT id FROM files WHERE owner=?').bind(who).all()).results;
        for (const f of fl) await run('DELETE FROM fchunks WHERE fid=?', f.id);
        for (const c of (await DB.prepare('SELECT id FROM classes WHERE owner=?').bind(who).all()).results) {
          const nx = await DB.prepare('SELECT user FROM members WHERE class_id=? AND user<>? ORDER BY t LIMIT 1').bind(c.id, who).first();
          if (nx) await run('UPDATE classes SET owner=? WHERE id=?', nx.user, c.id);
          else { await run('DELETE FROM cfeeds WHERE class_id=?', c.id); await run('DELETE FROM props WHERE class_id=?', c.id); await run('DELETE FROM cnotes WHERE class_id=?', c.id); await run('DELETE FROM ann WHERE class_id=?', c.id); await run('DELETE FROM cjoin WHERE class_id=?', c.id); await run('DELETE FROM members WHERE class_id=?', c.id); await run('DELETE FROM classes WHERE id=?', c.id); }
        }
        for (const [sql, ...a] of [['DELETE FROM posts WHERE user=?', who], ['DELETE FROM ann WHERE author=?', who], ['DELETE FROM fcodes WHERE handle=?', who], ['DELETE FROM likes WHERE user=?', who], ['DELETE FROM votes WHERE user=?', who], ['DELETE FROM follows WHERE follower=? OR followee=?', who, who], ['DELETE FROM freqs WHERE from_u=? OR to_u=?', who, who], ['DELETE FROM members WHERE user=?', who], ['DELETE FROM cnotes WHERE user=?', who], ['DELETE FROM props WHERE author=?', who], ['DELETE FROM files WHERE owner=?', who], ['DELETE FROM msgs WHERE sender=? OR conv LIKE ? ESCAPE \'\\\' OR conv LIKE ? ESCAPE \'\\\'', who, 'dm:' + who.replace(/_/g, '\\_') + ':%', 'dm:%:' + who.replace(/_/g, '\\_')], ['DELETE FROM sig WHERE to_user=? OR from_user=?', who, who], ['DELETE FROM snap WHERE handle=?', who], ['DELETE FROM tokens WHERE handle=?', who], ['DELETE FROM users WHERE handle=?', who]]) await run(sql, ...a);
        return json({ ok: true });
      }
      if (path === '/me/avatar' && m === 'POST') {
        const who = need(); if (!okImg(body.avatar, 60000)) return err('Photo invalide ou trop lourde');
        await DB.prepare('UPDATE users SET avatar=? WHERE handle=?').bind(body.avatar, who).run(); return json({ ok: true });
      }
      if (path === '/me/share' && m === 'POST') {
        const who = need(); const sched = body.schedule ? JSON.stringify(cleanSchedule(body.schedule)) : null;
        await DB.prepare(sched ? 'UPDATE users SET share=?, schedule=? WHERE handle=?' : 'UPDATE users SET share=? WHERE handle=?').bind(...(sched ? [body.share ? 1 : 0, sched, who] : [body.share ? 1 : 0, who])).run();
        return json({ ok: true });
      }
      // --- classes : emplois du temps partagés par groupe (ex. GCCB1, groupes A1 A2 B1 B2) ---
      const classOf = async id => { const c = await DB.prepare('SELECT * FROM classes WHERE id=?').bind(clip(id, 16)).first(); if (!c) throw Object.assign(new Error('Classe introuvable'), { status: 404 }); c.groups = JSON.parse(c.groups); c.events = JSON.parse(c.data); delete c.data; return c; };
      const memberOf = async (cid, who) => (await DB.prepare('SELECT grp FROM members WHERE class_id=? AND user=?').bind(cid, who).first())?.grp;
      const friends = async (a, b) => (await follows(a, b)) && (await follows(b, a));
      if (path === '/classes' && m === 'POST') {
        const who = need(), code = clip(body.code, 20).trim(), groups = cleanGroups(body.groups); if (!code) return err('Donne un nom court à la classe (ex : GCCB1)');
        const n = await DB.prepare('SELECT COUNT(*) c FROM classes WHERE owner=?').bind(who).first(); if (n.c >= 30) return err('30 classes maximum');
        const id = rid(), ev = cleanClassEvents(body.events, groups);
        await DB.prepare('INSERT INTO classes(id,code,name,groups,owner,data,ver,t) VALUES(?,?,?,?,?,?,1,?)').bind(id, code, clip(body.name, 80), JSON.stringify(groups), who, JSON.stringify(ev), Date.now()).run();
        return json({ id, ver: 1, jcode: await jcodeOf(id) });
      }
      if (path === '/me/classes' && m === 'GET') {
        const who = need();
        const q = () => DB.prepare(`SELECT c.id,c.code,c.name,c.groups,c.owner,c.ver,c.t,m.grp,(SELECT COUNT(*) FROM cfeeds f WHERE f.class_id=c.id) ade FROM classes c LEFT JOIN members m ON m.class_id=c.id AND m.user=? WHERE c.owner=? OR m.user=? ORDER BY c.t DESC`).bind(who, who, who).all();
        let r = await q(); const on = new Set((url.searchParams.get('on') || '').split(',').filter(Boolean)); const ad = r.results.filter(c => c.ade && on.has(c.id));
        if (ad.length) ctx.waitUntil((async () => { for (const c of ad.slice(0, 5)) await refreshClassFeeds(DB, c.id).catch(() => null); })());
        const out = []; for (const c of r.results) out.push({ ...c, groups: JSON.parse(c.groups), ade: c.ade > 0, jcode: await jcodeOf(c.id) });
        return json(out);
      }
      if ((mt = path.match(/^\/join\/([A-Za-z0-9]{6})$/)) && m === 'GET') {
        const who = need(), k = 'jn:' + who, lock = await gate(k, 5); if (lock) return lockMsg(lock);
        const r = await DB.prepare('SELECT class_id FROM cjoin WHERE code=?').bind(mt[1].toUpperCase()).first();
        if (!r) { await fail(k); return err('Code de classe introuvable', 404); }
        const c = await classOf(r.class_id), n = await DB.prepare('SELECT COUNT(*) c FROM members WHERE class_id=?').bind(c.id).first(), fd = await DB.prepare('SELECT COUNT(*) c FROM cfeeds WHERE class_id=?').bind(c.id).first();
        return json({ ...c, members: n.c, myGrp: await memberOf(c.id, who) || null, mine: c.owner === who, ade: fd.c > 0 });
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/members$/)) && m === 'GET') {
        const who = need(), c = await classOf(mt[1]); if (c.owner !== who && !(await memberOf(c.id, who))) return err('Réservé aux membres', 403);
        const r = (await DB.prepare('SELECT u.handle,u.emoji,u.avatar,m.grp FROM members m JOIN users u ON u.handle=m.user WHERE m.class_id=? ORDER BY u.handle').bind(c.id).all()).results;
        const o = await DB.prepare('SELECT handle,emoji,avatar FROM users WHERE handle=?').bind(c.owner).first();
        return json([...(o && !r.some(x => x.handle === o.handle) ? [{ ...o, grp: null }] : []), ...r].map(x => ({ ...x, owner: x.handle === c.owner })));
      }
      // --- annonces de classe : visibles seulement par l'audience choisie (toute la classe ou un groupe) ---
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/ann$/)) && m === 'POST') {
        const who = need(), c = await classOf(mt[1]); if (c.owner !== who && !(await memberOf(c.id, who))) return err('Rejoins la classe avant de publier', 403);
        const text = clip(body.text, 1500).trim(), title = clip(body.title, 80).trim(), f = body.file && FID.test(body.file.id || '') ? body.file : null; if (!text && !f) return err('Annonce vide');
        const id = rid(), t = Date.now();
        await DB.prepare('INSERT INTO ann(id,class_id,scope,author,t,title,text,imp,fid,fname,fsize,fmime) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, c.id, scopeStr(body.scope, c.groups), who, t, title, text, body.imp ? 1 : 0, f?.id || null, clip(f?.name, 120), f ? +f.size || 0 : null, clip(f?.mime, 80)).run();
        if (Math.random() < 0.05) await DB.prepare('DELETE FROM ann WHERE t<?').bind(t - 90 * DAY).run();
        return json({ id, t });
      }
      if (path === '/me/ann' && m === 'GET') {
        const who = need(), since = Math.max(0, +url.searchParams.get('since') || 0);
        const mem = (await DB.prepare('SELECT c.id,c.code,c.owner,m.grp FROM classes c LEFT JOIN members m ON m.class_id=c.id AND m.user=? WHERE c.owner=? OR m.user=?').bind(who, who, who).all()).results, out = [];
        for (const c of mem) {
          const all = c.owner === who, g = ',' + (c.grp || '') + ',';
          (await DB.prepare('SELECT * FROM ann WHERE class_id=? AND t>? ORDER BY t DESC LIMIT 60').bind(c.id, since).all()).results.filter(a => all || a.scope === '*' || a.scope.includes(g)).forEach(a => out.push({ id: a.id, classId: c.id, code: c.code, scope: a.scope, author: a.author, t: a.t, title: a.title, text: a.text, imp: !!a.imp, mine: a.author === who, canDel: a.author === who || c.owner === who, file: a.fid ? { id: a.fid, name: a.fname, size: a.fsize, mime: a.fmime } : null }));
        }
        return json(out.sort((x, y) => y.t - x.t).slice(0, 100));
      }
      if ((mt = path.match(/^\/ann\/([a-z0-9]+)\/delete$/)) && m === 'POST') {
        const who = need(), a = await DB.prepare('SELECT a.author,c.owner FROM ann a JOIN classes c ON c.id=a.class_id WHERE a.id=?').bind(mt[1]).first(); if (!a) return err('Introuvable', 404);
        if (a.author !== who && a.owner !== who) return err('Interdit', 403); await DB.prepare('DELETE FROM ann WHERE id=?').bind(mt[1]).run(); return json({ ok: true });
      }
      if (path === '/ics' && m === 'GET') { need(); return new Response(await fetchIcs(url.searchParams.get('url') || ''), { headers: { ...CORS, 'content-type': 'text/calendar; charset=utf-8' } }); }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/feeds$/)) && m === 'GET') {
        const who = need(), c = await classOf(mt[1]); if (c.owner !== who) return err('Réservé au créateur', 403);
        return json((await DB.prepare('SELECT grp,url,t FROM cfeeds WHERE class_id=?').bind(c.id).all()).results);
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/feeds$/)) && m === 'POST') {
        const who = need(), c = await classOf(mt[1]); if (c.owner !== who) return err('Seul le créateur peut relier la classe à ADE', 403);
        const feeds = Object.entries(body.feeds || {}).filter(([g, u]) => (g === '*' || c.groups.includes(g)) && /^https?:\/\//.test(u || '')).slice(0, 17);
        await DB.prepare('DELETE FROM cfeeds WHERE class_id=?').bind(c.id).run();
        for (const [g, u] of feeds) await DB.prepare('INSERT INTO cfeeds VALUES(?,?,?,?,0)').bind(c.id, g, clip(u, 800), clip(body.tz, 40) || 'Indian/Reunion').run();
        if (!feeds.length) { await DB.prepare('UPDATE classes SET data=?,ver=ver+1 WHERE id=?').bind(JSON.stringify(c.events.filter(e => !e.ade)), c.id).run(); return json({ ok: true, n: 0 }); }
        if (body.read === false) return json({ ok: true, n: 0 });
        const r = await refreshClassFeeds(DB, c.id, true); if (r?.error) return err(r.error, 502);
        return json({ ok: true, n: r?.n || 0 });
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)$/)) && m === 'GET') {
        if (url.searchParams.get('sync')) ctx.waitUntil(refreshClassFeeds(DB, clip(mt[1], 16)).catch(() => {}));
        const who = need(), c = await classOf(mt[1]); const n = await DB.prepare('SELECT COUNT(*) c FROM members WHERE class_id=?').bind(c.id).first();
        const fd = await DB.prepare('SELECT COUNT(*) c FROM cfeeds WHERE class_id=?').bind(c.id).first();
        return json({ ...c, members: n.c, myGrp: await memberOf(c.id, who) || null, mine: c.owner === who, ade: fd.c > 0 });
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/update$/)) && m === 'POST') {
        const who = need(), c = await classOf(mt[1]); if (c.owner !== who) return err('Seul le créateur peut publier la version officielle — propose plutôt la modification', 403);
        const groups = body.groups ? cleanGroups(body.groups) : c.groups, ev = cleanClassEvents(body.events, groups);
        await DB.prepare('UPDATE classes SET code=?,name=?,groups=?,data=?,ver=ver+1,t=? WHERE id=?').bind(clip(body.code || c.code, 20), clip(body.name ?? c.name, 80), JSON.stringify(groups), JSON.stringify(ev), Date.now(), c.id).run();
        if (body.notify) await DB.prepare('INSERT INTO props(id,class_id,author,t,msg,data,official) VALUES(?,?,?,?,?,?,1)').bind(rid(), c.id, who, Date.now(), clip(body.msg, 200), JSON.stringify(ev)).run();
        return json({ ver: c.ver + 1 });
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/join$/)) && m === 'POST') {
        const who = need(), c = await classOf(mt[1]), g = clip(body.grp, 12); if (!c.groups.includes(g)) return err('Groupe inconnu');
        await DB.prepare('INSERT INTO members VALUES(?,?,?,?) ON CONFLICT(class_id,user) DO UPDATE SET grp=excluded.grp').bind(c.id, who, g, Date.now()).run();
        return json({ ok: true });
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/leave$/)) && m === 'POST') {
        const who = need(); await DB.prepare('DELETE FROM members WHERE class_id=? AND user=?').bind(clip(mt[1], 16), who).run(); return json({ ok: true });
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/propose$/)) && m === 'POST') {
        const who = need(), c = await classOf(mt[1]); if (c.owner === who) return err('Tu es le créateur : publie directement la mise à jour');
        if (!(await memberOf(c.id, who))) return err('Rejoins la classe avant de proposer une modification', 403);
        await DB.prepare('DELETE FROM props WHERE t<?').bind(Date.now() - 30 * DAY).run();
        await DB.prepare('INSERT INTO props(id,class_id,author,t,msg,data,official) VALUES(?,?,?,?,?,?,0)').bind(rid(), c.id, who, Date.now(), clip(body.msg, 200), JSON.stringify(cleanClassEvents(body.events, c.groups))).run();
        return json({ ok: true });
      }
      if (path === '/me/proposals' && m === 'GET') {
        const who = need(), since = +url.searchParams.get('since') || 0;
        const r = await DB.prepare(`SELECT p.*,c.code,c.owner FROM props p JOIN classes c ON c.id=p.class_id WHERE p.t>? AND p.author<>? AND (c.owner=? OR p.class_id IN (SELECT class_id FROM members WHERE user=?)) ORDER BY p.t DESC LIMIT 40`).bind(since, who, who, who).all();
        const out = [];
        for (const p of r.results) { if (p.official || await friends(who, p.author)) out.push({ id: p.id, classId: p.class_id, code: p.code, author: p.author, t: p.t, msg: p.msg, official: !!p.official, events: JSON.parse(p.data) }); }
        return json(out);
      }
      if ((mt = path.match(/^\/classes\/([a-z0-9]+)\/notes$/)) && m === 'POST') {
        const who = need(), c = await classOf(mt[1]); if (c.owner !== who && !(await memberOf(c.id, who))) return err('Rejoins la classe d\'abord', 403);
        const text = clip(body.text, 600).trim(); if (!text) return err('Note vide');
        await DB.prepare('INSERT INTO cnotes VALUES(?,?,?,?,?,?,?)').bind(rid(), c.id, scopeStr(body.scope, c.groups), clip(body.eventKey, 60), who, Date.now(), text).run();
        return json({ ok: true });
      }
      if (path === '/me/classfeed' && m === 'GET') {
        const who = need();
        const mem = (await DB.prepare(`SELECT c.id,c.code,c.owner,m.grp FROM classes c LEFT JOIN members m ON m.class_id=c.id AND m.user=? WHERE c.owner=? OR m.user=?`).bind(who, who, who).all()).results;
        const notes = [], polls = [];
        for (const c of mem) {
          const all = c.owner === who && !c.grp, g = ',' + (c.grp || '') + ',';
          const vis = sc => all || sc === '*' || sc.includes(g);
          (await DB.prepare('SELECT * FROM cnotes WHERE class_id=? ORDER BY t DESC LIMIT 60').bind(c.id).all()).results.filter(n => vis(n.scope)).forEach(n => notes.push({ id: n.id, classId: c.id, code: c.code, scope: n.scope, eventKey: n.event_key, author: n.user, t: n.t, text: n.text }));
          for (const p of (await DB.prepare("SELECT * FROM polls WHERE grp LIKE ? ORDER BY t DESC LIMIT 60").bind('c:' + c.id + ':%').all()).results) {
            const sc = p.grp.slice(2 + c.id.length + 1); if (!vis(sc)) continue;
            const v = await DB.prepare('SELECT user,v FROM votes WHERE poll_id=?').bind(p.id).all();
            polls.push({ id: p.id, classId: c.id, code: c.code, scope: sc, eventKey: p.event_key, question: p.question, author: p.creator, t: p.t, yes: v.results.filter(x => x.v).map(x => x.user), no: v.results.filter(x => !x.v).map(x => x.user) });
          }
        }
        return json({ notes, polls });
      }
      // --- votes (« on a besoin des EPI ? ») ---
      if (path === '/polls' && m === 'GET') {
        const groups = (url.searchParams.get('groups') || '').split(',').filter(g => HANDLE.test(g)).slice(0, 20); if (!groups.length) return json([]);
        const r = await DB.prepare(`SELECT * FROM polls WHERE grp IN (${groups.map(() => '?').join(',')}) ORDER BY t DESC LIMIT 100`).bind(...groups).all();
        const out = [];
        for (const p of r.results) { const v = await DB.prepare('SELECT user,v FROM votes WHERE poll_id=?').bind(p.id).all(); out.push({ id: p.id, group: p.grp, eventKey: p.event_key, question: p.question, t: p.t, yes: v.results.filter(x => x.v).map(x => x.user), no: v.results.filter(x => !x.v).map(x => x.user) }); }
        return json(out);
      }
      if (path === '/polls' && m === 'POST') {
        const who = need(); let g = clip(body.group, 20);
        if (body.classId) { const c = await classOf(body.classId); if (c.owner !== who && !(await memberOf(c.id, who))) return err('Rejoins la classe d\'abord', 403); g = 'c:' + c.id + ':' + scopeStr(body.scope, c.groups); }
        else if (g !== who) { const ok = await DB.prepare('SELECT 1 x FROM follows WHERE follower=? AND followee=?').bind(who, g).first(); if (!ok) return err('Suis ce groupe avant de poser une question', 403); }
        const id = rid(); await DB.prepare('INSERT INTO polls VALUES(?,?,?,?,?,?)').bind(id, clip(g, 120), clip(body.eventKey, 60), clip(body.question, 160), who, Date.now()).run();
        return json({ id });
      }
      if ((mt = path.match(/^\/polls\/([a-z0-9]+)\/vote$/)) && m === 'POST') {
        const who = need(), pl = await DB.prepare('SELECT grp FROM polls WHERE id=?').bind(mt[1]).first(); if (!pl) return err('Vote introuvable', 404);
        if (pl.grp.startsWith('c:')) { const cid = pl.grp.split(':')[1], c = await DB.prepare('SELECT owner FROM classes WHERE id=?').bind(cid).first(); if (!c || (c.owner !== who && !(await memberOf(cid, who)))) return err('Réservé aux membres de la classe', 403); }
        await DB.prepare('INSERT INTO votes VALUES(?,?,?) ON CONFLICT(poll_id,user) DO UPDATE SET v=excluded.v').bind(mt[1], who, body.v ? 1 : 0).run();
        return json({ ok: true });
      }
      // --- moyenne communautaire coiffeur ---
      if (path === '/stats/haircut' && m === 'GET') {
        const sex = url.searchParams.get('sex') === 'girl' ? 'girl' : 'boy';
        const r = await DB.prepare('SELECT AVG(days) a, COUNT(*) n FROM (SELECT days FROM stats WHERE sex=? ORDER BY t DESC LIMIT 500)').bind(sex).first();
        const def = sex === 'girl' ? 75 : 35;
        return json({ days: r.n >= 5 ? Math.round(r.a) : def, n: r.n });
      }
      if (path === '/stats/haircut' && m === 'POST') {
        need(); const d = Math.round(+body.days); if (!(d >= 7 && d <= 400)) return err('Valeur invalide');
        await DB.prepare('INSERT INTO stats VALUES(?,?,?)').bind(body.sex === 'girl' ? 'girl' : 'boy', d, Date.now()).run(); return json({ ok: true });
      }
      return err('Route inconnue', 404);
    } catch (e) { return err(e.message || 'Erreur', e.status || 500); }
  },
};
