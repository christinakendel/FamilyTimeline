{
const $ = id => document.getElementById(id), KEY = 'family-timeline-v1';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const svg = $('svg'), panel = $('panel');
let trail = [], timelineFitted = false, view = [1900, 2000], cur = null, past = [], storeOk = true, firstRun = false;
let tab = 'timeline', names = 'first', tree = null, eye = null, pending = null; // eye: position and scale of the tree view
try { const o = JSON.parse(localStorage.getItem(KEY + '-view')) || {}; if (['tree', 'table'].includes(o.tab)) tab = o.tab; if (['nick', 'full'].includes(o.names)) names = o.names; } catch {}
const keepView = () => { try { localStorage.setItem(KEY + '-view', JSON.stringify({tab, names})); } catch {} };
const framed = window.top !== window;

/* ---------- storage and changes ---------- */
let savedOk = false; // unused photo files are only cleaned up when the saved data was readable
try { const s = localStorage.getItem(KEY); db = s ? readDb(s) : (firstRun = true, sampleDb()); savedOk = !!s; } catch {
  try { const bad = localStorage.getItem(KEY); if (bad) localStorage.setItem(KEY + '-unreadable', bad); } catch {} // never lose data that failed to load
  db = sampleDb(); firstRun = true;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); storeOk = true; } catch { if (storeOk) toast('This browser cannot save here. Export before closing.'); storeOk = false; } }
function change(fn, full = true) {
  past.push(JSON.stringify(db)); while (past.length > 100 || past.length > 3 && past.length * past.at(-1).length > 3e7) past.shift();
  const r = fn(); tree = null; firstRun = false; save(); draw(); if (full) show(); $('b-undo').disabled = false; return r;
}
$('b-undo').onclick = () => { db = JSON.parse(past.pop()); tree = null; save(); $('b-undo').disabled = !past.length; draw(); show(); };
let tt; function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 4000); }

/* ---------- what goes on the timeline ---------- */
const PLAIN = '#3c6fb0'; // events without a category
const colorOf = z => catOf(z)?.color || z.color; // a category gives its periods one common color
const catOf = e => db.categories.find(c => c.id === e.category);
function points() {
  const out = [], add = (list, id, time, text, color, kind = 'at') => { const s = span(time); if (s) out.push({list, id, time, s, text, color, kind}); };
  const hid = new Set(db.persons.filter(p => p.hidden).map(p => p.id)), seen = r => !hid.size || !r.persons.length || r.persons.some(i => !hid.has(i));
  for (const p of db.persons) {
    if (p.hidden) continue;
    if (!typeOff('births')) add('persons', p.id, p.birth?.time, '* ' + nameOf(p, names), 'var(--act)', 'birth');
    if (!typeOff('deaths')) add('persons', p.id, p.death?.time, '† ' + nameOf(p, names), 'var(--soft)', 'death');
  }
  for (const w of db.weddings) if (!typeOff('weddings') && seen(w)) add('weddings', w.id, w.time, weddingName(w, names), '#d4552f');
  for (const e of db.events) if (groupShown(e) && seen(e)) add('events', e.id, e.time, e.title || 'Event', catOf(e)?.color || PLAIN);
  for (const z of db.periods) if (groupShown(z)) {
    if (z.showStart) add('periods', z.id, z.start, z.name + ' begins', colorOf(z), 'start');
    if (z.showEnd) add('periods', z.id, z.end, z.name + ' ends', colorOf(z), 'end');
  }
  return out;
}
const weddingName = (w, style) => { const n = byIds(w.persons).map(p => nameOf(p, style)); return n.length ? (n.length > 1 ? n.join(' ∞ ') : '∞ ' + n[0]) : '∞ Wedding'; };
function fit() {
  if (tab === 'tree') return fitTree(0);
  if (tab === 'table') return;
  timelineFitted = true;
  const s = [...points().map(p => p.s), ...db.periods.filter(groupShown).flatMap(z => [span(z.start), span(z.end)]).filter(Boolean), ...db.photos.filter(f => f.time && isShown('photos', f)).map(f => span(f.time))].flat();
  if (!s.length) { view = [1900, 2000]; return draw(); }
  const a = Math.min(...s), b = Math.max(...s), w = Math.max(b - a, 2), px = 190 / svg.clientWidth;
  view = [a - w * .05, b + w * Math.min(.5, px / (1 - px))]; draw();
}

/* ---------- drawing ---------- */
const pen = document.createElement('canvas').getContext('2d');
const wide = s => { pen.font = '700 14px ' + getComputedStyle(document.body).fontFamily; return pen.measureText(s).width; };
function draw() { if (tab === 'tree') drawTree(); else if (tab === 'table') drawTable(); else { drawLegend(); drawTimeline(); } }
function drawTimeline() {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
  const X = y => (y - view[0]) / (view[1] - view[0]) * W, years = view[1] - view[0];
  let out = '';
  // periods: overlapping ones get their own lane
  const lanes = [], bars = [];
  for (const z of db.periods.filter(z => groupShown(z)).filter(z => span(z.start) || span(z.end)).sort((a, b) => (span(a.start)?.[0] ?? -1e9) - (span(b.start)?.[0] ?? -1e9))) {
    const s = span(z.start), e = span(z.end);
    const x0 = s ? X(s[0]) : -20, x1 = Math.max(e ? X(e[1]) : W + 20, x0 + 6);
    if (x1 < 0 || x0 > W) continue;
    const tx = Math.max(x0, 0) + 8, end = Math.max(x1, tx + wide(z.name) + 4);
    let n = lanes.findIndex(v => v <= x0 + .5); if (n < 0) n = lanes.length;
    lanes[n] = end; bars.push({z, x0, x1, tx, n});
  }
  const lh = Math.min(30, H * .4 / Math.max(lanes.length, 1)), py = H - 30 - lanes.length * lh;
  const snaps = H < 300 ? [] : db.photos.filter(f => isShown('photos', f)).map(f => ({f, t:photoTime(f)})).filter(o => o.t), room = snaps.length ? 84 : 0, y0 = Math.round((py - 8 + 40 + room) / 2);
  // axis ticks
  const step = [1/12, 1/4, 1, 2, 5, 10, 20, 50, 100, 200].find(s => s / years * W > (s < 1 ? 74 : 56)) || 500;
  for (let i = Math.ceil(view[0] / step - 1e-6); i * step <= view[1]; i++) {
    const v = i * step, yr = Math.floor(v + 1e-6), mo = Math.round((v - yr) * 12);
    out += `<path d="M${X(v)} 0V${H - 24}" stroke="var(--line)"/><text class="tick" x="${X(v)}" y="${H - 8}" text-anchor="middle">${mo ? MON[mo] + ' ' : ''}${yr}</text>`;
  }
  for (const {z, x0, x1, tx, n} of bars) {
    const y = py + n * lh, l = Math.max(x0, -20), r = Math.min(x1, W + 20);
    const edge = (x, t) => t?.uncertain ? `<path d="M${x} ${y}v${lh - 5}" stroke="var(--bg)" stroke-width="4" stroke-dasharray="4 4"/>` : '';
    out += `<g data-id="${esc(z.id)}" data-list="periods" tabindex="0" role="button" aria-label="${esc(z.name)}" class="${cur?.id === z.id ? 'sel' : ''}"><rect x="${l}" y="${y}" width="${r - l}" height="${lh - 5}" rx="4" fill="${colorOf(z)}" fill-opacity=".24" stroke="${colorOf(z)}" stroke-width="${cur?.id === z.id ? 2.5 : 1.25}"/>${edge(l, z.start)}${edge(r, z.end)}<text x="${tx}" y="${y + (lh - 5) / 2 + 5}">${esc(z.name)}</text></g>`;
  }
  // photos: their own level above, close ones share a pile
  const piles = [];
  for (const o of snaps.map(o => ({...o, x:X((o.t.span[0] + o.t.span[1]) / 2)})).filter(o => o.x > -40 && o.x < W + 40).sort((a, b) => a.x - b.x)) {
    if (piles.length && o.x - piles.at(-1).x < 72) piles.at(-1).fs.push(o.f); else piles.push({x:o.x, fs:[o.f]});
  }
  let pics = '';
  for (const {x, fs} of piles) {
    const f = fs[0], n = fs.length, y = 66, url = Photos.urls.get(f.id), sel = cur?.list === 'photos' && fs.some(f => f.id === cur.id);
    out += `<path d="M${x} ${y + 64}V${y0}" stroke="var(--soft)" stroke-opacity=".45" stroke-dasharray="2 5"/>`;
    const frame = (dx, dy) => `<rect x="${x - 32 + dx}" y="${y + dy}" width="64" height="64" rx="4" fill="var(--bg)" stroke="var(${sel ? '--act' : '--soft'})" stroke-width="${sel ? 3 : 1.5}"/>`;
    pics += `<g data-id="${esc(f.id)}" data-list="photos" data-pile="${n > 1 ? esc(fs.map(f => f.id).join(' ')) : ''}" tabindex="0" role="button" aria-label="${esc(n > 1 ? n + ' photos' : 'Photo ' + f.caption)}">${n > 1 ? frame(5, -5) : ''}${frame(0, 0)}${url ? `<image href="${url}" x="${x - 29}" y="${y + 3}" width="58" height="58" preserveAspectRatio="xMidYMid slice"/>` : `<text x="${x}" y="${y + 37}" text-anchor="middle">?</text>`}${n > 1 ? `<circle cx="${x + 30}" cy="${y + 60}" r="13" fill="var(--act)"/><text x="${x + 30}" y="${y + 65}" text-anchor="middle" style="fill:var(--bg);font-weight:700">${n}</text>` : ''}</g>`;
  }
  out += `<path d="M0 ${y0}H${W}" stroke="var(--soft)" stroke-width="3"/>`;
  // points: from right to left, so no connector ever crosses a label
  const all = points().map(p => ({...p, x:X((p.s[0] + p.s[1]) / 2)})), vis = all.filter(p => p.x > -150 && p.x < W + 10).sort((a, b) => b.x - a.x);
  const rowH = 42, maxUp = Math.floor((y0 - 62 - room) / rowH), maxDn = Math.floor((py - y0 - 22) / rowH), done = [];
  let left = 0;
  for (const p of vis) {
    p.w = Math.max(wide(p.text), wide(fmtTime(p.time)));
    const row = side => Math.max(-1, ...done.filter(q => q.side === side && q.x < p.x + p.w + 16).map(q => q.row)) + 1;
    const u = row(-1), d = row(1), okU = u < maxUp, okD = d < maxDn;
    if (!okU && !okD) { left++; p.row = null; continue; }
    p.side = okU && (!okD || u < d || (u === d && done.length % 2 === 0)) ? -1 : 1; p.row = p.side < 0 ? u : d; done.push(p);
  }
  const spots = new Set(); // unlabelled points on the same spot are drawn once
  for (const p of vis.sort((a, b) => a.x - b.x)) {
    if (p.row === null && cur?.id !== p.id) { const s = Math.round(p.x / 3) + p.color; if (spots.has(s)) continue; spots.add(s); }
    const a = X(p.s[0]), b = X(p.s[1]), w = b - a, sel = cur?.id === p.id && (!cur.moment || cur.moment === p.kind), unsure = p.time.uncertain;
    const fill = unsure ? 'fill="var(--bg)" stroke-dasharray="4 3"' : `fill="${p.color}"${p.time.between ? ' fill-opacity=".3"' : ''}`;
    const mark = w > 16 ? `<rect x="${a}" y="${y0 - 7}" width="${w}" height="14" rx="7" ${fill} stroke="${p.color}" stroke-width="2"/>` : `<circle cx="${p.x}" cy="${y0}" r="${sel ? 9 : 7}" ${fill} stroke="${p.color}" stroke-width="2"/>`;
    let lab = '';
    if (p.row !== null) {
      const ty = p.side < 0 ? y0 - 38 - p.row * rowH : y0 + 34 + p.row * rowH;
      lab = `<path d="M${p.x} ${y0 + p.side * 8}V${p.side < 0 ? ty - 12 : ty + 18}" stroke="${p.color}" stroke-width="1.5"/><rect x="${p.x}" y="${ty - 14}" width="${p.w + 10}" height="36" fill="transparent"/><text x="${p.x + 6}" y="${ty}">${esc(p.text)}</text><text class="tick" x="${p.x + 6}" y="${ty + 17}">${esc(fmtTime(p.time))}</text>`;
    }
    out += `<g data-id="${esc(p.id)}" data-list="${p.list}" data-kind="${p.kind}" tabindex="0" role="button" aria-label="${esc(p.text + ', ' + fmtTime(p.time))}" class="${sel ? 'sel' : ''}"><circle cx="${p.x}" cy="${y0}" r="16" fill="transparent"/>${lab}${mark}</g>`;
  }
  svg.innerHTML = out + pics;
  const quiet = groups().some(g => !g.on), gone = db.persons.filter(p => p.hidden).length; $('b-people').textContent = gone ? `People ${db.persons.length - gone}/${db.persons.length}` : 'People';
  $('hint').textContent = left ? `${left} more ${left > 1 ? 'labels' : 'label'}: zoom in` : firstRun ? 'Example data. Tap a point to see how old everyone was.' : (gone || quiet) && !all.length ? (quiet ? 'Nothing to show. Switch groups on in the legend.' : 'Everyone is hidden. Tap People to choose.') : !all.length && !db.periods.length && !db.photos.length ? 'Nothing dated yet. Tap Add to begin.' : '';
}

/* ---------- legend: colors, and what is switched on ---------- */
function groups() {
  const n = r => [...db.events, ...db.periods].filter(r).length, t = (id, color, count) => ({id, type:1, name:TYPES[id], color, count, on:!typeOff(id)});
  return [t('births', 'var(--act)', db.persons.filter(p => p.birth?.time).length), t('deaths', 'var(--soft)', db.persons.filter(p => p.death?.time).length), t('weddings', '#d4552f', db.weddings.filter(w => w.time).length),
    ...db.categories.map(c => ({id:c.id, name:c.name || 'Unnamed category', color:c.color, count:n(r => r.category === c.id), on:!c.hidden, cat:1})), t('other', PLAIN, n(r => !r.category))];
}
const toggleGroup = (id, type) => { if (type) db.hiddenTypes = typeOff(id) ? db.hiddenTypes.filter(t => t !== id) : [...db.hiddenTypes || [], id]; else { const c = db.categories.find(c => c.id === id); if (c.hidden) delete c.hidden; else c.hidden = true; } };
function drawLegend() {
  const el = $('chips'), x = el.scrollLeft, had = document.activeElement?.dataset?.group;
  el.innerHTML = groups().filter(g => g.cat || g.count || !g.on).map(g => `<button data-group="${esc(g.id)}" data-type="${g.type ? 1 : ''}" aria-pressed="${g.on}" title="${g.on ? 'Hide' : 'Show'} ${esc(g.name)}"><i style="--c:${g.color}"></i>${esc(g.name)}</button>`).join('');
  el.scrollLeft = x; if (had) [...el.children].find(b => b.dataset.group === had)?.focus({preventScroll:true});
}
$('chips').onclick = e => { const b = e.target.closest('[data-group]'); if (b) change(() => toggleGroup(b.dataset.group, b.dataset.type)); };

/* ---------- table ---------- */
const COLS = [['what','What'],['type','Type'],['start','Start'],['end','End'],['cat','Category'],['who','People'],['place','Place'],['text','Description']];
let order = {key:'start', up:true}, limit = 300;
function tableRows() {
  const who = ps => ps.map(p => nameOf(p, names)).join(', '), out = [];
  const add = (list, r, kind, type, what, start, end, ps, place) => out.push({list, id:r.id, kind, type, what, start:start ? fmtTime(start) : '', s:span(start), end:end ? fmtTime(end) : '', e:span(end), cat:catOf(r)?.name || '', color:list === 'periods' ? colorOf(r) : catOf(r)?.color, who:who(ps), place:place || '', text:r.description || ''});
  for (const p of db.persons) { if (p.birth) add('persons', p, 'birth', 'Birth', '* ' + nameOf(p, names), p.birth.time, null, [p], p.birth.location); if (p.death) add('persons', p, 'death', 'Death', '† ' + nameOf(p, names), p.death.time, null, [p], p.death.location); }
  for (const w of db.weddings) add('weddings', w, 'at', 'Wedding', weddingName(w, names), w.time, null, byIds(w.persons), w.location);
  for (const e of db.events) add('events', e, 'at', 'Event', e.title || 'Event', e.time, null, byIds(e.persons), e.location);
  for (const z of db.periods) add('periods', z, '', 'Period', z.name || 'Period', z.start, z.end, []);
  return out;
}
function drawTable() {
  const q = $('q').value.trim().toLowerCase(), type = $('q-type').value, {key, up} = order, all = tableRows();
  const rows = all.filter(r => (!type || r.type === type) && (!q || [r.what, r.type, r.start, r.end, r.cat, r.who, r.place, r.text].join(' ').toLowerCase().includes(q)));
  const val = r => key === 'start' ? r.s?.[0] : key === 'end' ? r.e?.[1] : r[key].replace(/^[*†∞] /, '').toLowerCase() || undefined;
  rows.sort((a, b) => { const x = val(a), y = val(b); if (x === undefined || y === undefined) return (x === undefined) - (y === undefined) || (a.s?.[0] ?? 9999) - (b.s?.[0] ?? 9999); // empty cells always last
    return (typeof x === 'string' ? x.localeCompare(y, undefined, {numeric:true}) : x - y) * (up ? 1 : -1) || (a.s?.[0] ?? 9999) - (b.s?.[0] ?? 9999); });
  $('cols').innerHTML = COLS.map(([k, n]) => `<th aria-sort="${k !== key ? 'none' : up ? 'ascending' : 'descending'}"><button data-sort="${k}">${n}<span aria-hidden="true">${k !== key ? '' : up ? ' ↑' : ' ↓'}</span></button></th>`).join('');
  const sel = r => cur?.id === r.id && cur.list === r.list && (!cur.moment || cur.moment === r.kind);
  $('rows').innerHTML = rows.slice(0, limit).map(r => `<tr data-id="${esc(r.id)}" data-list="${r.list}" data-kind="${r.kind}" class="${sel(r) ? 'sel' : ''}"><td><button>${esc(r.what)}</button></td><td>${r.type}</td><td class="d">${esc(r.start)}</td><td class="d">${esc(r.end)}</td><td>${r.color ? `<i style="--c:${r.color}"></i>` : ''}${esc(r.cat)}</td><td>${esc(r.who)}</td><td>${esc(r.place)}</td><td><div class="clip">${esc(r.text)}</div></td></tr>`).join('');
  $('q-count').textContent = rows.length === all.length ? count(all.length, 'entry', 'entries') : `${rows.length.toLocaleString('en')} of ${count(all.length, 'entry', 'entries')}`;
  $('q-more').hidden = rows.length <= limit; $('q-none').hidden = rows.length > 0;
}
const fresh = () => { limit = 300; $('sheet').scrollTop = 0; drawTable(); };
$('q').oninput = fresh; $('q-type').onchange = fresh; $('q-more').onclick = () => { limit += 300; drawTable(); };
$('cols').onclick = e => { const k = e.target.closest('[data-sort]')?.dataset.sort; if (!k) return; order = {key:k, up:order.key === k ? !order.up : true}; fresh(); $('cols').querySelector(`[data-sort=${k}]`).focus(); };
$('rows').onclick = e => { const r = e.target.closest('tr'); if (!r) return; const d = {...r.dataset}, t = d.list === 'persons' ? person(d.id)[d.kind]?.time : db[d.list].find(x => x.id === d.id).time; tap(t ? d : {list:d.list, id:d.id}); };

/* ---------- family tree ---------- */
const cut = (s, w) => { if (wide(s) <= w) return s; while (s.length > 1 && wide(s + '…') > w) s = s.slice(0, -1); return s.trim() + '…'; };
const yearOf = t => (t.date ? t.date.slice(0, 4) : t.between.map(d => d.slice(0, 4)).filter((v, i, a) => a.indexOf(v) === i).join('–')) + (t.uncertain ? '?' : '');
const life = p => [p.birth?.time && '* ' + yearOf(p.birth.time), p.death?.time && '† ' + yearOf(p.death.time)].filter(Boolean).join('  ');
function drawTree() {
  if (!svg.clientWidth) return;
  tree ||= layoutTree(); if (!eye) fitTree(.72);
  const {w, h} = CARD, dash = {parents:'3 4', sibling:'3 4'};
  let out = tree.lines.map(l => `<path d="${l.d}" fill="none" stroke="var(--soft)" stroke-width="1.75" ${dash[l.kind] ? `stroke-dasharray="${dash[l.kind]}"` : ''}/>`).join('');
  out += tree.lines.filter(l => l.wedding).map(l => { const r = db.weddings.find(v => v.id === l.wedding); return `<g data-id="${esc(l.wedding)}" data-list="weddings" tabindex="0" role="button" aria-label="${esc('Wedding ' + weddingName(r) + ' ' + fmtTime(r.time))}"><circle cx="${l.x}" cy="${l.y}" r="20" fill="transparent"/><circle cx="${l.x}" cy="${l.y}" r="11" fill="var(--bg)" stroke="#d4552f" stroke-width="${cur?.id === l.wedding ? 3 : 1.5}"/><text x="${l.x}" y="${l.y + 5}" text-anchor="middle">∞</text></g>`; }).join('');
  if (tree.looseY !== null) out += `<text class="tick" x="0" y="${tree.looseY - 14}">Not linked to anyone yet</text>`;
  for (const {p, x, y} of tree.cards) {
    const sel = cur?.id === p.id, has = ownName(p), dates = life(p), name = has ? ownName(p, names) : 'Unnamed';
    out += `<g data-id="${esc(p.id)}" data-list="persons" tabindex="0" role="button" aria-label="${esc(nameOf(p) + ' ' + dates)}" class="${sel ? 'sel' : ''}"><rect x="${x - w / 2}" y="${y}" width="${w}" height="${h}" rx="8" fill="var(${sel ? '--pick' : '--field'})" stroke="var(${sel ? '--act' : '--line'})" stroke-width="${sel ? 3 : 1.5}" ${has ? '' : 'stroke-dasharray="5 4"'}/><text x="${x}" y="${y + (dates ? 23 : 32)}" text-anchor="middle" ${has ? '' : 'style="fill:var(--soft)"'}>${esc(cut(name, w - 14))}</text>${dates ? `<text class="tick" x="${x}" y="${y + 42}" text-anchor="middle">${esc(cut(dates, w - 8))}</text>` : ''}</g>`;
  }
  svg.innerHTML = `<g id="world">${out}</g>`; moveTree();
  $('hint').textContent = !db.persons.length ? 'No people yet. Tap Add to begin.' : firstRun ? 'Example data. Tap a person to edit.' : '';
}
const moveTree = () => $('world')?.setAttribute('transform', `translate(${eye.x} ${eye.y}) scale(${eye.k})`);
function fitTree(least) { // least: smallest scale that is still readable, 0 to show everything
  tree ||= layoutTree();
  const W = svg.clientWidth, H = svg.clientHeight, y0 = 72, k = Math.max(least, Math.min(1.25, (W - 32) / tree.w, (H - y0 - 16) / tree.h));
  eye = {k, x:Math.max(16, (W - tree.w * k) / 2), y:y0 + Math.max(0, (H - y0 - 16 - tree.h * k) / 2)}; moveTree();
}
function reveal() { // bring the selected person into view after the panel has opened
  const c = tab === 'tree' && cur?.list === 'persons' && tree?.cards.find(c => c.p.id === cur.id); if (!c) return;
  if (eye.k < .3) { const W = svg.clientWidth, H = svg.clientHeight; eye = {k:.8, x:W / 2 - c.x * .8, y:H / 2 - (c.y + CARD.h / 2) * .8}; } // too small to read
  const W = svg.clientWidth, H = svg.clientHeight, hw = CARD.w / 2 * eye.k + 12, x = eye.x + c.x * eye.k, a = eye.y + c.y * eye.k, b = a + CARD.h * eye.k;
  if (x < hw || x > W - hw) eye.x += W / 2 - x;
  if (a < 66 || b > H - 8) eye.y += Math.max(66, (H - CARD.h * eye.k) / 2) - a;
  moveTree();
}

/* ---------- pan, pinch, wheel, tap ---------- */
const zoomAt = (px, k, py = svg.clientHeight / 2) => {
  if (tab === 'tree') { const n = Math.min(2.5, Math.max(Math.min(.08, eye.k), eye.k / k)), f = n / eye.k; eye = {k:n, x:px - (px - eye.x) * f, y:py - (py - eye.y) * f}; return moveTree(); }
  const y = view[0] + px / svg.clientWidth * (view[1] - view[0]), w = Math.min(600, Math.max(.3, (view[1] - view[0]) * k)); k = w / (view[1] - view[0]);
  view = [y - (y - view[0]) * k, y + (view[1] - y) * k]; draw();
};
function tap(d) { // a point shows the moment, everything else opens its entry
  trail = [];
  if (d.pile) cur = {page:'pile', ids:d.pile.split(' ')};
  else if (d.kind && d.list !== 'periods') cur = {moment:d.kind, list:d.list, id:d.id};
  else cur = {list:d.list, id:d.id};
  settle();
}
const ptr = new Map(); let moved = 0, hit = null;
const spot = e => { const r = svg.getBoundingClientRect(); return {x:e.clientX - r.left, y:e.clientY - r.top}; };
svg.onpointerdown = e => {
  if (!ptr.size) { moved = 0; hit = e.target.closest('[data-id]')?.dataset; hit = hit && {...hit}; } else moved = 99;
  ptr.set(e.pointerId, spot(e)); svg.setPointerCapture(e.pointerId);
};
svg.onpointermove = e => {
  if (!ptr.has(e.pointerId)) return;
  const p = spot(e), old = ptr.get(e.pointerId), W = svg.clientWidth;
  if (ptr.size === 1) {
    moved += Math.hypot(p.x - old.x, p.y - old.y); ptr.set(e.pointerId, p); if (moved < 6) return;
    if (tab === 'tree') { eye.x += p.x - old.x; eye.y += p.y - old.y; return moveTree(); }
    const d = (old.x - p.x) / W * (view[1] - view[0]); view = [view[0] + d, view[1] + d]; draw();
  } else if (ptr.size === 2) {
    const o = [...ptr].find(([i]) => i !== e.pointerId)[1], far = q => Math.max(20, tab === 'tree' ? Math.hypot(q.x - o.x, q.y - o.y) : Math.abs(q.x - o.x));
    ptr.set(e.pointerId, p); if (tab === 'tree') { eye.x += (p.x - old.x) / 2; eye.y += (p.y - old.y) / 2; } zoomAt((p.x + o.x) / 2, far(old) / far(p), (p.y + o.y) / 2);
  }
};
svg.onpointerup = e => { if (ptr.delete(e.pointerId) && !ptr.size && moved < 6 && hit) tap(hit); };
svg.onpointercancel = e => ptr.delete(e.pointerId);
svg.addEventListener('wheel', e => { e.preventDefault(); const p = spot(e); zoomAt(p.x, Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .004), p.y); }, {passive:false});
svg.onkeydown = e => { const g = e.target.closest('[data-id]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap({...g.dataset}); } };
$('z-in').onclick = () => zoomAt(svg.clientWidth / 2, .6); $('z-out').onclick = () => zoomAt(svg.clientWidth / 2, 1 / .6); $('z-fit').onclick = fit;

/* ---------- tabs and name style ---------- */
function showTab(t) {
  tab = t; keepView();
  $('table').hidden = t !== 'table'; svg.style.display = t === 'table' ? 'none' : ''; $('zoom').hidden = $('lead').hidden = t === 'table'; $('legend').hidden = t !== 'timeline';
  for (const n of ['timeline', 'tree', 'table']) $('t-' + n).setAttribute('aria-current', n === t ? 'page' : 'false');
  $('b-people').hidden = t === 'tree';
  svg.setAttribute('aria-label', t === 'tree' ? 'Family tree' : 'Timeline'); draw(); reveal(); if (t === 'timeline' && !timelineFitted) fit();
}
$('t-table').onclick = () => showTab('table');
$('t-timeline').onclick = () => showTab('timeline'); $('t-tree').onclick = () => showTab('tree');
$('names').value = names; $('names').onchange = e => { names = e.target.value; keepView(); draw(); };

/* ---------- panel ---------- */
const rec = () => db[cur.list]?.find(r => r.id === cur.id);
const get = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);
function set(o, path, v) {
  const [a, b] = path.split('.'); if (!b) return void (o[a] = v);
  o[a] = {time:null, location:null, ...o[a], [b]:v}; if (o[a].time === null && !o[a].location) o[a] = null;
}
const text = (label, path) => `<label for="f-${path}">${label}</label><input id="f-${path}" data-f="${path}" value="${esc(get(rec(), path))}" autocomplete="off">`;
const time = (label, path) => `<label for="f-${path}">${label}</label><input id="f-${path}" data-t="${path}" value="${esc(fmtTime(get(rec(), path)))}" autocomplete="off" placeholder="e.g. May 1953"><p class="read" id="r-${path}"></p>`;
const about = () => `<label for="f-description">Description</label><textarea id="f-description" data-f="description" rows="3">${esc(rec().description)}</textarea>`;
const catField = r => `<label for="f-cat">Category, such as one person's journey</label><input id="f-cat" data-cat list="cats" value="${esc(catOf(r)?.name)}" autocomplete="off"><datalist id="cats">${db.categories.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>`;
const head = t => `<div class="top">${trail.length ? '<button data-act="back">Back</button>' : ''}<h2 id="title">${esc(t)}</h2><button data-act="close">Close</button></div>`;
const option = q => { const b = q.birth?.time; return `<option value="${esc(q.id)}">${esc(nameOf(q) + (b ? ', * ' + fmtTime(b) : ''))}</option>`; };
const go = (list, id, name, small) => `<button class="go" data-act="open" data-list="${list}" data-id="${esc(id)}">${esc(name)}${small ? `<small>${esc(small)}</small>` : ''}</button>`;

function relBlock(p, role, title, one) {
  const rel = relatives(p, role), can = candidates(p, role), full = role === 'parent' && p.parents.length > 1;
  return `<h3>${title}</h3>` + (rel.map(o => `<div class="row">${go('persons', o.p.id, nameOf(o.p), o.via)}${o.wedding ? `<button class="x" data-act="open" data-list="weddings" data-id="${esc(o.wedding)}">Wedding</button>` : o.via ? '' : `<button class="x" data-act="unlink" data-role="${role}" data-id="${esc(o.p.id)}" data-link="${esc(o.link)}" aria-label="Unlink ${esc(nameOf(o.p))}">Unlink</button>`}</div>`).join('') || '<p class="none">None linked</p>')
    + (full ? '' : `<div class="addrow"><select id="s-${role}" data-rel="${role}" aria-label="Link an existing person as ${one}" ${can.length ? '' : 'disabled'}><option value="">${can.length ? 'Link existing person' : 'No one else fits'}</option>${can.map(option).join('')}</select><button data-act="newrel" data-role="${role}">New ${one}</button></div>`);
}
function peopleBlock(r, max) {
  const can = db.persons.filter(p => !r.persons.includes(p.id));
  return '<h3>People</h3>' + (byIds(r.persons).map(p => `<div class="row">${go('persons', p.id, nameOf(p))}<button class="x" data-act="drop" data-id="${esc(p.id)}">Remove</button></div>`).join('') || '<p class="none">No one added</p>')
    + (r.persons.length >= max ? '' : `<div class="addrow"><select id="s-people" data-people aria-label="Add an existing person" ${can.length ? '' : 'disabled'}><option value="">Add existing person</option>${can.map(option).join('')}</select><button data-act="newin">New person</button></div>`);
}
const pic = f => { const u = Photos.urls.get(f.id); return u ? `<img src="${u}" alt="${esc(f.caption || 'Photo')}">` : '<span>Image missing on this device</span>'; };
const grid = fs => `<div class="grid">${fs.map(f => `<button data-act="open" data-list="photos" data-id="${esc(f.id)}" aria-label="${esc(f.caption || 'Photo')}">${pic(f)}</button>`).join('')}</div>`;
const picker = (label, cls = '') => `<label class="pick ${cls}">${label}<input type="file" id="f-photos" accept="image/*" multiple data-photos></label>`;
const photoBlock = (list, r) => { const fs = photosOf(list, r.id); return '<h3>Photos</h3>' + (fs.length ? grid(fs) : '') + picker('Add photos'); };

/* ---------- a moment: what happened and how old everyone was ---------- */
function momentPage() {
  const r = rec(), k = cur.moment, isP = cur.list === 'persons', ev = isP ? r[k] : r, low = isP && nameOf(r).replace(/^Unnamed/, 'unnamed');
  if (!ev?.time) { cur = {list:cur.list, id:cur.id}; return entryPage(); }
  const who = isP ? [r] : byIds(r.persons), kin = kinAt(who, ev.time, k === 'birth' ? ['Parents','Siblings','Grandparents','Uncles and aunts'] : ['Partners','Children','Parents','Siblings','Grandparents','Uncles and aunts']);
  const row = (p, age, note) => `<div class="row">${go('persons', p.id, nameOf(p), note)}<span class="age">${esc(age)}</span></div>`;
  const title = k === 'birth' ? 'Birth of ' + low : k === 'death' ? 'Death of ' + low : cur.list === 'weddings' ? 'Wedding of ' + (byIds(r.persons).map(p => nameOf(p)).join(' and ') || 'unknown people') : r.title || 'Event';
  // with several people involved, say whose relative it is
  const whose = (p, role) => who.length < 2 ? '' : 'of ' + who.filter(w => KIN[role](w).includes(p)).map(w => nameOf(w, 'first')).join(' and ');
  const own = who.map(p => ({p, age:ageAt(p.birth?.time, ev.time)})), gone = p => p.death?.time && before(days(p.death.time)[1], days(ev.time)[0]);
  return head(title) + `<p class="when">${esc(fmtTime(ev.time))}${ev.location ? `<small>${esc(ev.location)}</small>` : ''}${k === 'death' && own[0].age ? `<small>Age: ${esc(own[0].age)}</small>` : ''}${catOf(r)?.name ? `<small>${esc(catOf(r).name)}</small>` : ''}</p>${!isP && r.description ? `<p class="story">${esc(r.description)}</p>` : ''}`
    + (!isP && own.length ? '<h3>' + (cur.list === 'weddings' ? 'Couple' : 'People involved') + '</h3>' + own.map(o => row(o.p, gone(o.p) ? '† ' + yearOf(o.p.death.time) : o.age ?? 'not born yet')).join('') : '')
    + kin.map(g => `<h3>${g.role}</h3>` + g.alive.map(o => row(o.p, o.age, [whose(o.p, g.role), o.d && 'died around this time, ' + fmtTime(o.d)].filter(Boolean).join('; '))).join('') + (g.dead.length ? `<p class="none">Already died: ${g.dead.map(o => esc(nameOf(o.p) + ' (' + yearOf(o.d) + ')')).join(', ')}</p>` : '')).join('')
    + (who.length && !kin.length ? '<p class="none">No relatives linked who lived at this time.</p>' : '') + (isP ? '<h3>On the timeline</h3>' + lineBlock(r) : photoBlock(cur.list, r))
    + `<button class="wide edit" data-act="open" data-list="${cur.list}" data-id="${esc(r.id)}">${isP ? 'Open entry of ' + esc(nameOf(r)) : 'Edit this entry'}</button>`;
}
const entryPage = () => head(titleOf(cur.list, rec())) + ENTRY[cur.list](rec()) + (['photos', 'categories'].includes(cur.list) ? '' : photoBlock(cur.list, rec())) + '<button class="del" data-act="delete">Delete this entry</button>';
const holderName = a => { const r = db[a.list].find(r => r.id === a.id); return r ? titleOf(a.list, r) : ''; };

/* ---------- choosing who is on the timeline ---------- */
function lineBlock(p) {
  const row = (label, way) => { const l = familyLine(p, way), on = l.filter(q => !q.hidden).length; return l.length ? `<div class="row"><span class="fill">${label}<small>${on} of ${l.length} shown</small></span><button class="x" data-act="line" data-way="${way}" data-on="1" data-id="${esc(p.id)}" ${on === l.length ? 'disabled' : ''}>Show</button><button class="x" data-act="line" data-way="${way}" data-id="${esc(p.id)}" ${on ? '' : 'disabled'}>Hide</button></div>` : ''; };
  return `<label class="check"><input type="checkbox" id="f-me" data-shown="${esc(p.id)}" ${p.hidden ? '' : 'checked'}>Show ${esc(nameOf(p).replace(/^Unnamed/, 'unnamed'))}</label>${row('Ancestors', 'up')}${row('Descendants and their partners', 'down')}<button class="wide" data-act="only" data-id="${esc(p.id)}">Show only this family line</button>`;
}
function peopleRows() {
  const q = (cur.q || '').trim().toLowerCase(), all = db.persons.filter(p => (nameOf(p) + ' ' + (p.birthName || '')).toLowerCase().includes(q)).sort((a, b) => (born(a)?.[0] ?? 9999) - (born(b)?.[0] ?? 9999));
  return all.slice(0, 150).map(p => `<label class="check line"><input type="checkbox" data-shown="${esc(p.id)}" ${p.hidden ? '' : 'checked'}><span>${esc(nameOf(p))}<small>${esc(life(p) || 'No dates')}</small></span></label>`).join('') + (all.length > 150 ? `<p class="none">${all.length - 150} more. Search to find them.</p>` : '') || '<p class="none">Nobody found</p>';
}

const titleOf = (list, r) => list === 'categories' ? r.name || 'New category' : list === 'photos' ? r.caption || 'Photo' : list === 'persons' ? nameOf(r) : list === 'weddings' ? weddingName(r) : list === 'events' ? r.title || 'New event' : r.name || 'New period';
const ENTRY = {
  categories: c => text('Name', 'name') + about() + `<label for="f-color">Color</label><input type="color" id="f-color" data-f="color" value="${esc(c.color)}"><label class="check"><input type="checkbox" id="f-catshown" data-catshown ${c.hidden ? '' : 'checked'}>Show on the timeline</label>`
    + '<h3>Entries</h3>' + ([['events', db.events], ['periods', db.periods]].flatMap(([l, rs]) => rs.filter(r => r.category === c.id).map(r => `<div class="row">${go(l, r.id, titleOf(l, r), fmtTime(r.time || r.start))}</div>`)).join('') || '<p class="none">None yet. Choose this category in an event or period.</p>'),
  photos: f => `<button class="big" data-act="view" data-id="${esc(f.id)}" aria-label="Show full screen">${pic(f)}</button>` + text('Caption', 'caption') + about() + time('Date', 'time')
    + (!f.time && photoTime(f) ? `<p class="none">Without its own date it is shown at ${esc(photoTime(f).text)}.</p>` : !f.time ? '<p class="none">Add a date to show this photo on the timeline.</p>' : '')
    + '<h3>Belongs to</h3>' + (f.attachedTo.map((a, i) => `<div class="row">${go(a.list, a.id, holderName(a))}<button class="x" data-act="detach" data-i="${i}">Remove</button></div>`).join('') || '<p class="none">Nothing yet</p>')
    + `<select id="s-attach" data-attach aria-label="Add a person or entry"><option value="">Add a person or entry</option>${[['persons','People'],['weddings','Weddings'],['events','Events'],['periods','Periods']].map(([l, n]) => `<optgroup label="${n}">${db[l].filter(r => !f.attachedTo.some(a => a.list === l && a.id === r.id)).map(r => `<option value="${l}:${esc(r.id)}">${esc(titleOf(l, r))}</option>`).join('')}</optgroup>`).join('')}</select>`,
  persons: p => `<div class="two"><div>${text('First name', 'firstName')}</div><div>${text('Nickname', 'nickname')}</div><div>${text('Last name', 'lastName')}</div><div>${text('Birth name', 'birthName')}</div></div>
    <div class="two"><div>${time('Born', 'birth.time')}</div><div>${text('Birthplace', 'birth.location')}</div><div>${time('Died', 'death.time')}</div><div>${text('Place of death', 'death.location')}</div></div>${about()}
    ${relBlock(p, 'parent', 'Parents', 'parent')}${relBlock(p, 'child', 'Children', 'child')}${relBlock(p, 'partner', 'Partners', 'partner')}${relBlock(p, 'sibling', 'Siblings', 'sibling')}<h3>On the timeline</h3>${lineBlock(p)}`
    + (ev => ev.length ? '<h3>Events</h3>' + ev.map(e => `<div class="row">${go('events', e.id, e.title || 'Event', fmtTime(e.time))}</div>`).join('') : '')(db.events.filter(e => e.persons.includes(p.id))),
  weddings: w => time('Date', 'time') + text('Place', 'location') + about() + peopleBlock(w, 2),
  events: e => text('What happened', 'title') + time('Date', 'time') + text('Place', 'location')
    + catField(e) + about() + peopleBlock(e, 99),
  periods: z => text('Name', 'name') + `<div class="two"><div>${time('Start', 'start')}</div><div>${time('End, empty if ongoing', 'end')}</div></div>${catField(z)}${about()}<label for="f-color">Own color, used without a category</label><input type="color" id="f-color" data-f="color" value="${esc(z.color)}">
    <label class="check"><input type="checkbox" id="f-showStart" data-c="showStart" ${z.showStart ? 'checked' : ''}>Show start as a point</label><label class="check"><input type="checkbox" id="f-showEnd" data-c="showEnd" ${z.showEnd ? 'checked' : ''}>Show end as a point</label>`,
};
const count = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
function gedcomPage() {
  const {name, data:d, info, same, media, files, fresh, extra} = pending, years = d.persons.map(born).filter(Boolean), li = a => a.filter(Boolean).map(t => `<li>${esc(t)}</li>`).join('');
  const notes = li([same.size && !fresh && `${count(same.size, 'person', 'people')} already on your timeline (same name and birth year). They are linked, not duplicated, and your own details stay.`,
    info.approx && `${count(info.approx, 'date')} like “before 1900” or “after 1900” will be shown as uncertain, 1900?.`, info.stand && `${count(info.stand, 'missing birth or death date')} filled from baptism or burial, marked uncertain.`,
    info.unread && `${count(info.unread, 'date')} could not be read and stay empty.`, info.undated && `${count(info.undated, 'life event')} without a readable date left out.`, info.families && `${count(info.families, 'link')} to adoptive, foster or further parents left out.`,
    info.bad && `${count(info.bad, 'line')} of the file could not be read.`, media.length && (files ? '' : `${count(media.length, 'photo link')} in the file. The pictures are not part of a .ged file, so add them yourself.`), 'Notes become descriptions. Sources are not imported.',
    d.persons.length > 1500 && 'This is a large family. The app may feel slow on a tablet.']);
  return head('Import GEDCOM') + `<p class="when">${esc(name)}<small>${years.length ? `Births from ${Math.floor(Math.min(...years.map(y => y[0])))} to ${Math.floor(Math.max(...years.map(y => y[0])))}` : 'No birth dates'}</small></p>
    <ul>${li([count(d.persons.length, 'person', 'people'), count(d.weddings.length, 'wedding'), files && media.length && count(media.length, 'photo')])}</ul>
    ${d.events.length ? `<label class="check"><input type="checkbox" id="f-extra" data-extra ${extra ? 'checked' : ''}>Include ${esc(count(d.events.length, 'life event'))}, such as moves and jobs</label>` : ''}
    <h3>Good to know</h3><ul>${notes}</ul>
    ${fresh ? '' : '<button class="wide strong" data-act="gedadd">Add to my timeline</button>'}<button class="wide ${fresh ? 'strong' : ''}" data-act="gednew">${fresh ? 'Import' : 'Replace my timeline'}</button><button class="wide" data-act="close">Cancel</button><p class="none">Undo reverses either choice.</p>`;
}
async function takeGedcom(replace) {
  const {data, media, files, same, extra} = pending; if (!extra) data.events = [];
  const keep = new Set(data.events.map(e => e.id)), {data:n, idOf} = replace ? {data, idOf:a => a} : mergeDb(db, data, same); let bad = 0;
  if (files) { // pictures from a GEDZIP or a ZIP with the .ged file and its images
    const base = s => s.replace(/\\/g, '/').split('/').pop().toLowerCase(), byName = new Map([...files.keys()].map(k => [base(k), k])), done = new Map();
    for (const [i, m] of media.entries()) {
      if (m.at.list === 'events' && !keep.has(m.at.id)) continue;
      const k = files.has(m.file) ? m.file : byName.get(base(m.file)), at = idOf(m.at); if (!k) { bad++; continue; }
      if (done.has(k)) { const f = done.get(k); if (f && !f.attachedTo.some(a => a.list === at.list && a.id === at.id)) f.attachedTo.push(at); continue; }
      toast(`Reading photo ${i + 1} of ${media.length}…`); const id = uid();
      try { await Photos.put(id, await files.get(k)()); const f = {id, file:`photos/${id}.jpg`, caption:m.caption, description:null, time:null, attachedTo:[at]}; n.photos.push(f); done.set(k, f); }
      catch (e) { if (e?.name === 'QuotaExceededError') return toast('This device has no space left for the photos. Nothing was imported.'); done.set(k, null); bad++; }
    }
  }
  const before = db.persons.length; cur = null; trail = []; pending = null;
  change(() => { db = n; }); eye = null; draw(); if (tab === 'timeline') fit();
  if (n.persons.length > 60) { cur = {page:'people'}; settle(); } // a big family: choose who to show
  if (storeOk) toast(`Imported ${count(replace ? n.persons.length : n.persons.length - before, 'person', 'people')}` + (bad ? `. ${count(bad, 'photo')} could not be read.` : ''));
}
const PAGES = {
  cats: () => head('Categories') + '<p class="none">Tick what the timeline shows. Tap a category to change its name, color or description.</p>' + groups().map(g => `<div class="row"><label class="check"><input type="checkbox" data-grouptoggle="${esc(g.id)}" data-type="${g.type ? 1 : ''}" ${g.on ? 'checked' : ''} aria-label="Show ${esc(g.name)}"></label><i style="--c:${g.color}"></i>${g.cat ? go('categories', g.id, g.name, count(g.count, 'entry', 'entries')) : `<span class="fill">${g.name}<small>${count(g.count, 'entry', 'entries')}</small></span>`}</div>`).join('') + '<button class="wide" data-act="create" data-list="categories">New category</button>',
  people: () => { const f = cur.focus && person(cur.focus), n = db.persons.filter(p => !p.hidden).length;
    return head('People on the timeline') + `<p class="none">${n} of ${db.persons.length} shown. Weddings, events and photos follow their people. The family tree always shows everyone.</p>
    <div class="two"><button data-act="everyone" data-on="1">Show all</button><button data-act="everyone">Hide all</button></div>
    <h3>By family line</h3><select id="s-focus" data-focus aria-label="Choose a person"><option value="">Choose a person</option>${[...db.persons].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map(p => option(p).replace('<option', p === f ? '<option selected' : '<option')).join('')}</select>${f ? lineBlock(f) : ''}
    <h3>One by one</h3><label for="f-who">Search</label><input id="f-who" type="search" data-who value="${esc(cur.q)}" autocomplete="off"><div id="who">${peopleRows()}</div>`; },
  gedcom: () => pending ? gedcomPage() : head('Import GEDCOM'),
  add: () => head('Add') + [['persons','Person'],['weddings','Wedding'],['events','Event'],['periods','Period']].map(([l, n]) => `<button class="wide" data-act="create" data-list="${l}">${n}</button>`).join('') + picker('Photos', 'wide'),
  pile: () => { const fs = db.photos.filter(f => cur.ids.includes(f.id)); return head(fs.length + ' photos') + grid(fs); },
  all: () => head('Entries') + `<label for="f-search">Search</label><input id="f-search" type="search" data-search autocomplete="off"><div id="hits">${hits('')}</div>`,
  file: () => head('File') + `<p>Everything is saved in this browser on this device. Export regularly as a backup.</p>
    ${framed ? '' : '<button class="wide" data-act="download">Export backup with photos (ZIP)</button>'}<button class="wide" data-act="copy">Copy JSON without photos</button>
    <label for="f-import">Import a backup (ZIP or JSON) or a family tree from another program (GEDCOM, .ged). A backup replaces what is open; Undo brings it back.</label><input id="f-import" type="file" data-import style="padding:8px">
    <p class="read bad" id="import-msg"></p><button class="wide" data-act="empty">Start with an empty timeline</button><button class="wide" data-act="sample">Load the example data</button>`,
};
function hits(q) {
  q = q.trim().toLowerCase();
  return [['persons','People'],['weddings','Weddings'],['events','Events'],['periods','Periods'],['photos','Photos']].map(([l, n]) => {
    const key = r => (l === 'photos' ? photoTime(r)?.span : span(l === 'persons' ? r.birth?.time : l === 'periods' ? r.start : r.time))?.[0] ?? 9999;
    const rows = db[l].filter(r => [titleOf(l, r), r.birthName, r.description].join(' ').toLowerCase().includes(q)).sort((a, b) => key(a) - key(b));
    const when = r => l === 'persons' ? [r.birth?.time && '* ' + fmtTime(r.birth.time), r.death?.time && '† ' + fmtTime(r.death.time)].filter(Boolean).join('  ') : l === 'periods' ? [fmtTime(r.start), fmtTime(r.end) || 'ongoing'].join(' to ') : l === 'photos' ? photoTime(r)?.text : fmtTime(r.time);
    return rows.length ? `<h3>${n}</h3>` + rows.map(r => `<div class="row">${go(l, r.id, titleOf(l, r), when(r) || 'No date, not on the timeline')}</div>`).join('') : '';
  }).join('') || '<p class="none">Nothing found</p>';
}
function show() {
  while (cur && cur.id && !rec()) cur = trail.pop() || null;
  $('main').classList.toggle('open', !!cur); panel.hidden = !cur;
  if (cur) { const y = panel.scrollTop; panel.innerHTML = cur.page ? PAGES[cur.page]() : cur.moment ? momentPage() : entryPage(); panel.scrollTop = y; }
}
const settle = () => { show(); panel.scrollTop = 0; draw(); reveal(); };
function open(list, id) { if (cur) trail.push(cur); cur = {list, id}; settle(); }
const page = p => { trail = []; cur = cur?.page === p ? null : {page:p}; show(); panel.scrollTop = 0; draw(); };
$('b-add').onclick = () => page('add'); $('b-all').onclick = () => page('all'); $('b-file').onclick = () => page('file'); $('b-people').onclick = () => page('people'); $('b-cats').onclick = () => page('cats');

const NEW = { persons:() => newPerson(), weddings:() => ({id:uid(), persons:[], time:null, location:null, description:null}), events:() => ({id:uid(), title:'', description:null, time:null, location:null, category:null, persons:[]}),
  categories:() => ({id:uid(), name:'', color:PALETTE[db.categories.length % PALETTE.length], description:null}),
  periods:() => ({id:uid(), name:'', category:null, description:null, color:PALETTE[db.periods.length % PALETTE.length], start:null, end:null, showStart:false, showEnd:false}) };
const ACT = {
  line: d => change(() => setShown(familyLine(person(d.id), d.way), !!d.on)),
  only: d => { change(() => showOnly(person(d.id))); if (tab === 'timeline') fit(); },
  everyone: d => { change(() => setShown(db.persons, !!d.on)); if (tab === 'timeline' && d.on) fit(); },
  gedadd: () => takeGedcom(false), gednew: () => takeGedcom(true),
  back: () => { cur = trail.pop() || null; settle(); },
  view: d => viewPhoto(d.id),
  detach: d => change(() => rec().attachedTo.splice(+d.i, 1)),
  close: () => { cur = null; trail = []; show(); draw(); },
  open: d => open(d.list, d.id),
  create: d => { const r = NEW[d.list](); trail = []; cur = {list:d.list, id:r.id}; change(() => db[d.list].push(r)); panel.scrollTop = 0; panel.querySelector('input').focus(); },
  newrel: d => { const q = change(() => addRelative(rec(), d.role)); toast(`Added “${nameOf(q)}”. Tap it to fill in what you know.`); },
  unlink: d => change(() => removeRelative(rec(), d.role, d.id, d.link)),
  drop: d => change(() => { rec().persons = rec().persons.filter(i => i !== d.id); }),
  newin: () => change(() => { const p = newPerson(); db.persons.push(p); rec().persons.push(p.id); }),
  delete: () => { const {list, id} = cur; cur = trail.pop() || null; change(() => removeRecord(list, id)); toast('Deleted. Undo brings it back.'); },
  empty: () => { change(() => { db = emptyDb(); }); eye = null; draw(); fit(); }, sample: () => { change(() => { db = sampleDb(); }); eye = null; draw(); fit(); },
  copy: () => navigator.clipboard.writeText(JSON.stringify(db, null, 2)).then(() => toast('JSON copied'), () => toast('Copying was blocked by the browser')),
  download: async () => {
    toast('Preparing the backup…'); const files = [{name:'timeline.json', blob:new Blob([JSON.stringify(db, null, 2)])}]; let missing = 0;
    for (const f of db.photos) { const b = await Photos.full(f.id); if (b) files.push({name:f.file, blob:b}); else missing++; }
    const z = await Photos.zip(files); toast(missing ? `Backup saved, but ${missing} image files are missing on this device.` : 'Backup saved to your downloads');
    const a = document.createElement('a'), d = new Date(); a.href = URL.createObjectURL(z); a.download = `family-timeline-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); },
};

/* ---------- photos: adding, viewing, importing ---------- */
async function addPhotos(files) {
  const to = cur?.id ? {list:cur.list, id:cur.id} : null, made = []; let bad = 0, fullUp = false;
  for (const [i, file] of files.entries()) {
    toast(files.length > 1 ? `Adding photo ${i + 1} of ${files.length}…` : 'Adding photo…');
    const id = uid(); try { await Photos.put(id, file); made.push({id, file:`photos/${id}.jpg`, caption:'', description:null, time:null, attachedTo:to ? [to] : []}); } catch (e) { bad++; fullUp ||= e?.name === 'QuotaExceededError'; }
  }
  if (made.length) change(() => db.photos.push(...made), false);
  if (made.length && !to) { trail = []; cur = made.length > 1 ? {page:'pile', ids:made.map(f => f.id)} : {list:'photos', id:made[0].id}; settle(); } else show();
  toast(fullUp ? 'This device has no space left for more photos.' : bad ? `${bad} of ${files.length} could not be read. JPEG, PNG and WebP work.` : Photos.isBlocked() ? 'Photos cannot be stored in this browser and will be gone after closing.' : made.length > 1 ? `${made.length} photos added` : 'Photo added');
}
const viewer = $('viewer'); let shown = 0, reel = [];
async function step(d) {
  shown = (shown + d + reel.length) % reel.length; const f = db.photos.find(f => f.id === reel[shown]), b = await Photos.full(f.id), img = $('v-img');
  if (!b) return toast('The image file is missing on this device.');
  URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(b); img.alt = f.caption || 'Photo'; $('v-text').textContent = [[f.caption, photoTime(f)?.text].filter(Boolean).join(', '), f.description].filter(Boolean).join('\n');
  $('v-prev').hidden = $('v-next').hidden = reel.length < 2; if (!viewer.open) viewer.showModal();
}
function viewPhoto(id) { // browse the photos of the entry or pile it was opened from, otherwise all by date
  const from = trail.at(-1), key = f => photoTime(f)?.span[0] ?? 9999;
  reel = (from?.page === 'pile' ? from.ids : from?.id && from.list !== 'photos' ? photosOf(from.list, from.id).map(f => f.id) : [...db.photos].sort((a, b) => key(a) - key(b)).map(f => f.id)).filter(i => db.photos.some(f => f.id === i));
  if (!reel.includes(id)) reel = [id]; shown = reel.indexOf(id); step(0);
}
$('v-close').onclick = () => viewer.close(); $('v-prev').onclick = () => step(-1); $('v-next').onclick = () => step(1);
viewer.onkeydown = e => { if (reel.length > 1 && e.key === 'ArrowLeft') step(-1); if (reel.length > 1 && e.key === 'ArrowRight') step(1); };
async function importFile(file) {
  try {
    const sig = new Uint8Array(await file.slice(0, 2).arrayBuffer()); let n, bad = 0;
    const gedcom = async (blob, name, files) => { pending = {...readGedcom(decodeGedcom(new Uint8Array(await blob.arrayBuffer()))), name, files, fresh:firstRun || !db.persons.length && !db.events.length}; pending.extra = pending.data.events.length <= 200; pending.same = pending.fresh ? new Map() : matchPeople(db, pending.data); cur = {page:'gedcom'}; settle(); };
    if (sig[0] === 80 && sig[1] === 75) {
      const z = await Photos.unzip(file), ged = [...z.keys()].find(k => /\.ged$/i.test(k) && !k.startsWith('__MACOSX'));
      const main = [...z.keys()].find(k => /(^|\/)timeline\.json$/.test(k) && !k.startsWith('__MACOSX')); if (!main && ged) return await gedcom(await z.get(ged)(), file.name, z); if (!main) throw Error('This ZIP file contains neither a timeline.json nor a .ged file.');
      n = readDb(await (await z.get(main)()).text()); const dir = main.slice(0, -13);
      for (const [i, f] of n.photos.entries()) {
        toast(`Reading photo ${i + 1} of ${n.photos.length}…`);
        try { await Photos.put(f.id, new Blob([await z.get(dir + f.file)()], {type:'image/jpeg'}), true); } catch (e) { if (e?.name === 'QuotaExceededError') throw Error('This device has no space left for the photos. Nothing was replaced.'); bad++; }
      }
    } else {
      const start = new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 400).arrayBuffer())).replace(/\0/g, '');
      if (/\.ged$/i.test(file.name) || /^[^{\[]{0,6}0\s+HEAD/.test(start)) return await gedcom(file, file.name, null);
      n = readDb(await file.text());
    }
    change(() => { db = n; }); eye = null; draw(); fit(); toast(bad ? `Imported, but ${bad} photos could not be read.` : 'Imported');
  } catch (x) { const m = $('import-msg'); if (m) m.textContent = x.message; toast(x.message); }
}
panel.onclick = e => { const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act](b.dataset); };
panel.oninput = e => { const d = e.target.dataset;
  if ('who' in d) { cur.q = e.target.value; $('who').innerHTML = peopleRows(); }
  if ('search' in d) $('hits').innerHTML = hits(e.target.value);
  if (d.t) { const t = parseTime(e.target.value), r = $('r-' + d.t); r.className = 'read' + (t === undefined ? ' bad' : ''); r.textContent = t === undefined ? 'Not a date I can read yet' : t ? 'Read as ' + fmtTime(t) : ''; }
};
panel.onchange = e => { // plain fields keep the form in place, links redraw it
  const el = e.target, d = el.dataset, r = cur?.id && rec();
  if (d.f) change(() => set(r, d.f, el.value.trim() || (cur.list === 'persons' || d.f === 'description' || d.f.includes('ocation') ? null : '')), false);
  else if (d.t) { const t = parseTime(el.value); if (t === undefined) return; change(() => set(r, d.t, t), false); if (t) { const s = span(t); if (tab === 'timeline' && (s[1] < view[0] || s[0] > view[1])) fit(); } }
  else if (d.c) change(() => { r[d.c] = el.checked; }, false);
  else if ('cat' in d) change(() => { const n = el.value.trim(); let c = db.categories.find(c => c.name.toLowerCase() === n.toLowerCase()); if (n && !c) db.categories.push(c = {...NEW.categories(), name:n}); r.category = n ? c.id : null; }, false);
  else if (d.rel && el.value) return void change(() => addRelative(r, d.rel, person(el.value)));
  else if ('who' in d || 'search' in d) return;
  else if (d.shown) return void change(() => setShown([person(d.shown)], el.checked));
  else if ('grouptoggle' in d) return void change(() => toggleGroup(d.grouptoggle, d.type));
  else if ('catshown' in d) return void change(() => toggleGroup(r.id, ''));
  else if ('focus' in d) { cur.focus = el.value; return show(); }
  else if ('extra' in d) return void (pending.extra = el.checked);
  else if ('photos' in d && el.files.length) return void addPhotos([...el.files]);
  else if (d.attach !== undefined && el.value) return void change(() => { const i = el.value.indexOf(':'); r.attachedTo.push({list:el.value.slice(0, i), id:el.value.slice(i + 1)}); });
  else if ('people' in d && el.value) return void change(() => r.persons.push(el.value));
  else if ('import' in d && el.files[0]) return void importFile(el.files[0]);
  if (cur?.id && $('title')) $('title').textContent = titleOf(cur.list, rec());
};

if (innerWidth >= 760 && firstRun) cur = {list:'persons', id:'p1'};
show(); showTab(tab);
document.addEventListener('visibilitychange', () => { if (document.hidden) document.activeElement?.blur(); }); // saves a half-typed field when the app is left
Photos.load(firstRun || !storeOk || !savedOk ? null : new Set(db.photos.map(f => f.id))).then(() => { draw(); if (db.photos.length) show(); });
const sizes = new ResizeObserver(() => draw()); sizes.observe(svg);
if (!framed && location.protocol === 'https:' && 'serviceWorker' in navigator) {
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('The app was updated. Close and reopen it to use the new version.'));
  navigator.serviceWorker.register('sw.js'); navigator.storage?.persist?.(); }
}
