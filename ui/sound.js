// Sons synthétisés par défaut. Pour mettre TES sons : dépose tes fichiers dans ui/sounds/ et décris-les dans ui/sounds/index.json
// ex : {"tap":"tap.ogg","open":"open.ogg","back":"back.ogg","success":"success.ogg","pop":"pop.ogg","swoosh":"swoosh.ogg","vote":"vote.ogg","hold":"hold.ogg"}
const NAMES = ['tap', 'open', 'back', 'success', 'pop', 'swoosh', 'vote', 'hold'];
const SYN = {
  tap:    [[880, .05, 'sine', .12]],
  open:   [[523, .07, 'triangle', .12], [784, .09, 'triangle', .12, .06]],
  back:   [[659, .06, 'triangle', .1], [440, .09, 'triangle', .1, .05]],
  success:[[523, .08, 'sine', .14], [659, .08, 'sine', .14, .08], [988, .16, 'sine', .14, .16]],
  pop:    [[300, .09, 'sine', .16, 0, 900]],
  swoosh: [[400, .18, 'sawtooth', .04, 0, 1400]],
  vote:   [[700, .06, 'square', .06], [1050, .08, 'square', .06, .06]],
  hold:   [[220, .35, 'sine', .12, 0, 520]],
};
let ctx = null, enabled = true, volume = 1, step = 0, lastSt = -1;
const PENTA = [-12, -10, -8, -5, -3, 0, 2];
const TYPES = ['sine', 'triangle'];
// Chaque lecture change de hauteur (gamme pentatonique), de timbre et d'attaque : jamais deux fois le même bip
function variant(name) {
  let st; do { st = PENTA[Math.floor(Math.random() * PENTA.length)]; } while (st === lastSt); lastSt = st;
  if (name === 'tap') st = PENTA[step++ % PENTA.length] ;
  return { r: Math.pow(2, st / 12) * (0.98 + Math.random() * 0.04), len: 0.85 + Math.random() * 0.4, type: TYPES[Math.floor(Math.random() * 2)] };
}
const files = {};
export const Sound = {
  set enabled(v) { enabled = !!v; }, get enabled() { return enabled; },
  set volume(v) { volume = v; },
  async init() {
    // Optionnel : sounds/index.json = {"tap":"tap.ogg","pop":"pop.wav",...} pour utiliser tes propres sons
    try { const r = await fetch('sounds/index.json'); if (r.ok) { const j = await r.json(); for (const n of NAMES) if (j[n]) files[n] = 'sounds/' + j[n]; } } catch { /* sons synthétisés */ }
  },
  play(name) {
    if (!enabled) return;
    if (navigator.vibrate && (name === 'hold' || name === 'success')) navigator.vibrate(name === 'hold' ? 25 : [10, 30, 10]);
    if (files[name]) { const a = new Audio(files[name]); a.volume = volume; a.play().catch(() => {}); return; }
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      const vr = variant(name);
      for (let [f, d, type, g, delay = 0, slideTo] of SYN[name] || []) {
        f = Math.min(f * vr.r, 760); d *= vr.len; if (slideTo) slideTo = Math.min(slideTo * vr.r, 900); if (type !== 'square' && type !== 'sawtooth') type = vr.type;
        const t = ctx.currentTime + delay, o = ctx.createOscillator(), v = ctx.createGain();
        o.type = type; o.frequency.setValueAtTime(f, t);
        if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + d);
        v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g * volume, t + .01);
        v.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(v).connect(ctx.destination); o.start(t); o.stop(t + d + .02);
      }
    } catch { /* audio indisponible */ }
  },
};
