// Data and rules only, no drawing. Works on the JSON structure of the design document.
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MON_DE = {'mär':3,'mrz':3,'mai':5,'okt':10,'dez':12};
const LISTS = ['persons','links','weddings','events','periods','categories','photos'];
const PALETTE = ['#1f7a8c','#c8553d','#7a5ea8','#b07d12','#3f7d4e','#b0456f'];
let db;

const emptyDb = () => ({schemaVersion:2, name:'New project', ...Object.fromEntries(LISTS.map(k => [k, []])), hiddenTypes:[]});
const uid = () => 'x' + Math.random().toString(36).slice(2, 10);
const newPerson = o => ({id:uid(), firstName:null, nickname:null, lastName:null, birthName:null, parents:[], birth:null, death:null, description:null, ...o});

function sampleDb() {
  const at = d => ({time:{date:d}, location:null});
  const P = (id, firstName, birth, parents = [], more) => newPerson({id, firstName, lastName:'Berger', birth: birth && at(birth), parents, ...more});
  return {...emptyDb(), name:'Example family',
    persons:[P('p1','Anna','1920-05-14',[],{nickname:'Anni', birthName:'Huber'}), P('p8','Josef','1916',[],{death:at('1988')}),
      P('p2','Clara','1948-09-20',['p1','p8']), P('p3','Paul','1951',['p1','p8']), P('p4','Georg','1953',['p1','p8'],{nickname:'Schorsch'}), P('p5',null,'1955',['p1','p8'],{lastName:null}),
      P('p7','Rosa','1952',[],{birthName:'Maier'}), P('p9','Lena','1977',['p3','p7']), P('p10','Jonas','1980',['p3','p7']), P('p6','Karl',null,[],{lastName:null})],
    weddings:[{id:'w2', persons:['p1','p8'], time:{date:'1946'}, location:null}, {id:'w1', persons:['p3','p7'], time:{date:'1975'}, location:null}],
    events:[{id:'e1', title:'Journey to Hamburg', description:null, time:{date:'1947', uncertain:true}, location:null, category:'c1', persons:['p1']},
      {id:'e2', title:'New house', description:null, time:{date:'1950'}, location:null, category:'c1', persons:['p1','p2']}],
    periods:[{id:'z1', name:'World War II', color:'#c8553d', start:{date:'1939'}, end:{date:'1945'}, showStart:false, showEnd:false},
      {id:'z2', name:'Family in Vienna', color:'#b07d12', start:{date:'1936'}, end:{date:'1946'}, showStart:false, showEnd:false},
      {id:'z3', name:'Family in Hamburg', color:'#1f7a8c', start:{date:'1947', uncertain:true}, end:null, showStart:false, showEnd:false}],
    categories:[{id:'c1', name:"Anna's journey", color:'#1f7a8c'}]};
}

/* ---------- time ---------- */
const iso = (y, m, d) => {
  y = +y; m = m && +m; d = d && +d;
  if (y < 1000 || y > 2200 || (m !== undefined && (m < 1 || m > 12))) return;
  if (d !== undefined && (d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate())) return;
  return [String(y), m, d].filter(v => v !== undefined).map(v => String(v).padStart(2, '0')).join('-');
};
const monthNo = w => { w = w.toLowerCase().slice(0, 3); return MON_DE[w] || MON.findIndex(m => m.toLowerCase() === w) + 1 || 99; };
function parseDate(s) {
  let m;
  s = s.trim();
  if (m = s.match(/^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/)) return iso(m[1], m[2], m[3]);
  if (m = s.match(/^(\d{1,2})[.\/]\s*(\d{1,2})[.\/]\s*(\d{4})$/)) return iso(m[3], m[2], m[1]);
  if (m = s.match(/^(\d{1,2})[.\/]\s*(\d{4})$/)) return iso(m[2], m[1]);
  if (m = s.match(/^(?:(\d{1,2})\.?\s+)?([a-zäöü]+)\.?\s+(\d{4})$/i)) return iso(m[3], monthNo(m[2]), m[1]);
}
// Text to time. Empty gives null (unknown), unreadable text gives undefined.
function parseTime(s) {
  s = s.trim();
  if (!s) return null;
  let uncertain = false, m;
  s = s.replace(/\?$|^(?:ca\.?|about|around|circa|um|~)\s*/gi, () => { uncertain = true; return ''; }).trim();
  const flag = uncertain ? {uncertain:true} : {};
  if (m = s.match(/^(\d{4})\s*-\s*(\d{4})$/) || s.match(/^(?:between|zwischen)?\s*(.+?)\s*(?:\bto\b|\band\b|\bund\b|\bbis\b|&|–|\.\.|\s-\s)\s*(.+)$/i)) {
    const a = parseDate(m[1]), b = parseDate(m[2]);
    return a && b && dateSpan(a)[0] <= dateSpan(b)[0] ? {between:[a, b], ...flag} : undefined;
  }
  const d = parseDate(s);
  return d ? {date:d, ...flag} : undefined;
}
const frac = ms => { const y = new Date(ms).getUTCFullYear(), a = Date.UTC(y, 0), b = Date.UTC(y + 1, 0); return y + (ms - a) / (b - a); };
function dateSpan(s) { // earliest and latest moment as decimal years
  const [y, m, d] = s.split('-').map(Number);
  return [frac(Date.UTC(y, (m || 1) - 1, d || 1)), frac(d ? Date.UTC(y, m - 1, d + 1) : m ? Date.UTC(y, m, 1) : Date.UTC(y + 1, 0))];
}
const span = t => !t ? null : t.date ? dateSpan(t.date) : [dateSpan(t.between[0])[0], dateSpan(t.between[1])[1]];
const fmtDate = s => { const [y, m, d] = s.split('-'); return [d && +d, m && MON[m - 1], y].filter(Boolean).join(' '); };
const fmtTime = t => !t ? '' : (t.date ? fmtDate(t.date) : t.between.map(fmtDate).join(' to ')) + (t.uncertain ? '?' : '');

// First and last possible day of a time, as [year, month, day]
function days(t) {
  const [a, b] = t.date ? [t.date, t.date] : t.between, f = a.split('-').map(Number), [y, m, d] = b.split('-').map(Number);
  return [[f[0], f[1] || 1, f[2] || 1], [y, m || 12, d || new Date(Date.UTC(y, m || 12, 0)).getUTCDate()]];
}
const months = (a, b) => (b[0] - a[0]) * 12 + b[1] - a[1] - (b[2] < a[2] ? 1 : 0); // completed months from a to b
// Age at a moment: null when not born yet, otherwise text such as "32", "32 or 33" or "8 months"
function ageAt(birth, when) {
  if (!birth) return 'age unknown';
  const b = days(birth), t = days(when), lo = months(b[1], t[0]), hi = months(b[0], t[1]);
  if (hi < 0) return null;
  const about = birth.uncertain || when.uncertain ? 'about ' : '', y0 = Math.floor(Math.max(lo, 0) / 12), y1 = Math.floor(hi / 12);
  if (lo < 0) return y1 < 1 ? 'born around this time' : `up to ${about}${y1}, or not born yet`;
  if (y1 === 0 && lo === hi) return about + (hi === 0 ? 'under 1 month' : hi === 1 ? '1 month' : hi + ' months');
  if (y1 === 0) return 'under 1';
  return about + (y0 === y1 ? y0 : y1 - y0 === 1 ? `${y0} or ${y1}` : `${y0} to ${y1}`);
}
const before = (a, b) => months(a, b) > 0 || a.join() !== b.join() && Date.UTC(...a) < Date.UTC(...b);

/* ---------- people ---------- */
const person = id => db.persons.find(p => p.id === id);
const byIds = ids => ids.map(person).filter(Boolean);
// Name styles: 'full' for lists and forms, 'first' or 'nick' for the timeline and the tree.
function ownName(p, style = 'full') {
  const short = p.firstName || p.nickname || p.lastName || '';
  if (style === 'first') return short;
  if (style === 'nick') return p.nickname || short;
  return [p.firstName, p.nickname && (p.firstName || p.lastName ? `“${p.nickname}”` : p.nickname), p.lastName].filter(Boolean).join(' ');
}
const parentsOf = p => byIds(p.parents);
const childrenOf = p => db.persons.filter(q => q.parents.includes(p.id));
const linkedBy = (p, type) => db.links.filter(l => l.type === type && l.persons.includes(p.id));
const other = (p, l) => person(l.persons.find(i => i !== p.id));

function siblingsOf(p) {
  const out = db.persons.filter(q => q !== p && q.parents.some(i => p.parents.includes(i)))
    .map(q => ({p:q, via:'through ' + byIds(q.parents.filter(i => p.parents.includes(i))).map(q => nameOf(q)).join(' and ')}));
  for (const l of linkedBy(p, 'sibling')) { const q = other(p, l); if (q && !out.some(o => o.p === q)) out.push({p:q, link:l.id}); }
  return out;
}
function partnersOf(p) {
  const out = [];
  for (const w of db.weddings) if (w.persons.includes(p.id)) for (const q of byIds(w.persons)) if (q !== p && !out.some(o => o.p === q)) out.push({p:q, wedding:w.id, via:'wedding ' + (fmtTime(w.time) || 'without date')});
  for (const l of linkedBy(p, 'partner')) { const q = other(p, l); if (q && !out.some(o => o.p === q)) out.push({p:q, link:l.id}); }
  return out;
}
const relatives = (p, role) => role === 'parent' ? parentsOf(p).map(q => ({p:q, direct:1})) : role === 'child' ? childrenOf(p).map(q => ({p:q, direct:1}))
  : role === 'partner' ? partnersOf(p) : siblingsOf(p);

function nameOf(p, style = 'full') {
  if (ownName(p)) return ownName(p, style);
  const named = list => list.find(q => ownName(q));
  const par = named(parentsOf(p));
  if (par) { // several unnamed children of one parent are numbered
    const same = childrenOf(par).filter(q => !ownName(q) && named(parentsOf(q)) === par);
    return 'Unnamed child of ' + ownName(par, style) + (same.length > 1 ? ` (${same.indexOf(p) + 1})` : '');
  }
  const kid = named(childrenOf(p)); if (kid) return 'Unnamed parent of ' + ownName(kid, style);
  const mates = db.weddings.filter(w => w.persons.includes(p.id)).flatMap(w => byIds(w.persons)).concat(linkedBy(p, 'partner').map(l => other(p, l)).filter(Boolean));
  const mate = named(mates); if (mate) return 'Unnamed partner of ' + ownName(mate, style);
  const sib = named(linkedBy(p, 'sibling').map(l => other(p, l)).filter(Boolean)); if (sib) return 'Unnamed sibling of ' + ownName(sib, style);
  return 'Unnamed person';
}
function reach(p, step) { // everyone up (parentsOf) or down (childrenOf) the family line
  const seen = new Set(), todo = [p];
  while (todo.length) for (const q of step(todo.pop())) if (!seen.has(q)) { seen.add(q); todo.push(q); }
  return seen;
}
const born = p => span(p.birth && p.birth.time), died = p => span(p.death && p.death.time);
// False only when the known dates rule it out: parent under 12, or dead more than a year before the birth.
function canBeParent(par, kid) {
  const a = born(par), b = born(kid), d = died(par);
  return !(a && b && b[1] - a[0] < 12) && !(d && b && b[0] - d[1] > 1);
}
const livesOverlap = (p, q) => !(born(p) && died(q) && born(p)[0] > died(q)[1]) && !(born(q) && died(p) && born(q)[0] > died(p)[1]);
const siblingAges = (p, q) => { const a = born(p), b = born(q); return !(a && b) || Math.max(a[0] - b[1], b[0] - a[1]) <= 45; };

function candidates(p, role) {
  if (role === 'parent' && p.parents.length > 1) return [];
  const up = reach(p, parentsOf), down = reach(p, childrenOf);
  const mates = partnersOf(p).map(o => o.p), sibs = siblingsOf(p).map(o => o.p);
  return db.persons.filter(q => {
    if (q === p || mates.includes(q) || sibs.includes(q)) return false;
    if (role === 'parent') return !p.parents.includes(q.id) && !down.has(q) && canBeParent(q, p);
    if (role === 'child') return !q.parents.includes(p.id) && q.parents.length < 2 && !up.has(q) && canBeParent(p, q);
    if (up.has(q) || down.has(q)) return false;
    return role === 'partner' ? livesOverlap(p, q) : siblingAges(p, q);
  }).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}
function addRelative(p, role, q) {
  if (!q) db.persons.push(q = newPerson());
  if (role === 'parent') p.parents.push(q.id);
  else if (role === 'child') q.parents.push(p.id);
  else {
    // A sibling without parents takes over the known ones, so it also appears in the parents' entries.
    const [from, to] = p.parents.length ? [p, q] : [q, p];
    if (role === 'sibling' && from.parents.length && !to.parents.length && parentsOf(from).every(x => canBeParent(x, to))) to.parents = [...from.parents];
    else db.links.push({id:uid(), type:role, persons:[p.id, q.id]});
  }
  return q;
}
function removeRelative(p, role, qid, linkId) {
  if (role === 'parent') p.parents = p.parents.filter(i => i !== qid);
  else if (role === 'child') { const q = person(qid); q.parents = q.parents.filter(i => i !== p.id); }
  else db.links = db.links.filter(l => l.id !== linkId);
}
function removeRecord(list, id) {
  db[list] = db[list].filter(r => r.id !== id);
  if (list === 'categories') for (const r of [...db.events, ...db.periods]) if (r.category === id) r.category = null;
  for (const f of db.photos) f.attachedTo = f.attachedTo.filter(a => !(a.list === list && a.id === id));
  if (list === 'persons') {
    for (const p of db.persons) p.parents = p.parents.filter(i => i !== id);
    db.links = db.links.filter(l => !l.persons.includes(id));
    for (const r of [...db.weddings, ...db.events]) r.persons = r.persons.filter(i => i !== id);
    db.weddings = db.weddings.filter(w => w.persons.length);
  }
}

/* ---------- who is shown on the timeline (the tree always shows everyone) ---------- */
// A family line without the person: 'up' all ancestors, 'down' all descendants and their partners.
function familyLine(p, way) {
  if (way === 'up') return [...reach(p, parentsOf)].filter(q => q !== p);
  const down = reach(p, childrenOf), up = reach(p, parentsOf), out = new Set(down);
  for (const q of down) for (const o of partnersOf(q)) if (!up.has(o.p)) out.add(o.p);
  out.delete(p); return [...out];
}
const setShown = (people, on) => { for (const p of people) if (on) delete p.hidden; else p.hidden = true; };
const showOnly = p => { setShown(db.persons, false); setShown([p, ...partnersOf(p).map(o => o.p), ...familyLine(p, 'up'), ...familyLine(p, 'down')], true); };
// Weddings and events stay while one of their people is shown, photos while one of their entries is.
const TYPES = {births:'Births', deaths:'Deaths', weddings:'Weddings', other:'No category'}; // legend entries besides the categories
const typeOff = t => !!db.hiddenTypes?.includes(t);
const groupShown = r => { const c = r.category && db.categories.find(c => c.id === r.category); return c ? !c.hidden : !typeOff('other'); };
const isShown = (list, r) => list === 'persons' ? !r.hidden : list === 'periods' ? groupShown(r) : list === 'events' && !groupShown(r) || list === 'weddings' && typeOff('weddings') ? false
  : list === 'photos' ? !r.attachedTo.length || r.attachedTo.some(a => { const o = db[a.list].find(o => o.id === a.id); return o && isShown(a.list, o); })
  : !r.persons.length || r.persons.some(i => !person(i)?.hidden);

/* ---------- a moment and the people around it ---------- */
const unique = a => [...new Set(a)];
const KIN = {
  Partners:p => partnersOf(p).map(o => o.p), Children:childrenOf, Parents:parentsOf, Siblings:p => siblingsOf(p).map(o => o.p),
  Grandparents:p => parentsOf(p).flatMap(parentsOf), 'Uncles and aunts':p => parentsOf(p).flatMap(q => siblingsOf(q).map(o => o.p)),
};
// Groups of relatives with their age at that time. People not born yet are left out, those who had died are listed separately.
function kinAt(subjects, when, roles) {
  const seen = new Set(subjects), out = [];
  for (const role of roles) {
    const alive = [], dead = [];
    for (const p of unique(subjects.flatMap(KIN[role]))) {
      if (seen.has(p)) continue;
      const age = ageAt(p.birth?.time, when), d = p.death?.time; if (age === null) continue;
      seen.add(p);
      if (d && before(days(d)[1], days(when)[0])) dead.push({p, d}); else alive.push({p, age, d:d && !before(days(when)[1], days(d)[0]) ? d : null});
    }
    const old = (a, b) => (born(a.p)?.[0] ?? 9999) - (born(b.p)?.[0] ?? 9999);
    if (alive.length || dead.length) out.push({role, alive:alive.sort(old), dead:dead.sort(old)});
  }
  return out;
}

/* ---------- photos ---------- */
const HOLDERS = ['persons','weddings','events','periods']; // what a photo can be attached to
const photosOf = (list, id) => db.photos.filter(f => f.attachedTo.some(a => a.list === list && a.id === id));
function photoTime(f) { // own date, otherwise the date of the event, wedding or period it belongs to
  if (f.time) return {span:span(f.time), text:fmtTime(f.time)};
  for (const a of f.attachedTo) {
    const r = db[a.list].find(r => r.id === a.id); if (!r || a.list === 'persons') continue;
    if (a.list !== 'periods') { if (r.time) return {span:span(r.time), text:fmtTime(r.time)}; continue; }
    const s = span(r.start), e = span(r.end); if (s || e) return {span:[(s || e)[0], (e || s)[1]], text:r.name};
  }
  return null;
}

/* ---------- sources of events and periods: {title, url, checked}, checked is false until someone has opened the link ---------- */
const webUrl = u => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u) ? u : null;
const sourceText = l => (l || []).map(s => [s.title, s.url].filter(Boolean).join(' | ')).join('\n');
function parseSources(text, old = []) { // one source per line: "title | link", either part may be missing
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(.*?)\s*\|?\s*(https?:\/\/\S+)$/i), s = {title:(m ? m[1] : l) || m[2], url:m ? m[2] : null};
    const same = old.find(o => o.title === s.title && (o.url || null) === s.url); return same || s;
  });
}

/* ---------- import ---------- */
// "Familie Müller & Söhne" becomes "Familie_Mueller_Soehne"
const fileName = name => (name || '').replace(/[äöüÄÖÜß]/g, c => ({ä:'ae',ö:'oe',ü:'ue',Ä:'Ae',Ö:'Oe',Ü:'Ue',ß:'ss'})[c]).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]/g, ' ').trim().replace(/\s+/g, '_').slice(0, 80) || 'project';
function readDb(text, fallback = 'My family') { // throws with a readable message
  let d; try { d = JSON.parse(text); } catch { throw Error('This is not a readable JSON file.'); }
  if (!d || ![1, 2].includes(d.schemaVersion)) throw Error(d?.schemaVersion > 2 ? 'This file comes from a newer version of the app. Update the app first.' : 'This file is not a family timeline (schemaVersion 1 or 2 expected).');
  const out = {...d}, str = v => typeof v === 'string' ? v : null, ids = v => Array.isArray(v) ? v.filter(i => typeof i === 'string') : [];
  const okDate = s => typeof s === 'string' && /^\d{4}(-\d\d){0,2}$/.test(s) && parseDate(s) === s;
  const time = (t, w) => { if (t == null) return null; if (okDate(t.date) || (Array.isArray(t.between) && t.between.length === 2 && t.between.every(okDate))) return t; throw Error('Unreadable date in ' + w + ': ' + JSON.stringify(t)); };
  const color = c => /^#[0-9a-f]{6}$/i.test(c) ? c : PALETTE[0];
  for (const k of LISTS) {
    if (d[k] !== undefined && !Array.isArray(d[k])) throw Error(`"${k}" must be a list.`);
    const seen = new Set();
    out[k] = (d[k] || []).map(r => {
      if (!r || typeof r.id !== 'string' || seen.has(r.id)) throw Error(`An entry in "${k}" has a missing or repeated id.`);
      seen.add(r.id); return {...r};
    });
  }
  if (d.schemaVersion === 1) for (const e of out.events) { e.title = e.description; e.description = null; } // version 1 kept the title of an event in "description"
  out.schemaVersion = 2; out.name = str(d.name)?.trim() || fallback; out.hiddenTypes = ids(d.hiddenTypes).filter(t => t in TYPES);
  for (const k of LISTS) if (k !== 'links') for (const r of out[k]) r.description = str(r.description);
  const cats = new Set(out.categories.map(c => c.id)), cat = v => cats.has(v) ? v : null;
  const known = new Set(out.persons.map(p => p.id)), people = v => ids(v).filter(i => known.has(i));
  for (const p of out.persons) {
    for (const f of ['firstName','nickname','lastName','birthName']) p[f] = str(p[f]);
    if (p.hidden !== true) delete p.hidden;
    p.parents = people(p.parents).filter(i => i !== p.id);
    for (const f of ['birth','death']) p[f] = p[f] ? {...p[f], time:time(p[f].time, p.id), location:str(p[f].location)} : null;
  }
  for (const r of [...out.links, ...out.weddings, ...out.events]) r.persons = people(r.persons);
  out.links = out.links.filter(l => l.persons.length === 2);
  for (const r of [...out.weddings, ...out.events]) { r.time = time(r.time, r.id); r.location = str(r.location); }
  for (const e of out.events) { e.title = str(e.title) || ''; e.category = cat(e.category); }
  for (const z of out.periods) { z.name = str(z.name) || ''; z.color = color(z.color); z.category = cat(z.category); z.start = time(z.start, z.id); z.end = time(z.end, z.id); }
  for (const r of [...out.events, ...out.periods]) {
    if (r.sources !== undefined) r.sources = (Array.isArray(r.sources) ? r.sources : []).filter(s => s && (str(s.title) || webUrl(s.url))).map(s => ({title:str(s.title) || s.url, url:webUrl(s.url), ...(s.checked === false ? {checked:false} : {})}));
  }
  for (const c of out.categories) { c.name = str(c.name) || ''; if (c.hidden !== true) delete c.hidden; c.color = color(c.color); }
  for (const f of out.photos) {
    f.file = str(f.file) || `photos/${f.id}.jpg`; f.caption = str(f.caption) || ''; f.time = time(f.time, f.id);
    f.attachedTo = [f.attachedTo].flat().filter(a => a && HOLDERS.includes(a.list) && out[a.list].some(r => r.id === a.id)).map(a => ({list:a.list, id:a.id}));
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = {setDb:d => global.db = db = d, ownName, getDb:() => db, sampleDb, emptyDb, newPerson, parseTime, fmtTime, span, person, nameOf, candidates, addRelative, removeRelative, removeRecord, relatives, fileName, typeOff, groupShown, familyLine, setShown, showOnly, isShown, ageAt, kinAt, photosOf, photoTime, parseSources, sourceText, siblingsOf, partnersOf, childrenOf, readDb};
