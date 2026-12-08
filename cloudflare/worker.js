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
const HEX64 = /^[0-9a-f]{64}$/, FID = /^[a-zA-Z0-9-]{8,40}$/, CONV = /^(dm:[a-z0-9_]{2,20}:[a-z0-9_]{2,20}|ch:[a-z0-9_-]{2,24})$/;
const okImg = (u, cap) => typeof u === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u) && u.length <= cap;

function cleanSchedule(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_SCHEDULE).map(e => ({ id: clip(e.id, 20) || rid(), cat: 'pro', title: clip(e.title, 60), date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : null, start: clip(e.start, 5), end: clip(e.end, 5), repeat: ['weekly', 'monthly', 'yearly', 'none'].includes(e.repeat) ? e.repeat : 'weekly', need: clip(e.need, 60) })).filter(e => e.title && e.date);
}

export default {
  async fetch(req, env) {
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
      const newToken = async handle => { const t = rid() + rid() + rid(); await DB.prepare('INSERT INTO tokens(hash,handle,t) VALUES(?,?,?)').bind(await sha(t), handle, Date.now()).run(); return t; };
      if (path === '/register' && m === 'POST') {
        const handle = clip(body.handle, 20).toLowerCase(); if (!HANDLE.test(handle)) return err('Pseudo invalide');
        if (!HEX64.test(body.pw || '')) return err('Mot de passe invalide');
        const ex = await DB.prepare('SELECT handle,pw_hash FROM users WHERE handle=?').bind(handle).first();
        if (ex) { if (ex.pw_hash && ex.pw_hash === await sha(body.pw)) return json({ handle, token: await newToken(handle) }); if (me === handle) { await DB.prepare('UPDATE users SET pw_hash=? WHERE handle=? AND pw_hash IS NULL').bind(await sha(body.pw), handle).run(); return json({ handle, token }); } return err('Ce pseudo est déjà pris', 409); }
        await DB.prepare('INSERT INTO users(handle,emoji,token_hash,created,pw_hash) VALUES(?,?,?,?,?)').bind(handle, clip(body.emoji, 8) || '🙂', '', Date.now(), await sha(body.pw)).run();
        return json({ handle, token: await newToken(handle) });
      }
      if (path === '/login' && m === 'POST') {
        const handle = clip(body.handle, 20).toLowerCase(), u = await DB.prepare('SELECT pw_hash,emoji,avatar FROM users WHERE handle=?').bind(handle).first();
        if (!u || !HEX64.test(body.pw || '') || u.pw_hash !== await sha(body.pw)) return err('Pseudo ou mot de passe incorrect', 401);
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
      if (path === '/messages' && m === 'POST') {
        const who = need(), conv = clip(body.conv, 60); if (!CONV.test(conv)) return err('Conversation invalide');
        if (conv.startsWith('dm:') && !conv.split(':').slice(1).includes(who)) return err('Interdit', 403);
        const text = clip(body.text, 4000), f = body.file && FID.test(body.file.id || '') ? body.file : null; if (!text.trim() && !f) return err('Message vide');
        if (conv.startsWith('dm:')) { const other = conv.split(':').slice(1).find(x => x !== who); if (!(await DB.prepare('SELECT 1 x FROM users WHERE handle=?').bind(other).first())) return err('Utilisateur introuvable', 404); if (!(await follows(who, other))) return err('Suis cette personne pour lui écrire', 403); }
        const id = rid(), t = Date.now(); await DB.prepare('INSERT INTO msgs(id,conv,sender,t,text,fid,fname,fsize,fmime,p2p) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id, conv, who, t, text, f?.id || null, clip(f?.name, 120), f ? +f.size || 0 : null, clip(f?.mime, 80), f?.p2p ? 1 : 0).run();
        if (Math.random() < 0.05) await DB.prepare('DELETE FROM msgs WHERE t<?').bind(t - 90 * DAY).run();
        return json({ id, t });
      }
      if (path === '/inbox' && m === 'GET') {
        const who = need(), since = Math.max(0, +url.searchParams.get('since') || 0), chs = (url.searchParams.get('ch') || '').split(',').filter(c => /^[a-z0-9_-]{2,24}$/.test(c)).slice(0, 30).map(c => 'ch:' + c);
        const r = await DB.prepare(`SELECT * FROM msgs WHERE t>=? AND (conv LIKE ? OR conv LIKE ?${chs.length ? ` OR conv IN (${chs.map(() => '?').join(',')})` : ''}) ORDER BY t ASC LIMIT 300`).bind(since, `dm:${who}:%`, `dm:%:${who}`, ...chs).all();
        return json(r.results.map(x => ({ id: x.id, conv: x.conv, from: x.sender, t: x.t, text: x.text, file: x.fid ? { id: x.fid, name: x.fname, size: x.fsize, mime: x.fmime, p2p: !!x.p2p } : null })));
      }
      // --- signalisation pour les transferts directs (WebRTC) ---
      if (path === '/signal' && m === 'POST') {
        const who = need(), to = clip(body.to, 20); if (!HANDLE.test(to)) return err('Destinataire invalide'); if (!(await follows(who, to)) && !(await follows(to, who))) return err('Interdit', 403);
        await DB.prepare('DELETE FROM sig WHERE t<?').bind(Date.now() - 300e3).run();
        await DB.prepare('INSERT INTO sig(to_user,from_user,t,data) VALUES(?,?,?,?)').bind(to, who, Date.now(), clip(JSON.stringify(body.data), 12000)).run(); return json({ ok: 1 });
      }
      if (path === '/signal' && m === 'GET') {
        const who = need(), r = await DB.prepare('SELECT id,from_user,data FROM sig WHERE to_user=? ORDER BY id ASC LIMIT 100').bind(who).all();
        if (r.results.length) await DB.prepare('DELETE FROM sig WHERE to_user=? AND id<=?').bind(who, r.results[r.results.length - 1].id).run();
        return json(r.results.map(x => ({ from: x.from_user, data: JSON.parse(x.data) })));
      }
      if (path === '/users' && m === 'GET') {
        const r = await DB.prepare('SELECT u.handle,u.emoji,u.avatar,u.share,u.seen,(SELECT COUNT(*) FROM follows f WHERE f.followee=u.handle) followers,(SELECT 1 FROM follows f WHERE f.follower=? AND f.followee=u.handle) followed FROM users u ORDER BY followers DESC, created DESC LIMIT 60').bind(me || '').all();
        return json(r.results.map(u => ({ ...u, share: !!u.share, followed: !!u.followed, seen: u.followed || u.handle === me ? u.seen : 0 })));
      }
      if ((mt = path.match(/^\/users\/([a-z0-9_]+)$/)) && m === 'GET') {
        const h = mt[1], u = await DB.prepare('SELECT handle,emoji,avatar,share,seen FROM users WHERE handle=?').bind(h).first(); if (!u) return err('Introuvable', 404);
        const f = await DB.prepare('SELECT COUNT(*) c FROM follows WHERE followee=?').bind(h).first();
        const fd = me ? await DB.prepare('SELECT 1 x FROM follows WHERE follower=? AND followee=?').bind(me, h).first() : null;
        return json({ ...u, seen: fd || me === h ? u.seen : 0, share: !!u.share, followers: f.c, followed: !!fd, canCopy: !!u.share && me !== h });
      }
      if ((mt = path.match(/^\/users\/([a-z0-9_]+)\/follow$/)) && m === 'POST') {
        const h = mt[1], who = need(); if (h === who) return err('Impossible');
        const ex = await DB.prepare('SELECT 1 x FROM follows WHERE follower=? AND followee=?').bind(who, h).first();
        if (ex) await DB.prepare('DELETE FROM follows WHERE follower=? AND followee=?').bind(who, h).run(); else await DB.prepare('INSERT INTO follows VALUES(?,?)').bind(who, h).run();
        return json({ followed: !ex });
      }
      if ((mt = path.match(/^\/users\/([a-z0-9_]+)\/schedule$/)) && m === 'GET') {
        need(); const u = await DB.prepare('SELECT share,schedule FROM users WHERE handle=?').bind(mt[1]).first();
        if (!u) return err('Introuvable', 404); if (!u.share) return err("Cette personne n'autorise pas la copie", 403);
        if (me !== mt[1]) await DB.prepare('INSERT OR IGNORE INTO follows VALUES(?,?)').bind(me, mt[1]).run(); // copier = rejoindre le groupe (pour voter)
        return json(JSON.parse(u.schedule || '[]'));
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
      // --- publications ---
      if (path === '/feed' && m === 'GET') {
        const who = need();
        const r = await DB.prepare(`SELECT p.*, u.emoji, u.avatar, u.seen, (SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id) likes, (SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user=?) liked FROM posts p JOIN users u ON u.handle=p.user WHERE p.t > ? AND (p.user=? OR p.user IN (SELECT followee FROM follows WHERE follower=?)) ORDER BY p.t DESC LIMIT 50`).bind(who, Date.now() - 48 * 3600e3, who, who).all();
        return json(r.results.map(p => ({ id: p.id, user: p.user, type: p.type, caption: p.caption, payload: p.payload ? JSON.parse(p.payload) : undefined, images: p.images ? JSON.parse(p.images) : [], t: p.t, likes: p.likes, liked: !!p.liked, author: { handle: p.user, emoji: p.emoji, avatar: p.avatar, seen: p.seen } })));
      }
      if (path === '/posts' && m === 'POST') {
        await DB.batch([DB.prepare('DELETE FROM posts WHERE t<?').bind(Date.now() - 48 * 3600e3), DB.prepare('DELETE FROM likes WHERE post_id NOT IN (SELECT id FROM posts)')]);
        const who = need(), type = body.type === 'schedule' ? 'schedule' : 'text', caption = clip(body.caption, 500);
        const payload = type === 'schedule' ? JSON.stringify(cleanSchedule(body.payload)) : null; const id = rid();
        const images = (Array.isArray(body.images) ? body.images : []).filter(u => okImg(u, 360000)).slice(0, 3);
        if (!caption && !images.length && type === 'text') return err('Publication vide');
        await DB.prepare('INSERT INTO posts(id,user,type,caption,payload,t,images) VALUES(?,?,?,?,?,?,?)').bind(id, who, type, caption, payload, Date.now(), images.length ? JSON.stringify(images) : null).run();
        return json({ id });
      }
      if ((mt = path.match(/^\/posts\/([a-z0-9]+)\/like$/)) && m === 'POST') {
        const who = need(), ex = await DB.prepare('SELECT 1 x FROM likes WHERE post_id=? AND user=?').bind(mt[1], who).first();
        if (ex) await DB.prepare('DELETE FROM likes WHERE post_id=? AND user=?').bind(mt[1], who).run(); else await DB.prepare('INSERT INTO likes VALUES(?,?)').bind(mt[1], who).run();
        return json({ liked: !ex });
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
        const who = need(); const g = clip(body.group, 20);
        if (g !== who) { const ok = await DB.prepare('SELECT 1 x FROM follows WHERE follower=? AND followee=?').bind(who, g).first(); if (!ok) return err('Suis ce groupe avant de poser une question', 403); }
        const id = rid(); await DB.prepare('INSERT INTO polls VALUES(?,?,?,?,?,?)').bind(id, g, clip(body.eventKey, 60), clip(body.question, 160), who, Date.now()).run();
        return json({ id });
      }
      if ((mt = path.match(/^\/polls\/([a-z0-9]+)\/vote$/)) && m === 'POST') {
        const who = need(); await DB.prepare('INSERT INTO votes VALUES(?,?,?) ON CONFLICT(poll_id,user) DO UPDATE SET v=excluded.v').bind(mt[1], who, body.v ? 1 : 0).run();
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
