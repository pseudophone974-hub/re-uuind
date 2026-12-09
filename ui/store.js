// Données locales : état (localStorage) + documents "long terme" (IndexedDB, 100 % hors-ligne)
const KEY = 're-uuind:v1';
const DEF = () => ({
  profile: { handle: '', emoji: '🙂', sex: null, lastCut: null, nextCut: null, quickMode: 'after-class', quickTime: '17:00', onboarded: false },
  events: [], notes: [], docs: [],
  settings: { shareProf: false, sharePerso: false, sound: true, notifs: true, apiUrl: '', bg: {} },
  sport: { body: { h: null, w: null, age: null, region: null, asian: false, goal: null }, weights: [], meals: [], water: {}, notes: [] },
  notified: {}, imported: {}, rev: 0, syncT: 0, pushedRev: 0, chat: { convs: {}, since: 0, channels: [] }, classes: {}, classSeen: 0, dismissed: [],
});
let state;
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export function load() {
  try { state = { ...DEF(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { state = DEF(); }
  state.profile = { ...DEF().profile, ...state.profile }; state.chat = { ...DEF().chat, ...state.chat };
  state.settings = { ...DEF().settings, ...state.settings };
  state.sport = { ...DEF().sport, ...state.sport, body: { ...DEF().sport.body, ...(state.sport && state.sport.body) } };
  return state;
}
export const get = () => state;
let t;
let onChange = null; export const setOnChange = f => { onChange = f; };
export function save() { state.rev = Date.now(); clearTimeout(t); t = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(state)), 120); onChange && onChange(); }
export function saveNow() { clearTimeout(t); localStorage.setItem(KEY, JSON.stringify(state)); }

// ---- documents (blobs) ----
const dbp = () => new Promise((res, rej) => {
  const r = indexedDB.open('re-uuind-docs', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('f');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => { const db = await dbp(); return new Promise((res, rej) => { const t = db.transaction('f', mode); const rq = fn(t.objectStore('f')); t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); }); };
export const putBlob = (id, blob) => tx('readwrite', s => s.put(blob, id));
export const getBlob = id => tx('readonly', s => s.get(id));
export const delBlob = id => tx('readwrite', s => s.delete(id));

// ---- dates ----
export const iso = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const mondayOf = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
export function occursOn(ev, date) {
  if (!ev.date) return false;
  const a = parse(ev.date), d = new Date(date); d.setHours(0, 0, 0, 0);
  if (d < a) return false;
  switch (ev.repeat) {
    case 'weekly': return a.getDay() === d.getDay();
    case 'monthly': return a.getDate() === d.getDate();
    case 'yearly': return a.getDate() === d.getDate() && a.getMonth() === d.getMonth();
    default: return iso(a) === iso(d);
  }
}
