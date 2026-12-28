// Data and rules only, no drawing. Works on the JSON structure of the design document.
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MON_DE = {'mär':3,'mrz':3,'mai':5,'okt':10,'dez':12};
const LISTS = ['persons','links','weddings','events','periods','categories','photos'];
const PALETTE = ['#1f7a8c','#c8553d','#7a5ea8','#b07d12','#3f7d4e','#b0456f'];
let db;

const emptyDb = () => ({schemaVersion:1, ...Object.fromEntries(LISTS.map(k => [k, []]))});
const uid = () => 'x' + Math.random().toString(36).slice(2, 10);
const newPerson = o => ({id:uid(), firstName:null, nickname:null, lastName:null, birthName:null, parents:[], birth:null, death:null, ...o});

function sampleDb() {
  const at = d => ({time:{date:d}, location:null});
  const P = (id, firstName, birth, parents = [], more) => newPerson({id, firstName, lastName:'Berger', birth: birth && at(birth), parents, ...more});
  return {...emptyDb(),
    persons:[P('p1','Anna','1920-05-14',[],{nickname:'Anni', birthName:'Huber'}), P('p8','Josef','1916',[],{death:at('1988')}),
      P('p2','Clara','1948-09-20',['p1','p8']), P('p3','Paul','1951',['p1','p8']), P('p4','Georg','1953',['p1','p8'],{nickname:'Schorsch'}), P('p5',null,'1955',['p1','p8'],{lastName:null}),
      P('p7','Rosa','1952',[],{birthName:'Maier'}), P('p9','Lena','1977',['p3','p7']), P('p10','Jonas','1980',['p3','p7']), P('p6','Karl',null,[],{lastName:null})],
    weddings:[{id:'w2', persons:['p1','p8'], time:{date:'1946'}, location:null}, {id:'w1', persons:['p3','p7'], time:{date:'1975'}, location:null}],
    events:[{id:'e1', description:'Journey to Hamburg', time:{date:'1947', uncertain:true}, location:null, category:'c1', persons:['p1']},
      {id:'e2', description:'New house', time:{date:'1950'}, location:null, category:'c1', persons:['p1','p2']}],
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
  if (list === 'persons') {
    for (const p of db.persons) p.parents = p.parents.filter(i => i !== id);
    db.links = db.links.filter(l => !l.persons.includes(id));
    for (const r of [...db.weddings, ...db.events]) r.persons = r.persons.filter(i => i !== id);
    db.weddings = db.weddings.filter(w => w.persons.length);
  }
}

/* ---------- import ---------- */
function readDb(text) { // throws with a readable message
  let d; try { d = JSON.parse(text); } catch { throw Error('This is not a readable JSON file.'); }
  if (!d || d.schemaVersion !== 1) throw Error('This file is not a family timeline (schemaVersion 1 expected).');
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
  const known = new Set(out.persons.map(p => p.id)), people = v => ids(v).filter(i => known.has(i));
  for (const p of out.persons) {
    for (const f of ['firstName','nickname','lastName','birthName']) p[f] = str(p[f]);
    p.parents = people(p.parents).filter(i => i !== p.id);
    for (const f of ['birth','death']) p[f] = p[f] ? {...p[f], time:time(p[f].time, p.id), location:str(p[f].location)} : null;
  }
  for (const r of [...out.links, ...out.weddings, ...out.events]) r.persons = people(r.persons);
  out.links = out.links.filter(l => l.persons.length === 2);
  for (const r of [...out.weddings, ...out.events]) { r.time = time(r.time, r.id); r.location = str(r.location); }
  for (const e of out.events) { e.description = str(e.description) || ''; e.category = str(e.category); }
  for (const z of out.periods) { z.name = str(z.name) || ''; z.color = color(z.color); z.start = time(z.start, z.id); z.end = time(z.end, z.id); }
  for (const c of out.categories) { c.name = str(c.name) || ''; c.color = color(c.color); }
  return out;
}
if (typeof module !== 'undefined') module.exports = {setDb:d => global.db = db = d, ownName, getDb:() => db, sampleDb, emptyDb, newPerson, parseTime, fmtTime, span, person, nameOf, candidates, addRelative, removeRelative, removeRecord, relatives, siblingsOf, partnersOf, childrenOf, readDb};
