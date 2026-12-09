// Sport : eau, séances, repas, corps, carnet
import { get, save, uid, iso, parse, addDays, mondayOf, occursOn } from './store.js';
import { $, $$, esc, toast, openModal, closeModal, fmtDate, ctx } from './kit.js';
import { Sound } from './sound.js';

const pills = (items, cur, attr) => `<div class="pills">${items.map(([k, l]) => `<button class="pill ${cur === k ? 'on' : ''}" data-${attr}="${k}">${l}</button>`).join('')}</div>`;
const render = () => ctx.render(), eventForm = (e, c) => ctx.eventForm(e, c);
const REGIONS = [['europe', '🇪🇺 Europe', false, false], ['amerique', '🌎 Amérique', false, false], ['afrique', '🌍 Afrique', true, false], ['asie', '🌏 Asie', true, true], ['ocean', '🏝 Océan Indien (Maurice, Réunion…)', true, false]];
const MEALS = [['petit', '🥐 Petit-déjeuner'], ['dej', '🍽 Déjeuner'], ['collation', '🍎 Collation'], ['diner', '🍲 Dîner']];
const SP = () => get().sport;
function bmiInfo(b) {
  const m = b.h / 100, bmi = b.w / (m * m), cut = b.asian ? [18.5, 23, 27.5] : [18.5, 25, 30];
  let cat = null, col = '#7fd6c8';
  if (!(b.age && b.age < 18)) { if (bmi < cut[0]) { cat = 'Insuffisance pondérale'; col = '#6aa8ff'; } else if (bmi < cut[1]) { cat = 'Poids normal'; col = '#5fe3a8'; } else if (bmi < cut[2]) { cat = 'Surpoids'; col = '#ffc857'; } else { cat = 'Obésité'; col = '#ff8a7a'; } }
  return { bmi, cut, cat, col, lo: cut[0] * m * m, hi: cut[1] * m * m };
}
function waterTarget() {
  const b = SP().body; if (!b.w) return 2000; const hot = (REGIONS.find(r => r[0] === b.region) || [])[2];
  const trained = get().events.some(e => e.cat === 'sport' && occursOn(e, new Date()));
  return Math.min(4500, Math.max(1500, Math.round((b.w * 33 + (hot ? 500 : 0) + (trained ? 500 : 0)) / 50) * 50));
}
const sp = { tab: 'day', date: iso(new Date()) };
export function renderSport() {
  const P = $('#p-sport'), S = SP(), b = S.body, tabs = [['day', 'Jour'], ['sessions', 'Séances'], ['meals', 'Repas'], ['body', 'Corps'], ['notes', 'Notes']];
  let body = '';
  if (sp.tab === 'day') {
    const today = iso(new Date()), ml = S.water[today] || 0, tg = waterTarget(), pc = Math.min(100, ml / tg * 100);
    const sess = get().events.filter(e => e.cat === 'sport' && occursOn(e, new Date())), meals = S.meals.filter(m => m.d === today);
    const bi = b.h && b.w ? bmiInfo(b) : null;
    body = `<div class="cardrow">
    <div class="box"><h3>💧 Eau aujourd'hui</h3><div class="water"><i style="width:0" data-w="${pc}"></i><b>${(ml / 1000).toFixed(2)} L / ${(tg / 1000).toFixed(2)} L</b></div>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-wat="250">+25 cl</button><button class="btn sm" data-wat="500">+50 cl</button><button class="btn ghost sm" data-wat="custom">Autre</button><button class="btn ghost sm" data-wat="-250">↩</button></div>
      <div class="sub" style="margin-top:8px">${pc >= 100 ? '🎉 Objectif atteint !' : `Il reste ${((tg - ml) / 1000).toFixed(2)} L`}${b.w ? '' : ' · renseigne ton poids pour un objectif personnalisé'}</div></div>
    <div class="box"><h3>📏 IMC</h3>${bi ? `<div class="kpis"><div class="kpi"><b>${bi.bmi.toFixed(1)}</b><small>IMC</small></div><div class="kpi"><b>${b.w} kg</b><small>poids</small></div></div><div class="sub" style="margin-top:8px">${bi.cat || 'Avant 18 ans l\'IMC se lit autrement (courbes de croissance).'}</div>` : '<div class="sub">Ajoute ta taille et ton poids.</div><br><button class="btn sm" data-sp="body">Configurer</button>'}</div>
    <div class="box"><h3>🏋️ Séances du jour</h3>${sess.map(e => `<div class="mrow"><b>${esc(e.title)}</b><span class="sub">${e.start || ''}${e.end ? ' – ' + e.end : ''}</span></div>`).join('') || '<div class="sub">Repos aujourd\'hui 😌</div>'}<br><button class="btn ghost sm" data-addsess>＋ Séance</button></div>
    <div class="box"><h3>🍽 Repas du jour</h3>${meals.map(m => `<div class="mrow"><span class="grow">${esc(m.name)}</span><span class="sub">${m.kcal ? m.kcal + ' kcal' : ''}</span></div>`).join('') || '<div class="sub">Rien noté pour l\'instant.</div>'}<br><button class="btn ghost sm" data-sp="meals">＋ Ajouter un plat</button></div></div>`;
  } else if (sp.tab === 'sessions') {
    const mon = mondayOf(new Date()), days = [...Array(7)].map((_, i) => addDays(mon, i));
    body = `<div class="row"><button class="btn" data-addsess>＋ Nouvelle séance</button><span class="sub">Elles apparaissent aussi dans ton emploi du temps perso.</span></div><div style="margin-top:12px">${days.map((d, i) => { const l = get().events.filter(e => e.cat === 'sport' && occursOn(e, d)).sort((a, b) => (a.start || '').localeCompare(b.start || '')); return `<div class="box" style="margin-bottom:10px"><h3>${DAYS_L[i][0].toUpperCase() + DAYS_L[i].slice(1)} ${d.getDate()}</h3>${l.map(e => `<div class="mrow" data-sev="${e.id}" data-date="${iso(d)}" style="cursor:pointer"><b class="grow">${esc(e.title)}</b><span class="sub">${e.start || ''}${e.end ? ' – ' + e.end : ''}</span></div>`).join('') || '<div class="sub">—</div>'}</div>`; }).join('')}</div>`;
  } else if (sp.tab === 'meals') {
    const ms = S.meals.filter(m => m.d === sp.date);
    body = `<div class="row"><button class="btn ghost sm" data-md="-1">‹</button><b>${fmtDate(sp.date)}</b><button class="btn ghost sm" data-md="1">›</button><div class="grow"></div><button class="btn" data-addmeal>＋ Plat</button></div><div style="margin-top:12px">${MEALS.map(([k, l]) => { const l2 = ms.filter(m => m.type === k); return `<div class="box" style="margin-bottom:10px"><h3>${l}</h3>${l2.map(m => `<div class="mrow"><span class="grow">${esc(m.name)}</span><span class="sub">${m.kcal ? m.kcal + ' kcal' : ''}</span><button data-delmeal="${m.id}" aria-label="Supprimer">✕</button></div>`).join('') || '<div class="sub">—</div>'}</div>`; }).join('')}<div class="sub">Les calories sont facultatives : note ce que tu veux suivre.</div></div>`;
  } else if (sp.tab === 'body') {
    const bi = b.h && b.w ? bmiInfo(b) : null, ws = S.weights.slice(-30);
    let goalHTML = '';
    if (b.goal && b.w) { const start = S.weights[0]?.kg ?? b.w, tot = Math.abs(start - b.goal) || 1, done = Math.min(1, Math.max(0, Math.abs(start - b.w) / tot)); const gb = b.h ? b.goal / ((b.h / 100) ** 2) : null;
      goalHTML = `<div class="box"><h3>🎯 Objectif : ${b.goal} kg</h3><div class="water"><i style="width:0" data-w="${done * 100}"></i><b>${Math.round(done * 100)} %</b></div><div class="sub" style="margin-top:8px">${b.w === b.goal ? 'Atteint 🎉' : `Reste ${Math.abs(b.w - b.goal).toFixed(1)} kg ${b.w > b.goal ? 'à perdre' : 'à prendre'}`}</div>${gb && gb < 18.5 ? '<div class="chip" style="margin-top:8px;background:rgba(255,200,87,.35)">⚠ Cet objectif donne un IMC sous 18,5 : parle-en à un médecin ou un diététicien avant de le viser.</div>' : ''}</div>`; }
    body = `<div class="cardrow"><div class="box"><h3>📏 Mon corps</h3>${bi ? `<div class="kpis"><div class="kpi"><b>${b.h}</b><small>cm</small></div><div class="kpi"><b>${b.w}</b><small>kg</small></div><div class="kpi"><b style="color:${bi.cat ? bi.col : '#fff'}">${bi.bmi.toFixed(1)}</b><small>IMC</small></div></div>
      ${bi.cat ? `<div class="gauge">${[[15, bi.cut[0], '#6aa8ff'], [bi.cut[0], bi.cut[1], '#5fe3a8'], [bi.cut[1], bi.cut[2], '#ffc857'], [bi.cut[2], 40, '#ff8a7a']].map(([a, c, col]) => `<span style="width:${(c - a) / 25 * 100}%;background:${col}"></span>`).join('')}<em data-g="${Math.min(100, Math.max(0, (bi.bmi - 15) / 25 * 100))}" style="left:0"></em></div><div><b style="color:${bi.col}">${bi.cat}</b> <span class="sub">· poids de référence ${bi.lo.toFixed(0)}–${bi.hi.toFixed(0)} kg${b.asian ? ' (seuils adaptés à l\'Asie)' : ''}</span></div>` : '<div class="sub" style="margin-top:8px">Avant 18 ans, l\'IMC s\'interprète avec des courbes de croissance : demande à un médecin ou à l\'infirmier(e) scolaire.</div>'}` : '<div class="sub">Renseigne ta taille et ton poids pour calculer ton IMC.</div>'}
      <div class="row" style="margin-top:12px"><button class="btn sm" data-editbody>✏️ Modifier</button><button class="btn ghost sm" data-addweight>⚖️ Noter mon poids</button></div><div class="sub" style="margin-top:8px">L'IMC est un repère général, pas un diagnostic.</div></div>${goalHTML}
      <div class="box" style="grid-column:1/-1"><h3>Évolution du poids</h3>${ws.length > 1 ? chartSVG(ws, b.goal) : '<div class="sub">Note ton poids plusieurs fois pour voir la courbe.</div>'}</div></div>`;
  } else {
    body = `<div class="row"><button class="btn" data-addsn>＋ Noter une séance</button></div><div style="margin-top:12px">${S.notes.length ? '<div class="cards">' + S.notes.slice().reverse().map(n => `<div class="card" data-sn="${n.id}"><h3>${esc(n.title || 'Séance')}</h3><p>${esc(n.body)}</p><div class="meta"><span class="chip">📅 ${fmtDate(n.d)}</span></div></div>`).join('') + '</div>' : '<div class="empty"><big>📓</big>Ton carnet de séances : exercices, charges, ressenti…</div>'}</div>`;
  }
  P.innerHTML = `<div class="head"><h1>Sport</h1></div>` + pills(tabs, sp.tab, 'sp') + body;
  requestAnimationFrame(() => requestAnimationFrame(() => { $$('[data-w]', P).forEach(e => e.style.width = e.dataset.w + '%'); $$('[data-g]', P).forEach(e => e.style.left = e.dataset.g + '%'); }));
  if (sp.tab === 'body' && !b.h && !sp.asked) { sp.asked = true; setTimeout(bodyForm, 350); }
}
function chartSVG(ws, goal) {
  const W = 600, H = 150, p = 24, vals = ws.map(x => x.kg).concat(goal ? [goal] : []), mn = Math.min(...vals) - 1, mx = Math.max(...vals) + 1;
  const X = i => p + i / (ws.length - 1) * (W - 2 * p), Y = v => H - p - (v - mn) / (mx - mn) * (H - 2 * p);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${goal ? `<line x1="${p}" x2="${W - p}" y1="${Y(goal)}" y2="${Y(goal)}" stroke="#5fe3a8" stroke-dasharray="6 6" stroke-width="2"/>` : ''}<polyline fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" points="${ws.map((x, i) => `${X(i)},${Y(x.kg)}`).join(' ')}"/>${ws.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.kg)}" r="4" fill="#fff"/>`).join('')}<text x="${p}" y="14" fill="#fff" font-size="13">${mx.toFixed(0)} kg</text><text x="${p}" y="${H - 4}" fill="#fff" font-size="13">${mn.toFixed(0)} kg</text></svg>`;
}
function bodyForm() {
  const b = SP().body;
  openModal(`<h2>📏 Mon corps</h2><p class="sub">Pour calculer ton IMC et ton objectif d'eau. Reste sur cet appareil.</p><br>
  <div class="row"><div class="field" style="flex:1"><label>Taille (cm)</label><input id="b-h" type="number" inputmode="decimal" min="100" max="230" value="${b.h ?? ''}"></div><div class="field" style="flex:1"><label>Poids (kg)</label><input id="b-w" type="number" inputmode="decimal" min="30" max="250" step="0.1" value="${b.w ?? ''}"></div></div>
  <div class="row"><div class="field" style="flex:1"><label>Âge</label><input id="b-a" type="number" inputmode="numeric" min="10" max="99" value="${b.age ?? ''}"></div><div class="field" style="flex:1"><label>Objectif de poids (kg)</label><input id="b-g" type="number" inputmode="decimal" step="0.1" placeholder="optionnel" value="${b.goal ?? ''}"></div></div>
  <div class="field"><label>Région (climat et seuils d'IMC)</label><select id="b-r"><option value="">— choisir —</option>${REGIONS.map(([k, l]) => `<option value="${k}" ${b.region === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <label class="opt" style="cursor:pointer"><input type="checkbox" id="b-as" ${b.asian ? 'checked' : ''} style="width:auto"><span><b>Origines asiatiques</b><br><small>Utilise les seuils d'IMC recommandés pour les populations asiatiques (23 / 27,5).</small></span></label>
  <div class="row"><button class="btn" id="b-ok">Enregistrer</button><button class="btn ghost" id="b-no">Plus tard</button></div>`, sh => {
    $('#b-r', sh).onchange = e => { const r = REGIONS.find(x => x[0] === e.target.value); if (r) $('#b-as', sh).checked = r[3]; };
    $('#b-no', sh).onclick = closeModal;
    $('#b-ok', sh).onclick = () => {
      const h = +$('#b-h', sh).value, w = +$('#b-w', sh).value; if (!(h >= 100 && h <= 230) || !(w >= 30 && w <= 250)) return toast('Vérifie la taille (cm) et le poids (kg)');
      const S = SP(); Object.assign(S.body, { h, w, age: +$('#b-a', sh).value || null, goal: +$('#b-g', sh).value || null, region: $('#b-r', sh).value || null, asian: $('#b-as', sh).checked });
      const today = iso(new Date()), last = S.weights[S.weights.length - 1]; if (!last || last.kg !== w) { S.weights = S.weights.filter(x => x.d !== today); S.weights.push({ d: today, kg: w }); }
      save(); Sound.play('success'); closeModal(); render();
    };
  });
}
function simpleForm(title, fields, onOk, okLabel = 'Ajouter') {
  openModal(`<h2>${title}</h2><br>${fields.map(f => `<div class="field"><label>${f.l}</label>${f.type === 'select' ? `<select id="sf-${f.id}">${f.o.map(([k, l]) => `<option value="${k}" ${f.v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : f.type === 'area' ? `<textarea id="sf-${f.id}" placeholder="${f.p || ''}">${esc(f.v || '')}</textarea>` : `<input id="sf-${f.id}" type="${f.type || 'text'}" ${f.type === 'number' ? 'inputmode="decimal" step="any"' : ''} placeholder="${f.p || ''}" value="${esc(f.v ?? '')}">`}</div>`).join('')}<div class="row"><button class="btn" id="sf-ok">${okLabel}</button><button class="btn ghost" id="sf-no">Annuler</button></div>`, sh => {
    $('#sf-no', sh).onclick = closeModal; $('#sf-ok', sh).onclick = () => { const v = {}; fields.forEach(f => v[f.id] = $('#sf-' + f.id, sh).value); if (onOk(v) !== false) closeModal(); };
  });
}
function sportEventSheet(ev, dateStr) {
  openModal(`<h2>🏋️ ${esc(ev.title)}</h2><p class="sub">${fmtDate(dateStr || ev.date)} ${ev.start ? '· ' + ev.start + (ev.end ? ' – ' + ev.end : '') : ''}</p><br><div class="row"><button class="btn" id="se-n">📓 Noter la séance</button><button class="btn ghost sm" id="se-e">Modifier</button><button class="btn ghost sm" id="se-d">Supprimer</button></div>`, sh => {
    $('#se-e', sh).onclick = () => eventForm(ev, 'sport');
    $('#se-d', sh).onclick = () => { get().events = get().events.filter(x => x.id !== ev.id); save(); closeModal(); render(); };
    $('#se-n', sh).onclick = () => { closeModal(); setTimeout(() => sportNoteForm(null, ev.title), 50); };
  });
}
function sportNoteForm(n, title = '') {
  simpleForm(n ? 'Modifier la séance' : '📓 Noter une séance', [{ id: 't', l: 'Titre', v: n ? n.title : title, p: 'Pecs / triceps, 5 km…' }, { id: 'd', l: 'Date', type: 'date', v: n ? n.d : iso(new Date()) }, { id: 'b', l: 'Détails', type: 'area', v: n ? n.body : '', p: 'Exercices, charges, séries, ressenti…' }], v => {
    if (!v.t.trim() && !v.b.trim()) { toast('Écris quelque chose'); return false; }
    if (n) Object.assign(n, { title: v.t.trim(), d: v.d, body: v.b }); else SP().notes.push({ id: uid(), title: v.t.trim(), d: v.d, body: v.b });
    save(); Sound.play('success'); sp.tab = 'notes'; render();
  }, 'Enregistrer');
}
export function bindSport() { $('#p-sport').addEventListener('click', e => {
  const t = e.target, S = SP();
  const x = t.closest('[data-sp]'); if (x) { sp.tab = x.dataset.sp; Sound.play('swoosh'); return renderSport(); }
  if (t.closest('[data-addsess]')) return eventForm(null, 'sport');
  const se = t.closest('[data-sev]'); if (se) { const ev = get().events.find(v => v.id === se.dataset.sev); return ev && sportEventSheet(ev, se.dataset.date); }
  const wat = t.closest('[data-wat]'); if (wat) {
    const add = ml => { const d = iso(new Date()); S.water[d] = Math.max(0, (S.water[d] || 0) + ml); save(); Sound.play(ml > 0 ? 'pop' : 'back'); renderSport(); };
    if (wat.dataset.wat === 'custom') return simpleForm('💧 Ajouter de l\'eau', [{ id: 'm', l: 'Quantité (cl)', type: 'number', p: '33' }], v => { const n = +v.m; if (!(n > 0 && n < 300)) { toast('Entre une quantité en cl'); return false; } add(n * 10); });
    return add(+wat.dataset.wat);
  }
  const md = t.closest('[data-md]'); if (md) { sp.date = iso(addDays(parse(sp.date), +md.dataset.md)); return renderSport(); }
  if (t.closest('[data-addmeal]')) return simpleForm('🍽 Ajouter un plat', [{ id: 'y', l: 'Repas', type: 'select', o: MEALS, v: 'dej' }, { id: 'n', l: 'Plat', p: 'Riz, poulet, légumes…' }, { id: 'k', l: 'Calories (facultatif)', type: 'number', p: 'kcal' }], v => { if (!v.n.trim()) { toast('Nomme le plat'); return false; } S.meals.push({ id: uid(), d: sp.date, type: v.y, name: v.n.trim(), kcal: +v.k || null }); save(); Sound.play('pop'); renderSport(); });
  const dm = t.closest('[data-delmeal]'); if (dm) { S.meals = S.meals.filter(m => m.id !== dm.dataset.delmeal); save(); return renderSport(); }
  if (t.closest('[data-editbody]')) return bodyForm();
  if (t.closest('[data-addweight]')) return simpleForm('⚖️ Noter mon poids', [{ id: 'w', l: 'Poids (kg)', type: 'number', v: S.body.w ?? '' }], v => { const w = +v.w; if (!(w >= 30 && w <= 250)) { toast('Poids invalide'); return false; } const d = iso(new Date()); S.weights = S.weights.filter(x => x.d !== d); S.weights.push({ d, kg: w }); S.body.w = w; save(); Sound.play('success'); renderSport(); });
  if (t.closest('[data-addsn]')) return sportNoteForm(null);
  const sn = t.closest('[data-sn]'); if (sn) { const n = S.notes.find(v => v.id === sn.dataset.sn); return openModal(`<h2>${esc(n.title || 'Séance')}</h2><p class="sub">${fmtDate(n.d)}</p><p style="white-space:pre-wrap;margin:12px 0">${esc(n.body)}</p><div class="row"><button class="btn" id="n-e">Modifier</button><button class="btn ghost" id="n-d">Supprimer</button></div>`, sh => { $('#n-e', sh).onclick = () => sportNoteForm(n); $('#n-d', sh).onclick = () => { S.notes = S.notes.filter(v => v.id !== n.id); save(); closeModal(); renderSport(); }; }); }
}); }
