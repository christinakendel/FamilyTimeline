{
const $ = id => document.getElementById(id), KEY = 'family-timeline-v1';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const svg = $('svg'), panel = $('panel');
let trail = [], timelineFitted = false, view = [1900, 2000], cur = null, past = [], storeOk = true, firstRun = false;
let tab = 'timeline', names = 'first', tree = null, eye = null, pending = null, leaving = null, unsaved = true; // eye: position and scale of the tree view
try { const o = JSON.parse(localStorage.getItem(KEY + '-view')) || {}; if (['tree', 'table'].includes(o.tab)) tab = o.tab; if (['nick', 'full'].includes(o.names)) names = o.names; unsaved = o.unsaved !== false; } catch {}
const keepView = () => { try { localStorage.setItem(KEY + '-view', JSON.stringify({tab, names, unsaved})); } catch {} };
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
  const r = fn(); tree = null; firstRun = false; if (!unsaved) { unsaved = true; keepView(); } save(); draw(); if (full) show(); $('b-undo').disabled = false; return r;
}
$('b-undo').onclick = () => { db = JSON.parse(past.pop()); tree = null; unsaved = true; keepView(); save(); $('b-undo').disabled = !past.length; draw(); show(); };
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
pen.font = '700 14px ' + getComputedStyle(document.body).fontFamily;
const widths = new Map(), wide = s => { let w = widths.get(s); if (w === undefined) widths.set(s, w = pen.measureText(s).width); return w; };
function draw() { $('project').textContent = db.name; if (tab === 'tree') drawTree(); else if (tab === 'table') drawTable(); else { plan = null; drawLegend(); drawTimeline(); } }
// Where everything goes depends on the data, the zoom and the window, never on the visible part.
// So moving the view shifts the picture as a whole. Positions are in pixels from the year 2000.
let plan = null; const sides = new Map(); // sides: above (-1) or below (1) the line, kept for each point while the app is open
function planTimeline(W, H, years) {
  const same = plan && plan.W === W && plan.H === H; if (same && Math.abs(years / plan.years - 1) < 1e-9) return plan;
  const scale = W / years, at = y => (y - 2000) * scale, mid = s => at((s[0] + s[1]) / 2), data = plan?.data || {
    points:points().sort((a, b) => a.s[0] + a.s[1] - b.s[0] - b.s[1] || (a.id + a.kind < b.id + b.kind ? -1 : 1)),
    periods:db.periods.filter(groupShown).map(z => ({z, s:span(z.start), e:span(z.end)})).filter(o => o.s || o.e).sort((a, b) => (a.s?.[0] ?? -1e9) - (b.s?.[0] ?? -1e9)),
    photos:db.photos.filter(f => isShown('photos', f)).map(f => ({f, t:photoTime(f)})).filter(o => o.t).sort((a, b) => a.t.span[0] + a.t.span[1] - b.t.span[0] - b.t.span[1])};
  // periods: overlapping ones get their own lane
  const lanes = [], bars = data.periods.map(({z, s, e}) => {
    const x0 = s ? at(s[0]) : -Infinity, x1 = Math.max(e ? at(e[1]) : Infinity, x0 + 6), text = wide(z.name) + 12;
    let n = lanes.findIndex(v => v <= x0 + .5); if (n < 0) n = lanes.length;
    lanes[n] = Math.max(x1, x0 + text); return {z, x0, x1, n, text};
  });
  const snaps = H < 300 ? [] : data.photos, room = snaps.length ? 84 : 0, lh = Math.min(30, H * .4 / Math.max(lanes.length, 1)), py = H - 30 - lanes.length * lh, y0 = Math.round((py - 8 + 40 + room) / 2);
  // photos: close ones share a pile
  const piles = [];
  for (const {f, t} of snaps) { const x = mid(t.span); if (piles.length && x - piles.at(-1).x < 72) piles.at(-1).fs.push(f); else piles.push({x, fs:[f]}); }
  // points: neighbours in time alternate between above and below, and stay there at every zoom
  let last = 1;
  for (const p of data.points) { const k = p.id + p.kind; if (!sides.has(k)) sides.set(k, -last); last = sides.get(k); }
  // rows are filled from right to left, so no connector ever crosses a label
  const rowH = 42, max = {[-1]:Math.floor((y0 - 62 - room) / rowH), 1:Math.floor((py - y0 - 22) / rowH)}, done = {[-1]:[], 1:[]};
  const pts = data.points.map(p => ({...p, x:mid(p.s), w:Math.max(wide(p.text), wide(fmtTime(p.time)))}));
  for (let i = pts.length; i--;) {
    const p = pts[i]; p.side = sides.get(p.id + p.kind); if (max[p.side] < 1) p.side = -p.side; // no space at all on that side of a very low window
    let row = 0; for (let k = done[p.side].length; k-- && done[p.side][k].x < p.x + p.w + 16;) row = Math.max(row, done[p.side][k].row + 1);
    p.row = row < max[p.side] ? row : null; if (p.row !== null) done[p.side].push(p);
  }
  return plan = {W, H, years, scale, data, bars, lh, py, y0, piles, pts, rowH};
}
function drawTimeline() {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
  const X = y => (y - view[0]) / (view[1] - view[0]) * W, years = view[1] - view[0], {bars, lh, py, y0, piles, pts, rowH} = planTimeline(W, H, years), off = X(2000);
  let out = '';
  // axis ticks
  const step = [1/12, 1/4, 1, 2, 5, 10, 20, 50, 100, 200].find(s => s / years * W > (s < 1 ? 74 : 56)) || 500;
  for (let i = Math.ceil(view[0] / step - 1e-6); i * step <= view[1]; i++) {
    const v = i * step, yr = Math.floor(v + 1e-6), mo = Math.round((v - yr) * 12);
    out += `<path d="M${X(v)} 0V${H - 24}" stroke="var(--line)"/><text class="tick" x="${X(v)}" y="${H - 8}" text-anchor="middle">${mo ? MON[mo] + ' ' : ''}${yr}</text>`;
  }
  for (const b of bars) {
    const {z, n} = b, x0 = b.x0 + off, x1 = b.x1 + off; if (Math.max(x1, x0 + b.text) < 0 || x0 > W) continue;
    const tx = Math.max(x0 + 8, Math.min(8, x1 - b.text + 8)); // the name stays in view while its bar is
    const y = py + n * lh, l = Math.max(x0, -20), r = Math.min(x1, W + 20);
    const edge = (x, t) => t?.uncertain ? `<path d="M${x} ${y}v${lh - 5}" stroke="var(--bg)" stroke-width="4" stroke-dasharray="4 4"/>` : '';
    out += `<g data-id="${esc(z.id)}" data-list="periods" tabindex="0" role="button" aria-label="${esc(z.name)}" class="${cur?.id === z.id ? 'sel' : ''}"><rect x="${l}" y="${y}" width="${r - l}" height="${lh - 5}" rx="4" fill="${colorOf(z)}" fill-opacity=".24" stroke="${colorOf(z)}" stroke-width="${cur?.id === z.id ? 2.5 : 1.25}"/>${edge(l, z.start)}${edge(r, z.end)}<text x="${tx}" y="${y + (lh - 5) / 2 + 5}">${esc(z.name)}</text></g>`;
  }
  // photos: their own level above
  let pics = '';
  for (const o of piles) {
    const x = o.x + off, fs = o.fs; if (x < -50 || x > W + 50) continue;
    const f = fs[0], n = fs.length, y = 66, url = Photos.urls.get(f.id), sel = cur?.list === 'photos' && fs.some(f => f.id === cur.id);
    out += `<path d="M${x} ${y + 64}V${y0}" stroke="var(--soft)" stroke-opacity=".45" stroke-dasharray="2 5"/>`;
    const frame = (dx, dy) => `<rect x="${x - 32 + dx}" y="${y + dy}" width="64" height="64" rx="4" fill="var(--bg)" stroke="var(${sel ? '--act' : '--soft'})" stroke-width="${sel ? 3 : 1.5}"/>`;
    pics += `<g data-id="${esc(f.id)}" data-list="photos" data-pile="${n > 1 ? esc(fs.map(f => f.id).join(' ')) : ''}" tabindex="0" role="button" aria-label="${esc(n > 1 ? n + ' photos' : 'Photo ' + f.caption)}">${n > 1 ? frame(5, -5) : ''}${frame(0, 0)}${url ? `<image href="${url}" x="${x - 29}" y="${y + 3}" width="58" height="58" preserveAspectRatio="xMidYMid slice"/>` : `<text x="${x}" y="${y + 37}" text-anchor="middle">?</text>`}${n > 1 ? `<circle cx="${x + 30}" cy="${y + 60}" r="13" fill="var(--act)"/><text x="${x + 30}" y="${y + 65}" text-anchor="middle" style="fill:var(--bg);font-weight:700">${n}</text>` : ''}</g>`;
  }
  out += `<path d="M0 ${y0}H${W}" stroke="var(--soft)" stroke-width="3"/>`;
  let left = 0;
  const spots = new Set(); // unlabelled points on the same spot are drawn once
  for (const q of pts) {
    const p = {...q, x:q.x + off}; if (Math.max(p.x + p.w, X(p.s[1])) < -20 || Math.min(p.x, X(p.s[0])) > W + 20) continue;
    if (p.row === null && p.x > 0 && p.x < W) left++;
    if (p.row === null && cur?.id !== p.id) { const s = Math.round(q.x / 3) + p.color; if (spots.has(s)) continue; spots.add(s); }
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
  $('hint').textContent = left ? `${left} more ${left > 1 ? 'labels' : 'label'}: zoom in` : firstRun ? 'Example data. Tap a point to see how old everyone was.' : (gone || quiet) && !pts.length ? (quiet ? 'Nothing to show. Switch groups on in the legend.' : 'Everyone is hidden. Tap People to choose.') : !pts.length && !db.periods.length && !db.photos.length ? 'Nothing dated yet. Tap Add to begin.' : '';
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
  view = [y - (y - view[0]) * k, y + (view[1] - y) * k]; drawTimeline();
};
function tap(d) { // a point shows the moment, everything else opens its entry
  trail = [];
  if (d.pile) cur = {page:'pile', ids:d.pile.split(' ')};
  else if (d.kind && d.list !== 'periods') cur = {moment:d.kind, list:d.list, id:d.id};
  else { const z = d.list === 'periods' && db.periods.find(z => z.id === d.id); cur = {list:d.list, id:d.id, read:!!(z && (z.description || z.sources?.length))}; } // a described period opens for reading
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
    const d = (old.x - p.x) / W * (view[1] - view[0]); view = [view[0] + d, view[1] + d]; drawTimeline();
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
const sourceField = r => `<label for="f-sources">Sources, one per line</label><textarea id="f-sources" data-sources rows="3" placeholder="Title | https://…">${esc(sourceText(r.sources))}</textarea>`;
const sourceBlock = r => !r.sources?.length ? '' : '<h3>Sources</h3><ul class="src">' + r.sources.map(s => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>` : esc(s.title)}</li>`).join('') + '</ul>'
  + (r.sources.some(s => s.checked === false) ? '<p class="none">Not checked against these sources yet.</p><button data-act="checked">Mark as checked</button>' : '');
function periodPage() {
  const z = rec(), cat = catOf(z)?.name;
  return head(titleOf('periods', z)) + `<p class="when">${esc(z.start ? fmtTime(z.start) + (z.end ? ' to ' + fmtTime(z.end) : ', ongoing') : z.end ? 'Until ' + fmtTime(z.end) : '')}${cat ? `<small>${esc(cat)}</small>` : ''}</p>${z.description ? `<p class="story">${esc(z.description)}</p>` : ''}` + sourceBlock(z) + photoBlock('periods', z)
    + `<button class="wide edit" data-act="open" data-list="periods" data-id="${esc(z.id)}">Edit this entry</button>`;
}
function momentPage() {
  const r = rec(), k = cur.moment, isP = cur.list === 'persons', ev = isP ? r[k] : r, low = isP && nameOf(r).replace(/^Unnamed/, 'unnamed');
  if (!ev?.time) { cur = {list:cur.list, id:cur.id}; return entryPage(); }
  const who = isP ? [r] : byIds(r.persons), kin = kinAt(who, ev.time, k === 'birth' ? ['Parents','Siblings','Grandparents','Uncles and aunts'] : ['Partners','Children','Parents','Siblings','Grandparents','Uncles and aunts']);
  const row = (p, age, note) => `<div class="row">${go('persons', p.id, nameOf(p), note)}<span class="age">${esc(age)}</span></div>`;
  const title = k === 'birth' ? 'Birth of ' + low : k === 'death' ? 'Death of ' + low : cur.list === 'weddings' ? 'Wedding of ' + (byIds(r.persons).map(p => nameOf(p)).join(' and ') || 'unknown people') : r.title || 'Event';
  // with several people involved, say whose relative it is
  const whose = (p, role) => who.length < 2 ? '' : 'of ' + who.filter(w => KIN[role](w).includes(p)).map(w => nameOf(w, 'first')).join(' and ');
  const own = who.map(p => ({p, age:ageAt(p.birth?.time, ev.time)})), gone = p => p.death?.time && before(days(p.death.time)[1], days(ev.time)[0]);
  return head(title) + `<p class="when">${esc(fmtTime(ev.time))}${ev.location ? `<small>${esc(ev.location)}</small>` : ''}${k === 'death' && own[0].age ? `<small>Age: ${esc(own[0].age)}</small>` : ''}${catOf(r)?.name ? `<small>${esc(catOf(r).name)}</small>` : ''}</p>${!isP && r.description ? `<p class="story">${esc(r.description)}</p>` : ''}${isP ? '' : sourceBlock(r)}`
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
    + catField(e) + about() + sourceField(e) + peopleBlock(e, 99),
  periods: z => text('Name', 'name') + `<div class="two"><div>${time('Start', 'start')}</div><div>${time('End, empty if ongoing', 'end')}</div></div>${catField(z)}${about()}${sourceField(z)}<label for="f-color">Own color, used without a category</label><input type="color" id="f-color" data-f="color" value="${esc(z.color)}">
    <label class="check"><input type="checkbox" id="f-showStart" data-c="showStart" ${z.showStart ? 'checked' : ''}>Show start as a point</label><label class="check"><input type="checkbox" id="f-showEnd" data-c="showEnd" ${z.showEnd ? 'checked' : ''}>Show end as a point</label>`,
};
const count = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
function importPage() { // what the chosen file holds, before anything changes
  const {name, data:d, info, same, media, files, fresh, mode, extra} = pending, years = d.persons.map(born).filter(Boolean), li = a => a.filter(Boolean).map(t => `<li>${esc(t)}</li>`).join(''), ged = !!info, i = info || {}, add = mode === 'add' && !fresh;
  const notes = li([add && same.size && `${count(same.size, 'person', 'people')} already in your project. They are linked, not duplicated, and your own details stay.`,
    add && !ged && 'Only new entries and missing details are added. Where both differ, your project stays as it is.', mode === 'add' && fresh && firstRun && 'The example data is removed.',
    i.approx && `${count(i.approx, 'date')} like “before 1900” or “after 1900” will be shown as uncertain, 1900?.`, i.stand && `${count(i.stand, 'missing birth or death date')} filled from baptism or burial, marked uncertain.`,
    i.unread && `${count(i.unread, 'date')} could not be read and stay empty.`, i.undated && `${count(i.undated, 'life event')} without a readable date left out.`, i.families && `${count(i.families, 'link')} to adoptive, foster or further parents left out.`,
    i.bad && `${count(i.bad, 'line')} of the file could not be read.`, ged && media.length && !files && `${count(media.length, 'photo link')} in the file. The pictures are not part of a .ged file, so add them yourself.`, ged && 'Notes become descriptions. Sources are not imported.',
    !ged && d.photos.length && !files && 'A JSON file holds no pictures. Import the ZIP to get the photos.', d.persons.length > 1500 && 'This is a large family. The app may feel slow on a tablet.']);
  return head(mode === 'open' ? 'Open project' : 'Import') + `<p class="when">${esc(name)}${years.length ? `<small>Births from ${Math.floor(Math.min(...years.map(y => y[0])))} to ${Math.floor(Math.max(...years.map(y => y[0])))}</small>` : ''}</p>
    <ul>${li([count(d.persons.length, 'person', 'people'), d.weddings.length && count(d.weddings.length, 'wedding'), !ged && d.events.length && count(d.events.length, 'event'), d.periods.length && count(d.periods.length, 'period'), files && (media.length || d.photos.length) && count(media.length || d.photos.length, 'photo')])}</ul>
    ${ged && d.events.length ? `<label class="check"><input type="checkbox" id="f-extra" data-extra ${extra ? 'checked' : ''}>Include ${esc(count(d.events.length, 'life event'))}, such as moves and jobs</label>` : ''}
    ${notes ? `<h3>Good to know</h3><ul>${notes}</ul>` : ''}
    <button class="wide strong" data-act="take">${mode === 'open' ? 'Open as a new project' : add ? 'Add to ' + esc(db.name) : 'Import'}</button><button class="wide" data-act="close">Cancel</button>`;
}
async function takeImport() {
  const {data, media, files, same, extra, fresh, mode, info} = pending, replace = mode === 'open' || fresh; if (!extra) data.events = [];
  const keep = new Set(data.events.map(e => e.id)), {data:n, idOf} = replace ? {data, idOf:a => a} : mergeDb(db, data, same); let bad = 0;
  if (files && !info) bad = await unpack(data.photos.map(f => [f, idOf({list:'photos', id:f.id}).id]).filter(([, id]) => !Photos.urls.has(id)), files); if (bad < 0) return;
  if (files && info) { // pictures from a GEDZIP or a ZIP with the .ged file and its images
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
  const total = o => HOLDERS.concat('photos').reduce((s, l) => s + o[l].length, 0), plus = total(n) - (replace ? 0 : total(db)), what = mode === 'open' ? `Opened ${n.name}` : plus ? `Imported ${count(plus, 'new entry', 'new entries')}` : JSON.stringify(n) !== JSON.stringify(db) ? 'Missing details added' : 'Nothing new in this file';
  if (pending.origin) n.origin = pending.origin; // this shared version is now part of the project
  load(n, n.persons.length > 60 && info ? {page:'people'} : null); // a big family: choose who to show
  if (storeOk) toast(what + (bad ? `. ${count(bad, 'photo')} could not be read.` : ''));
}
// Stores the pictures of a ZIP backup; returns how many failed, or -1 when the device is full
async function unpack(list, files, dir = pending?.dir || '') {
  let bad = 0;
  for (const [i, [f, id]] of list.entries()) {
    toast(`Reading photo ${i + 1} of ${list.length}…`);
    try { await Photos.put(id, new Blob([await files.get(dir + f.file)()], {type:'image/jpeg'}), true); } catch (e) { if (e?.name === 'QuotaExceededError') { toast('This device has no space left for the photos. Nothing was changed.'); return -1; } bad++; }
  }
  return bad;
}
function load(n, next, saved) { // shows another state of the project; Undo returns to the one before
  if (!n.origin && !framed && /[?&]open=/.test(location.search)) history.replaceState(null, '', location.pathname); // a reload must not bring the shared one back
  cur = next; trail = []; pending = null; change(() => { db = n; }); if (saved) markSaved();
  eye = null; timelineFitted = false; draw(); fit();
}

/* ---------- projects ---------- */
const isEmpty = () => !HOLDERS.concat('photos').some(l => db[l].length);
function markSaved() { unsaved = false; keepView(); }
function leave(title, run) { // asks first when the open project was not exported since its last change
  if (firstRun || isEmpty() || !unsaved) return run();
  leaving = {title, run}; cur = {page:'leave'}; trail = []; settle();
}
const saveFile = (blob, ext) => saveAs(blob, fileName(db.name) + ext);
function saveAs(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const asText = () => { const {origin, ...rest} = db; return JSON.stringify(rest, null, 2); }; // origin holds the key of a share link, so it never leaves the device
const asJson = () => new Blob([asText()], {type:'application/json'});
async function packZip(photos = 'full') { // photos: full, small or none
  const now = photos === 'none' ? {...db, photos:[]} : db, {origin, ...rest} = now, files = [{name:fileName(db.name) + '.json', blob:new Blob([JSON.stringify(rest, null, 2)])}]; let missing = 0;
  for (const [i, f] of now.photos.entries()) {
    const b = await Photos.full(f.id); if (!b) { missing++; continue; }
    if (photos === 'small') toast(`Preparing photo ${i + 1} of ${now.photos.length}…`);
    files.push({name:f.file, blob:photos === 'small' ? await Photos.smaller(b, 1600).catch(() => b) : b});
  }
  return {blob:await Photos.zip(files), missing};
}

/* ---------- share links ---------- */
let made = null, arrived = null, trouble = null, shelf; // made: the file just created, arrived: a newer shared version, shelf: files in the library
const shareKeys = () => { try { return JSON.parse(localStorage.getItem(KEY + '-shares')) || {}; } catch { return {}; } }; // link name to key, only on this device
const megabytes = n => n < 1e5 ? Math.max(1, Math.round(n / 1000)) + ' KB' : (n / 1e6).toFixed(1) + ' MB';
const shareName = () => (db.shareName || fileName(db.name)).toLowerCase().replace(/^[_-]+/, '') || 'family';
async function makeShare(fresh) {
  const name = fileName($('f-sharename').value).toLowerCase().replace(/^[_-]+/, '') || 'family', keys = shareKeys(), key = !fresh && Share.goodKey(keys[name] || '') ? keys[name] : Share.newKey(), again = key === keys[name];
  const size = $('f-sharesize')?.value || 'none', now = db; toast('Encrypting…');
  try {
    const {blob, missing} = await packZip(size), sealed = await Share.seal(blob, key); if (now !== db) return;
    db.shareName = name; save(); let kept = true; try { localStorage.setItem(KEY + '-shares', JSON.stringify({...keys, [name]:key})); } catch { kept = false; }
    made = {name, link:Share.link(name, key), blob:sealed, again, size}; saveAs(sealed, Share.fileOf(name)); if (cur?.page === 'share') show();
    toast(missing ? `File created, but ${count(missing, 'picture')} missing on this device.` : kept ? 'File created' : 'File created. This browser cannot remember the key, so keep the link.');
  } catch { toast('The file could not be created. There may be too many photos for this device; choose smaller ones or none.'); }
}
async function checkShare() {
  const say = t => { const el = $('share-check'); if (el) el.textContent = t; else toast(t); }, {name, link} = made; say('Checking…');
  try {
    const r = await fetch(Share.fileOf(name), {cache:'no-store'}); if (r.status === 404) return say('Not there yet. After an upload GitHub needs a minute or two.'); if (!r.ok) throw 0;
    const bytes = new Uint8Array(await r.arrayBuffer()), mine = new Uint8Array(await made.blob.arrayBuffer());
    if (await Share.digest(bytes) === await Share.digest(mine)) return say('Works. The link opens this version.');
    try { await Share.open(bytes, link.split('#')[1]); say('An older version is online. The new one may need a minute or two.'); } catch { say('A different file with this name is online, and this link does not open it. Upload the new file.'); }
  } catch { say('The address could not be reached.'); }
}
const problem = (title, text) => { trouble = {title, text}; cur = {page:'trouble'}; trail = []; settle(); };
async function openShared(name, key, asked) { // asked: the person pressed a button, so also report when nothing is new
  if (!Share.ready()) return problem('Shared timeline', 'Share links need a secure address that starts with https.');
  if (!Share.goodName(name) || !Share.goodKey(key)) return problem('Shared timeline', 'The link is incomplete. Ask for it again and open the whole link, including the part after #.');
  if (shareKeys()[name] === key) return problem('This is your own link', 'It belongs to a timeline you shared from this device, so nothing was loaded here. Open the link in a private window to see what others get.');
  const have = db.origin?.name === name && db.origin.key === key; let bytes; if (!have || asked) toast('Loading the shared timeline…');
  try {
    const r = await fetch(Share.fileOf(name), {cache:'no-cache'});
    if (r.status === 404) return have && !asked ? undefined : problem('Shared timeline', have ? 'It is no longer online. The copy on this device stays.' : 'It was not found. It may have been removed, or the upload is not finished yet.');
    if (!r.ok) throw 0; bytes = new Uint8Array(await r.arrayBuffer());
  } catch { return have ? asked && toast('No connection. The copy on this device stays.') : problem('Shared timeline', 'It could not be loaded. The first time needs an internet connection.'); }
  const digest = await Share.digest(bytes); if (have && digest === db.origin.digest) return asked && toast('You have the latest version');
  let file; try { file = new File([await Share.open(bytes, key)], name + '.zip'); } catch { return problem('Shared timeline', 'The link does not fit this file. Ask for the current link.'); }
  const origin = {name, key, digest};
  if (have && unsaved) { arrived = {file, origin}; cur = {page:'arrived'}; trail = []; return settle(); }
  if (have) return readFile(file, 'open', origin);
  leave('Shared timeline', () => readFile(file, 'open', origin));
}
function followLink() { const name = new URLSearchParams(location.search).get('open'); if (name !== null && !framed) return openShared(name, location.hash.slice(1), false); }

/* ---------- library ---------- */
async function fromLibrary(name, mode) {
  toast('Loading…'); let file; try { file = await Library.load(name); } catch { return toast('This file could not be loaded. The library needs an internet connection.'); }
  $('toast').hidden = true; if (mode === 'open') leave('Open from the library', () => readFile(file, 'open')); else readFile(file, 'add');
}
const fileButton = (label, small, act) => `<label class="pick wide">${label}<small>${small}</small><input type="file" id="f-${act}" data-file="${act}"></label>`;
const actButton = (label, small, act) => `<button class="wide two-line" data-act="${act}">${label}<small>${small}</small></button>`;
const exports = () => framed ? actButton('Copy Project JSON', 'This trial page cannot save files. The installed app can.', 'copy')
  : actButton('Export Project JSON', '<span data-name></span>.json, without photos', 'json') + actButton('Export Project ZIP incl. photos', '<span data-name></span>.zip', 'zip');
const showFileName = () => panel.querySelectorAll('[data-name]').forEach(el => { el.textContent = fileName($('f-project') ? $('f-project').value : db.name); });

const PAGES = {
  cats: () => head('Categories') + '<p class="none">Tick what the timeline shows. Tap a category to change its name, color or description.</p>' + groups().map(g => `<div class="row"><label class="check"><input type="checkbox" data-grouptoggle="${esc(g.id)}" data-type="${g.type ? 1 : ''}" ${g.on ? 'checked' : ''} aria-label="Show ${esc(g.name)}"></label><i style="--c:${g.color}"></i>${g.cat ? go('categories', g.id, g.name, count(g.count, 'entry', 'entries')) : `<span class="fill">${g.name}<small>${count(g.count, 'entry', 'entries')}</small></span>`}</div>`).join('') + '<button class="wide" data-act="create" data-list="categories">New category</button>',
  people: () => { const f = cur.focus && person(cur.focus), n = db.persons.filter(p => !p.hidden).length;
    return head('People on the timeline') + `<p class="none">${n} of ${db.persons.length} shown. Weddings, events and photos follow their people. The family tree always shows everyone.</p>
    <div class="two"><button data-act="everyone" data-on="1">Show all</button><button data-act="everyone">Hide all</button></div>
    <h3>By family line</h3><select id="s-focus" data-focus aria-label="Choose a person"><option value="">Choose a person</option>${[...db.persons].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map(p => option(p).replace('<option', p === f ? '<option selected' : '<option')).join('')}</select>${f ? lineBlock(f) : ''}
    <h3>One by one</h3><label for="f-who">Search</label><input id="f-who" type="search" data-who value="${esc(cur.q)}" autocomplete="off"><div id="who">${peopleRows()}</div>`; },
  incoming: () => pending ? importPage() : head('Import'),
  add: () => head('Add') + [['persons','Person'],['weddings','Wedding'],['events','Event'],['periods','Period']].map(([l, n]) => `<button class="wide" data-act="create" data-list="${l}">${n}</button>`).join('') + picker('Photos', 'wide'),
  pile: () => { const fs = db.photos.filter(f => cur.ids.includes(f.id)); return head(fs.length + ' photos') + grid(fs); },
  all: () => head('Entries') + `<label for="f-search">Search</label><input id="f-search" type="search" data-search autocomplete="off"><div id="hits">${hits('')}</div>`,
  file: () => head('File') + `<label for="f-project">Project name</label><input id="f-project" data-project value="${esc(db.name)}" autocomplete="off">` + exports()
    + (framed ? '' : actButton('Create share link', 'An encrypted copy that relatives open with a link', 'share')) + (db.origin && !framed ? actButton('Check for a new version', 'This timeline was shared with you', 'update') : '')
    + fileButton('Import', 'Adds to this project: JSON, ZIP or GEDCOM', 'import') + fileButton('Open Project', 'Closes this project: JSON, ZIP or GEDCOM', 'open') + actButton('New Project', 'Closes this project and starts empty', 'new') + actButton('Library', 'Ready-made timelines to open or add', 'library')
    + '<p class="read bad" id="import-msg"></p><p class="none">The open project is saved in this browser on this device only. Export it regularly as a backup.</p>',
  share: () => head('Create share link') + (!Share.ready() ? '<p>Share links need a secure address that starts with https. Open the app from your GitHub address.</p>' : `<p>The app makes one encrypted file. You upload it to your repository, and relatives open it with a link. It then stays on their device and works offline.</p>
    <label for="f-sharename">Name in the link</label><input id="f-sharename" data-keep value="${esc(made?.name || shareName())}" autocomplete="off" autocapitalize="none">
    ${db.photos.length ? `<label for="f-sharesize">Photos</label><select id="f-sharesize" data-keep>${[['small', 'Smaller, up to 1600 pixels'], ['full', 'As stored in this project'], ['none', 'Without photos']].map(([v, t]) => `<option value="${v}" ${made?.size === v ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}
    <button class="wide strong" data-act="makeshare">${made ? 'Create again' : 'Create encrypted file'}</button>`
    + (made ? `<h3>1. Upload the file</h3><p>Upload <b>${esc(Share.fileOf(made.name))}</b> (${megabytes(made.blob.size)}) to your repository, into the folder that holds index.html.${made.blob.size > 25e6 ? ' <b class="warn">It is over 25 MB, the limit for uploads on github.com. Choose smaller photos or none.</b>' : ''}</p><button data-act="savefile">Save the file again</button>
      <h3>2. Send the link</h3><p>${made.again ? 'This is the same link as last time. Whoever opens it again gets the new version.' : 'This is a new link.'}</p><input id="f-link" readonly value="${esc(made.link)}" aria-label="Share link"><div class="two gap"><button data-act="copylink">Copy link</button>${navigator.share ? '<button data-act="sendlink">Send</button>' : ''}</div>
      <h3>3. Check it</h3><button data-act="checklink">Is it online?</button><p class="read" id="share-check" role="status"></p>` : '')
    + `<h3>Good to know</h3><ul><li>Anyone with the whole link can read everything in this project, including hidden people. Send it only to people you trust, never post it in public.</li><li>A link cannot be taken back. In a public repository, others can keep a copy of the file, and GitHub keeps old versions.</li>${made?.again ? '<li>With a new key, the old link will not open new versions. Everyone needs the new link.</li>' : ''}</ul>${made?.again ? '<button data-act="newkey">Use a new key</button>' : ''}`),
  trouble: () => head(trouble?.title || 'File') + `<p>${esc(trouble?.text)}</p><button class="wide" data-act="close">OK</button>`,
  arrived: () => head('New version') + (!arrived ? '' : `<p>There is a new version of ${esc(db.name)}, and you have made changes of your own.</p><button class="wide two-line strong" data-act="addnew">Add what is new<small>Keeps your changes</small></button>${actButton('Take the new version', 'Your own changes are lost', 'takenew')}<button class="wide" data-act="close">Not now</button>`),
  library: () => head('Library') + (shelf === undefined ? '<p class="none">Loading…</p>' : !shelf ? '<p>The library could not be reached. It needs an internet connection. Timelines you have opened stay on your device.</p>' : !shelf.length ? '<p class="none">The library is empty.</p>'
    : shelf.map(f => `<div class="book"><b>${esc(f.title)}</b>${f.description ? `<p>${esc(f.description)}</p>` : ''}${f.size ? `<small>${megabytes(f.size)}</small>` : ''}<div class="two gap"><button data-act="libopen" data-file="${esc(f.file)}">Open</button><button data-act="libadd" data-file="${esc(f.file)}">Add to project</button></div></div>`).join('')),
  leave: () => !leaving ? head('File') : head(leaving.title) + `<p>${esc(db.name)} ${unsaved ? 'has changes you have not exported yet. This device keeps only one open project, so export it first if you want to keep it.' : 'is exported. You can go on.'}</p>${unsaved ? exports() : ''}
    <button class="wide ${unsaved ? 'del' : 'strong'}" data-act="goon">${unsaved ? 'Continue without exporting' : 'Continue'}</button><button class="wide" data-act="close">Cancel</button>`,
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
  if (cur) { const y = panel.scrollTop; panel.innerHTML = cur.page ? PAGES[cur.page]() : cur.moment ? momentPage() : cur.read ? periodPage() : entryPage(); showFileName(); panel.scrollTop = y; }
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
  back: () => { cur = trail.pop() || null; settle(); },
  view: d => viewPhoto(d.id),
  checked: () => change(() => { for (const s of rec().sources) delete s.checked; }),
  detach: d => change(() => rec().attachedTo.splice(+d.i, 1)),
  close: () => { cur = null; trail = []; show(); draw(); },
  open: d => open(d.list, d.id),
  create: d => { const r = NEW[d.list](); trail = []; cur = {list:d.list, id:r.id}; change(() => db[d.list].push(r)); panel.scrollTop = 0; panel.querySelector('input').focus(); },
  newrel: d => { const q = change(() => addRelative(rec(), d.role)); toast(`Added “${nameOf(q)}”. Tap it to fill in what you know.`); },
  unlink: d => change(() => removeRelative(rec(), d.role, d.id, d.link)),
  drop: d => change(() => { rec().persons = rec().persons.filter(i => i !== d.id); }),
  newin: () => change(() => { const p = newPerson(); db.persons.push(p); rec().persons.push(p.id); }),
  delete: () => { const {list, id} = cur; cur = trail.pop() || null; change(() => removeRecord(list, id)); toast('Deleted. Undo brings it back.'); },
  copy: () => navigator.clipboard.writeText(asText()).then(() => { toast('JSON copied'); if (!db.photos.length) markSaved(); show(); }, () => toast('Copying was blocked by the browser')),
  json: () => { saveFile(asJson(), '.json'); if (!db.photos.length) markSaved(); toast(db.photos.length ? 'JSON exported. The photos are only in the ZIP.' : 'JSON exported'); show(); },
  zip: async () => {
    toast('Preparing the ZIP…'); const now = db, {blob, missing} = await packZip();
    saveFile(blob, '.zip'); if (now === db) markSaved(); toast(missing ? `ZIP exported, but ${count(missing, 'picture')} missing on this device.` : 'ZIP exported'); show();
  },
  share: () => { made = null; page('share'); },
  makeshare: () => makeShare(false), newkey: () => makeShare(true),
  savefile: () => made && saveAs(made.blob, Share.fileOf(made.name)),
  copylink: () => navigator.clipboard.writeText(made.link).then(() => toast('Link copied'), () => { $('f-link').select(); toast('Copying was blocked. Copy the marked link yourself.'); }),
  sendlink: () => navigator.share({title:db.name, text:db.name, url:made.link}).catch(() => {}),
  checklink: () => checkShare(),
  update: () => openShared(db.origin.name, db.origin.key, true),
  takenew: () => { const {file, origin} = arrived; arrived = null; readFile(file, 'open', origin); },
  addnew: () => { const {file, origin} = arrived; arrived = null; readFile(file, 'add', origin); },
  library: () => { shelf = undefined; page('library'); Library.list().then(l => { shelf = l; if (cur?.page === 'library') show(); }); },
  libopen: d => fromLibrary(d.file, 'open'), libadd: d => fromLibrary(d.file, 'add'),
  new: () => leave('New project', () => { load(emptyDb(), {page:'file'}, true); const n = $('f-project'); n.focus(); n.select(); toast('New project started. Undo brings the last one back.'); }),
  goon: () => { const {run} = leaving; leaving = null; run(); },
  take: () => takeImport(),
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
async function readFile(file, mode, origin) { // mode: add to the open project, or open instead of it
  const title = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim() || 'My family', fresh = firstRun || isEmpty();
  try {
    const sig = new Uint8Array(await file.slice(0, 2).arrayBuffer()), start = new TextDecoder('latin1').decode(new Uint8Array(await file.slice(0, 400).arrayBuffer())).replace(/\0/g, '');
    let main = null, ged = null, files = null, dir = '';
    if (sig[0] === 80 && sig[1] === 75) {
      files = await Photos.unzip(file); const find = re => [...files.keys()].filter(k => re.test(k) && !/(^|\/)(__MACOSX|\.)/.test(k)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
      const j = find(/(^|\/)timeline\.json$/) || find(/\.json$/i), g = !j && find(/\.ged$/i); if (!j && !g) throw Error('This ZIP file contains neither a project (JSON) nor a .ged file.');
      if (j) { main = await files.get(j)(); dir = j.slice(0, j.lastIndexOf('/') + 1); } else ged = await files.get(g)();
    } else if (/\.ged$/i.test(file.name) || /^[^{\[]{0,6}0\s+HEAD/.test(start)) ged = file; else main = file;
    if (main) {
      const data = readDb(await main.text(), title); delete data.origin; if (origin) data.origin = origin; if (mode === 'open') {
        const bad = files ? await unpack(data.photos.map(f => [f, f.id]), files, dir) : 0; if (bad < 0) return;
        load(data, null, true); if (storeOk) toast(`Opened ${data.name}` + (bad ? `, but ${count(bad, 'photo')} could not be read.` : !files && data.photos.length ? '. Pictures come only with the ZIP.' : ''));
        return;
      }
      pending = {data, info:null, media:[], files, dir, extra:true};
    } else { const g = readGedcom(decodeGedcom(new Uint8Array(await ged.arrayBuffer()))); g.data.name = title; pending = {...g, files, extra:g.data.events.length <= 200}; }
    Object.assign(pending, {name:file.name, mode, origin, fresh, same:mode === 'open' || fresh ? new Map() : matchPeople(db, pending.data)});
    cur = {page:'incoming'}; trail = []; settle();
  } catch (x) { if (cur?.page !== 'file') { cur = {page:'file'}; settle(); } $('import-msg').textContent = x.message; toast(x.message); }
}
panel.onclick = e => { const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act](b.dataset); };
panel.oninput = e => { const d = e.target.dataset;
  if ('project' in d) showFileName();
  if ('who' in d) { cur.q = e.target.value; $('who').innerHTML = peopleRows(); }
  if ('search' in d) $('hits').innerHTML = hits(e.target.value);
  if (d.t) { const t = parseTime(e.target.value), r = $('r-' + d.t); r.className = 'read' + (t === undefined ? ' bad' : ''); r.textContent = t === undefined ? 'Not a date I can read yet' : t ? 'Read as ' + fmtTime(t) : ''; }
};
panel.onchange = e => { // plain fields keep the form in place, links redraw it
  const el = e.target, d = el.dataset, r = cur?.id && rec();
  if (d.f) change(() => set(r, d.f, el.value.trim() || (cur.list === 'persons' || d.f === 'description' || d.f.includes('ocation') ? null : '')), false);
  else if ('sources' in d) change(() => { r.sources = parseSources(el.value, r.sources); }, false);
  else if (d.t) { const t = parseTime(el.value); if (t === undefined) return; change(() => set(r, d.t, t), false); if (t) { const s = span(t); if (tab === 'timeline' && (s[1] < view[0] || s[0] > view[1])) fit(); } }
  else if (d.c) change(() => { r[d.c] = el.checked; }, false);
  else if ('cat' in d) change(() => { const n = el.value.trim(); let c = db.categories.find(c => c.name.toLowerCase() === n.toLowerCase()); if (n && !c) db.categories.push(c = {...NEW.categories(), name:n}); r.category = n ? c.id : null; }, false);
  else if (d.rel && el.value) return void change(() => addRelative(r, d.rel, person(el.value)));
  else if ('who' in d || 'search' in d || 'keep' in d) return;
  else if (d.shown) return void change(() => setShown([person(d.shown)], el.checked));
  else if ('grouptoggle' in d) return void change(() => toggleGroup(d.grouptoggle, d.type));
  else if ('catshown' in d) return void change(() => toggleGroup(r.id, ''));
  else if ('focus' in d) { cur.focus = el.value; return show(); }
  else if ('extra' in d) return void (pending.extra = el.checked);
  else if ('photos' in d && el.files.length) return void addPhotos([...el.files]);
  else if (d.attach !== undefined && el.value) return void change(() => { const i = el.value.indexOf(':'); r.attachedTo.push({list:el.value.slice(0, i), id:el.value.slice(i + 1)}); });
  else if ('people' in d && el.value) return void change(() => r.persons.push(el.value));
  else if ('project' in d) return void change(() => { db.name = el.value.trim() || 'My family'; }, false);
  else if (d.file && el.files[0]) { const f = el.files[0]; el.value = ''; return void (d.file === 'open' ? leave('Open project', () => readFile(f, 'open')) : readFile(f, 'add')); }
  if (cur?.id && $('title')) $('title').textContent = titleOf(cur.list, rec());
};

if (innerWidth >= 760 && firstRun) cur = {list:'persons', id:'p1'};
show(); showTab(tab);
document.addEventListener('visibilitychange', () => { if (document.hidden) document.activeElement?.blur(); }); // saves a half-typed field when the app is left
Photos.load(firstRun || !storeOk || !savedOk ? null : new Set(db.photos.map(f => f.id))).then(() => { draw(); if (db.photos.length) show(); followLink(); });
addEventListener('hashchange', followLink);
const sizes = new ResizeObserver(() => draw()); sizes.observe(svg);
if (!framed && location.protocol === 'https:' && 'serviceWorker' in navigator) {
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('The app was updated. Close and reopen it to use the new version.'));
  navigator.serviceWorker.register('sw.js'); navigator.storage?.persist?.(); }
}
