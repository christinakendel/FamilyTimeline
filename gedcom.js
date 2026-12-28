// Reads GEDCOM files (5.5, 5.5.1 and 7) and turns them into the app's own data structure. No drawing.

/* ---------- text encoding ---------- */
const ANSEL = {0xA1:'Ł',0xA2:'Ø',0xA3:'Đ',0xA4:'Þ',0xA5:'Æ',0xA6:'Œ',0xA7:'ʹ',0xA8:'·',0xAA:'®',0xAB:'±',0xAE:'ʼ',0xB0:'ʻ',0xB1:'ł',0xB2:'ø',0xB3:'đ',0xB4:'þ',0xB5:'æ',0xB6:'œ',0xB7:'ʺ',0xB8:'ı',0xB9:'£',0xBA:'ð',0xC0:'°',0xC3:'©',0xC5:'¿',0xC6:'¡',0xC7:'ß',0xCF:'ß'};
const ANSEL_MARK = {0xE0:0x309,0xE1:0x300,0xE2:0x301,0xE3:0x302,0xE4:0x303,0xE5:0x304,0xE6:0x306,0xE7:0x307,0xE8:0x308,0xE9:0x30C,0xEA:0x30A,0xED:0x315,0xEE:0x30B,0xEF:0x310,0xF0:0x327,0xF1:0x328,0xF2:0x323,0xF3:0x324,0xF4:0x325,0xF5:0x333,0xF6:0x332,0xF7:0x326,0xF8:0x31C,0xF9:0x32E};
const DOS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº';
function decodeGedcom(b) { // Uint8Array to text
  if (b[0] === 0xFF && b[1] === 0xFE || b[1] === 0 && b[0]) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xFE && b[1] === 0xFF || b[0] === 0 && b[1]) return new TextDecoder('utf-16be').decode(b);
  const name = (new TextDecoder('latin1').decode(b.subarray(0, 4000)).match(/^\s*1\s+CHAR\s+(\S+)/m)?.[1] || '').toUpperCase();
  if (name === 'ANSEL') {
    let out = '', marks = '';
    for (let i = 0; i < b.length; i += 8192) { let part = ''; for (const c of b.subarray(i, i + 8192)) { // accents stand before their letter
      if (ANSEL_MARK[c]) marks = String.fromCharCode(ANSEL_MARK[c]) + marks; else { part += (c < 128 ? String.fromCharCode(c) : ANSEL[c] || '\uFFFD') + marks; marks = ''; } } out += part; }
    return out.normalize('NFC');
  }
  if (/^(IBM|CP437|CP850|MSDOS)/.test(name)) return Array.from(b, c => c < 128 ? String.fromCharCode(c) : c === 0xE1 ? 'ß' : DOS[c - 128] || '\uFFFD').join('');
  try { return new TextDecoder('utf-8', {fatal:true}).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/* ---------- lines to a tree of records ---------- */
function gedcomTree(text) {
  const top = {tag:'', value:'', kids:[]}, open = [top]; let bad = 0;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\n\r|\r|\n/)) {
    if (!line.trim()) continue;
    const m = line.match(/^\s*(\d{1,2})\s+(?:@([^@\s][^@]*)@\s+)?([A-Za-z0-9_]+)(?: (.*))?$/), level = m && +m[1];
    if (!m || level > open.length - 1) { bad++; continue; }
    const node = {id:m[2], tag:m[3].toUpperCase(), value:m[4] || '', kids:[]}, parent = open[level];
    if (node.tag === 'CONT' || node.tag === 'CONC') { parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value; continue; }
    parent.kids.push(node); open.length = level + 1; open.push(node);
  }
  return {top, bad};
}
const kid = (n, ...tags) => n?.kids.find(k => tags.includes(k.tag));
const kidsWith = (n, ...tags) => n.kids.filter(k => tags.includes(k.tag));
const word = (n, ...tags) => kid(n, ...tags)?.value.replace(/@@/g, '@').replace(/\s+/g, ' ').trim() || null;
const pointer = v => v.trim().match(/^@([^@]+)@$/)?.[1];

// Notes, written directly or as a link to a shared note; some programs store them as HTML
function noteText(top, ...nodes) {
  top.notes ||= new Map(kidsWith(top, 'NOTE', 'SNOTE').filter(n => n.id).map(n => [n.id, n]));
  const out = nodes.filter(Boolean).flatMap(n => kidsWith(n, 'NOTE', 'SNOTE')).map(n => { const p = pointer(n.value); return p ? top.notes.get(p)?.value || '' : n.value; })
    .map(s => (/<(p|br|div|span|b|i)\b[^>]*>/i.test(s) ? s.replace(/<br\s*\/?>|<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : s).replace(/@@/g, '@').trim());
  return [...new Set(out)].filter(Boolean).join('\n\n') || null;
}

/* ---------- dates ---------- */
const GMON = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
function julianToIso(y, m, d) { // the same day in today's calendar
  const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3, j = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - 32083;
  return new Date((j - 2440588) * 864e5).toISOString().slice(0, 10);
}
function gedcomDay(s) {
  let julian = false;
  s = s.trim().replace(/^@#D([^@]+)@\s*|^(GREGORIAN|JULIAN|FRENCH_R|HEBREW)\s+/i, (_, a, b) => { const c = (a || b).toUpperCase(); julian = c === 'JULIAN'; return julian || c === 'GREGORIAN' ? '' : '? '; });
  s = s.replace(/^(.*\b\d{3,4})\/(\d{2,4})\b/, (_, a, b) => { const y = +a.match(/\d+$/)[0] + 1; return String(y).endsWith(b.slice(-2)) ? a.replace(/\d+$/, y) : a; }).replace(/\s*(AD|CE)$/i, ''); // 1699/00 means 1700
  const m = s.match(/^(?:(\d{1,2})\s+)?([A-Z]{3})\s+(\d{3,4})$/i), mon = m ? GMON.indexOf(m[2].toUpperCase()) + 1 : 0;
  if (mon) { const d = iso(m[3], mon, m[1]); return d && julian && m[1] ? julianToIso(+m[3], mon, +m[1]) : d; }
  return parseDate(s);
}
// Returns {time, until, changed}. until: end of a FROM ... TO span; changed: the app cannot express it exactly.
function gedcomTime(v) {
  let s = v.replace(/\s+/g, ' ').trim(), m;
  if (!s) return null;
  if (m = s.match(/^INT\s+(.+?)\s*\(/i)) return one(m[1], true);
  s = s.replace(/\s*\([^)]*\)\s*$/, '');
  if (m = s.match(/^(?:BET|BETWEEN)\.?\s+(.+?)\s+AND\s+(.+)$/i)) { const a = gedcomDay(m[1]), b = gedcomDay(m[2]); return a && b ? {time:a === b ? {date:a} : dateSpan(a)[0] <= dateSpan(b)[0] ? {between:[a, b]} : {between:[b, a]}} : one(a ? m[1] : m[2], true, true); }
  if (m = s.match(/^FROM\s+(.+?)(?:\s+TO\s+(.+))?$/i)) { const a = one(m[1]); return a && {...a, until:m[2] ? gedcomDay(m[2]) : undefined}; }
  if (m = s.match(/^(?:BEF|AFT|TO|BEFORE|AFTER)\.?\s+(.+)$/i)) return one(m[1], true, true);
  if (m = s.match(/^(?:ABT|ABOUT|CAL|EST|CIR|CIRCA|CA|UM|ERR)\.?\s+(.+)$/i)) return one(m[1], true);
  const r = one(s); if (r) return r;
  const t = parseTime(s); return t ? {time:t} : null; // free forms such as "ca. 1920" or "1.3.1951"
  function one(x, uncertain, changed) { const d = gedcomDay(x); return d ? {time:uncertain ? {date:d, uncertain:true} : {date:d}, changed} : null; }
}

/* ---------- records to app data ---------- */
const LIFE = {EMIG:'Emigration',IMMI:'Immigration',RESI:'Residence',OCCU:'Occupation',EDUC:'Education',GRAD:'Graduation',RETI:'Retirement',CENS:'Census',NATU:'Naturalization',CONF:'Confirmation',FCOM:'First communion',ORDN:'Ordination',ADOP:'Adoption',_MILT:'Military service',_MILI:'Military service',MILI:'Military service',EVEN:'Event',FACT:'Event'};
const PAIR = {DIV:'Divorce',ENGA:'Engagement',ANUL:'Annulment'};
function readGedcom(text) {
  const {top, bad} = gedcomTree(text), out = emptyDb(), info = {bad, unread:0, approx:0, undated:0, families:0, stand:0};
  if (!kid(top, 'HEAD') && !kid(top, 'INDI')) throw Error('This is not a readable GEDCOM file.');
  const indi = kidsWith(top, 'INDI').filter(n => n.id), ids = new Map(indi.map(n => [n.id, uid()])), P = new Map(), media = [];
  const objects = new Map(kidsWith(top, 'OBJE').filter(n => n.id).map(n => [n.id, n]));
  const when = n => { const v = word(n, 'DATE'); if (!v) return null; const t = gedcomTime(v); if (!t) info.unread++; else if (t.changed) info.approx++; return t; };
  const where = n => word(n, 'PLAC') || word(n, 'ADDR');
  const fact = n => { if (!n) return null; const time = when(n)?.time || null, location = where(n); return time || location ? {time, location} : null; };
  const pictures = (n, list, id) => { for (const o of kidsWith(n, 'OBJE')) { const r = pointer(o.value) ? objects.get(pointer(o.value)) : o; if (!r) continue; for (const f of kidsWith(r, 'FILE')) if (f.value.trim()) media.push({file:f.value.trim(), caption:word(f, 'TITL') || word(r, 'TITL') || '', at:{list, id}}); } };
  const event = (n, label, persons) => {
    const t = when(n); if (!t) { info.undated++; return; }
    const type = word(n, 'TYPE'), value = n.value.replace(/\s+/g, ' ').trim(), own = ['EVEN','FACT'].includes(n.tag), e = {id:uid(), title:'', description:noteText(top, n), time:t.time, location:where(n), category:null, persons};
    e.title = [own ? type || value || label : label, value && value !== 'Y' && !(own && !type) ? value : !own && type].filter(Boolean).join(': ') + (t.until ? ` (until ${fmtDate(t.until)})` : '');
    out.events.push(e); pictures(n, 'events', e.id);
  };

  for (const n of indi) {
    const p = newPerson({id:ids.get(n.id), gedcomId:n.id, description:noteText(top, n)}), all = kidsWith(n, 'NAME'), type = x => (word(x, 'TYPE') || '').toLowerCase();
    const married = all.find(x => type(x).startsWith('married')), main = all.find(x => x !== married && type(x) === 'birth') || all.find(x => x !== married) || all[0];
    const parts = x => { const m = (x?.value || '').match(/^([^/]*)(?:\/([^/]*)\/?)?(.*)$/); return {given:word(x, 'GIVN') || m[1].trim(), last:[word(x, 'SPFX'), word(x, 'SURN')].filter(Boolean).join(' ') || (m[2] || '').trim()}; };
    if (main) {
      const a = parts(main); let nick = word(main, 'NICK') || word(n, 'NICK') || word(main, '_RUFNAME', '_RUFN') || word(n, '_RUFNAME', '_RUFN');
      a.given = a.given.replace(/["“„]([^"“”„]+)["”“]/, (_, q) => { nick ||= q.trim(); return ''; }).replace(/([\p{L}-]+)\*/u, (_, q) => { nick ||= q; return q; }).replace(/\s+/g, ' ').replace(/,$/, '').trim();
      const real = s => s && !/^(\?+|_+|\.+|n\.? ?n\.?|unknown|unbekannt)$/i.test(s) ? s : null; // placeholders for unknown names
      p.firstName = real(a.given); p.lastName = real(a.last); p.nickname = nick && nick !== p.firstName ? nick : null;
      const m = word(main, '_MARNM') || word(n, '_MARNM'), other = married && married !== main ? parts(married).last : m && (m.match(/\/([^/]+)\//)?.[1] || (a.given && m.startsWith(a.given) ? m.slice(a.given.length) : m)).trim();
      if (other && other !== p.lastName) { p.birthName = p.lastName; p.lastName = other; }
    }
    const first = tag => { const e = kidsWith(n, tag); return fact(e.find(x => word(x, 'DATE')) || e[0]); };
    p.birth = first('BIRT'); p.death = first('DEAT');
    for (const [field, tags] of [['birth', ['BAPM','CHR']], ['death', ['BURI','CREM']]]) if (!p[field]?.time) { // baptism or burial stands in for a missing date
      const e = n.kids.find(x => tags.includes(x.tag) && word(x, 'DATE')), t = e && when(e)?.time; if (!t) continue;
      p[field] = {location:null, ...p[field], time:{...t, uncertain:true}}; info.stand++;
    }
    for (const e of n.kids) if (LIFE[e.tag]) event(e, LIFE[e.tag], [p.id]);
    pictures(n, 'persons', p.id); P.set(n.id, p); out.persons.push(p);
  }

  const families = new Map(kidsWith(top, 'FAM').filter(n => n.id).map(n => [n.id, {n, mates:[...new Set(kidsWith(n, 'HUSB', 'WIFE').map(k => P.get(pointer(k.value))).filter(Boolean))], kids:new Set(kidsWith(n, 'CHIL').map(k => pointer(k.value)).filter(i => P.has(i)))}]));
  const birthFam = new Map();
  for (const n of indi) for (const f of kidsWith(n, 'FAMC')) { // both directions are used, some programs write only one
    const id = pointer(f.value), fam = families.get(id); if (!fam) continue; fam.kids.add(n.id);
    const other = /adop|fost|seal|step/i.test(word(f, 'PEDI') || '');
    if (!birthFam.has(n.id) || birthFam.get(n.id).other && !other) birthFam.set(n.id, {id, other});
  }
  for (const [id, {n, mates, kids}] of families) {
    const real = [...kids].filter(k => { if (!birthFam.has(k)) birthFam.set(k, {id}); const mine = birthFam.get(k).id === id; if (!mine) info.families++; return mine; }).map(k => P.get(k));
    for (const c of real) c.parents = mates.filter(m => m !== c).slice(0, 2).map(m => m.id);
    if (!mates.length) real.forEach((a, i) => real.slice(i + 1).forEach(b => out.links.push({id:uid(), type:'sibling', persons:[a.id, b.id]})));
    const two = mates.slice(0, 2).map(m => m.id), marr = kidsWith(n, 'MARR'), best = marr.find(x => word(x, 'DATE')) || marr[0];
    if (best && two.length) { const w = {id:uid(), persons:two, time:null, location:null, description:noteText(top, n, best), ...fact(best)}; out.weddings.push(w); pictures(n, 'weddings', w.id); pictures(best, 'weddings', w.id); }
    else { if (two.length === 2) out.links.push({id:uid(), type:'partner', persons:two}); if (two.length) pictures(n, 'persons', two[0]); }
    if (two.length) { for (const m of marr) if (m !== best && word(m, 'DATE')) event(m, 'Wedding', two); for (const e of n.kids) if (PAIR[e.tag] || e.tag === 'EVEN') event(e, PAIR[e.tag] || 'Event', two); }
  }
  dropLoops(out.persons);
  if (!out.persons.length) throw Error('This GEDCOM file contains no people.');
  return {data:out, media, info};
}
// Nobody can be their own ancestor: removes the parent link that closes a circle.
function dropLoops(persons) {
  const by = new Map(persons.map(p => [p.id, p])), state = new Map();
  for (const p of persons) { const stack = [[p, 0]]; if (state.has(p.id)) continue; state.set(p.id, 1);
    while (stack.length) { const top = stack.at(-1), [q, i] = top; if (i >= q.parents.length) { state.set(q.id, 2); stack.pop(); continue; }
      const r = by.get(q.parents[i]); if (!r || state.get(r.id) === 1) { q.parents.splice(i, 1); continue; }
      top[1]++; if (!state.has(r.id)) { state.set(r.id, 1); stack.push([r, 0]); } } }
}

/* ---------- adding to an existing timeline ---------- */
// People are the same when name and birth year agree, or name and GEDCOM number from an earlier import. Existing details are never overwritten.
function matchPeople(base, add) {
  const low = s => (s || '').toLowerCase().normalize('NFD').replace(/[^\p{L}]/gu, ''), year = p => p.birth?.time?.date?.slice(0, 4);
  const keys = p => p.firstName ? [...new Set([p.lastName, p.birthName].filter(Boolean).map(l => low(p.firstName) + '|' + low(l)))].flatMap(k => [year(p) && k + '|' + year(p), p.gedcomId && k + '|#' + p.gedcomId]).filter(Boolean) : [];
  const index = ps => { const m = new Map(); for (const p of ps) for (const k of keys(p)) m.set(k, m.has(k) && m.get(k) !== p ? null : p); return m; };
  const old = index(base.persons), fresh = index(add.persons), out = new Map(), used = new Set();
  for (const p of add.persons) for (const k of keys(p)) { const q = old.get(k); if (q && fresh.get(k) === p && !out.has(p.id) && !used.has(q.id)) { out.set(p.id, q.id); used.add(q.id); } }
  if (out.size * 2 >= add.persons.length) { // clearly the same file again: nameless people are found by their number too
    const plain = p => p.gedcomId + '|' + low(p.firstName) + '|' + low(p.lastName), left = new Map(base.persons.filter(q => q.gedcomId && !used.has(q.id)).map(q => [plain(q), q.id]));
    for (const p of add.persons) if (!out.has(p.id) && left.has(plain(p))) out.set(p.id, left.get(plain(p)));
  }
  return out;
}
function mergeDb(base, add, same) { // returns a new object, base stays as it is
  const out = JSON.parse(JSON.stringify(base)), id = i => same.get(i) || i, pair = r => [...r.persons].sort().join('|'), by = new Map(out.persons.map(p => [p.id, p]));
  add = JSON.parse(JSON.stringify(add));
  for (const p of add.persons) {
    p.parents = p.parents.map(id); const q = by.get(id(p.id));
    if (!q) { out.persons.push(p); by.set(p.id, p); continue; }
    for (const f of ['nickname','lastName','birthName','gedcomId','description']) q[f] ||= p[f];
    for (const f of ['birth','death']) if (p[f]) q[f] = {time:q[f]?.time || p[f].time, location:q[f]?.location || p[f].location};
    for (const i of p.parents) if (q.parents.length < 2 && !q.parents.includes(i)) q.parents.push(i);
  }
  for (const r of [...add.weddings, ...add.links, ...add.events]) r.persons = r.persons.map(id);
  const holder = new Map(), weds = new Map(out.weddings.map(w => [pair(w), w]));
  for (const w of add.weddings) { const old = weds.get(pair(w)); if (old) { old.time ||= w.time; old.location ||= w.location; old.description ||= w.description; holder.set(w.id, old.id); } else out.weddings.push(w); }
  const wed = new Set(out.weddings.map(pair)); out.links = out.links.filter(l => l.type !== 'partner' || !wed.has(pair(l)));
  const linked = new Set(out.links.map(l => l.type + pair(l)));
  for (const l of add.links) if (!linked.has(l.type + pair(l)) && !(l.type === 'partner' && wed.has(pair(l))) && !(l.type === 'sibling' && by.get(l.persons[0]).parents.some(i => by.get(l.persons[1]).parents.includes(i)))) out.links.push(l);
  const key = e => e.title + '|' + JSON.stringify(e.time) + '|' + pair(e), had = new Map(out.events.map(e => [key(e), e.id]));
  for (const e of add.events) if (had.has(key(e))) holder.set(e.id, had.get(key(e))); else out.events.push(e);
  dropLoops(out.persons);
  return {data:out, idOf:a => ({list:a.list, id:a.list === 'persons' ? id(a.id) : holder.get(a.id) || a.id})};
}
if (typeof module !== 'undefined') module.exports = {decodeGedcom, readGedcom, gedcomTime, matchPeople, mergeDb, dropLoops};
