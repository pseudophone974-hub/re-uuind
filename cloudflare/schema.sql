CREATE TABLE IF NOT EXISTS users(handle TEXT PRIMARY KEY, emoji TEXT, token_hash TEXT NOT NULL, share INTEGER DEFAULT 0, schedule TEXT DEFAULT '[]', created INTEGER, avatar TEXT, seen INTEGER DEFAULT 0, pw_hash TEXT);
CREATE TABLE IF NOT EXISTS follows(follower TEXT, followee TEXT, PRIMARY KEY(follower, followee));
CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY, user TEXT, type TEXT, caption TEXT, payload TEXT, t INTEGER, images TEXT);
CREATE INDEX IF NOT EXISTS posts_t ON posts(t DESC);
CREATE TABLE IF NOT EXISTS likes(post_id TEXT, user TEXT, PRIMARY KEY(post_id, user));
CREATE TABLE IF NOT EXISTS polls(id TEXT PRIMARY KEY, grp TEXT, event_key TEXT, question TEXT, creator TEXT, t INTEGER);
CREATE TABLE IF NOT EXISTS votes(poll_id TEXT, user TEXT, v INTEGER, PRIMARY KEY(poll_id, user));
CREATE TABLE IF NOT EXISTS stats(sex TEXT, days INTEGER, t INTEGER);
-- Si ta base existe déjà (ancienne version) :
-- ALTER TABLE users ADD COLUMN avatar TEXT;
-- ALTER TABLE posts ADD COLUMN images TEXT;
-- ALTER TABLE users ADD COLUMN seen INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY, handle TEXT, t INTEGER);
CREATE INDEX IF NOT EXISTS tokens_h ON tokens(handle);
CREATE TABLE IF NOT EXISTS snap(handle TEXT PRIMARY KEY, data TEXT, t INTEGER);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, owner TEXT, name TEXT, size INTEGER, mime TEXT, n INTEGER, kind TEXT, t INTEGER);
CREATE TABLE IF NOT EXISTS fchunks(fid TEXT, i INTEGER, data TEXT, PRIMARY KEY(fid, i));
CREATE TABLE IF NOT EXISTS msgs(id TEXT PRIMARY KEY, conv TEXT, sender TEXT, t INTEGER, text TEXT, fid TEXT, fname TEXT, fsize INTEGER, fmime TEXT, p2p INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS msgs_c ON msgs(conv, t);
CREATE TABLE IF NOT EXISTS sig(id INTEGER PRIMARY KEY AUTOINCREMENT, to_user TEXT, from_user TEXT, t INTEGER, data TEXT);
-- Mise à jour d'une base existante :
-- ALTER TABLE users ADD COLUMN pw_hash TEXT;
