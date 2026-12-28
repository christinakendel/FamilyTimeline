// Family tree layout: turns the people and links in db into card positions and lines. No drawing.
const CARD = {w:138, h:54, gap:22, couple:32};

function layoutTree() {
  const {w:W, h:H, gap:GAP, couple:CG} = CARD, P = db.persons, at = new Map(P.map(p => [p.id, p]));
  const pair = (a, b) => [a, b].sort().join('|');
  // couples: married, partners, or only known as parents of the same child
  const couples = new Map(), addCouple = (ids, o) => { if (ids.length === 2 && ids[0] !== ids[1] && !couples.has(pair(...ids))) couples.set(pair(...ids), {ids, ...o}); };
  for (const w of db.weddings) addCouple(w.persons, {kind:'wedding', wedding:w.id});
  for (const l of db.links) if (l.type === 'partner') addCouple(l.persons, {kind:'partner'});
  const families = new Map();
  for (const p of P) if (p.parents.length) {
    const ids = [...p.parents].sort(), k = ids.join('|');
    if (!families.has(k)) families.set(k, {parents:ids, kids:[]});
    families.get(k).kids.push(p.id); addCouple(ids, {kind:'parents'});
  }
  const sibs = db.links.filter(l => l.type === 'sibling').map(l => l.persons);
  const near = new Map(P.map(p => [p.id, []])), tie = (a, b, d) => { near.get(a).push([b, d]); near.get(b).push([a, -d]); };
  for (const c of couples.values()) tie(...c.ids, 0);
  for (const s of sibs) tie(...s, 0);
  for (const p of P) for (const q of p.parents) tie(q, p.id, 1);

  // connected groups and generations
  const gen = new Map(), groups = [];
  for (const p of P) if (!gen.has(p.id)) {
    const g = [p.id]; gen.set(p.id, 0);
    for (const id of g) for (const [q, d] of near.get(id)) if (!gen.has(q)) { gen.set(q, gen.get(id) + d); g.push(q); }
    for (let n = g.length, again = true; again && n--;) { // a child is always below its parents
      again = false;
      for (const id of g) for (const q of at.get(id).parents) if (gen.get(id) <= gen.get(q)) { gen.set(id, gen.get(q) + 1); again = true; }
    }
    const lo = Math.min(...g.map(id => gen.get(id))); for (const id of g) gen.set(id, gen.get(id) - lo);
    groups.push(g);
  }
  const x = new Map(), y = new Map(), lines = [];
  const birth = id => { const s = span(at.get(id).birth?.time); return s ? s[0] : 9999; };
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  let ox = 0, bottom = 0;

  for (const g of groups.filter(g => g.length > 1).sort((a, b) => b.length - a.length)) {
    const inG = new Set(g), fams = [...families.values()].filter(f => inG.has(f.kids[0])), pairs = [...couples.values()].filter(c => inG.has(c.ids[0]));
    // units: people standing directly next to each other as couples
    const unit = new Map(), pairsOf = new Map(g.map(i => [i, []])), famsOf = new Map(g.map(i => [i, []]));
    for (const c of pairs) for (const i of c.ids) pairsOf.get(i).push(c);
    for (const f of fams) for (const i of f.parents) famsOf.get(i).push(f);
    const beside = id => pairsOf.get(id).map(c => c.ids.find(i => i !== id)).filter(i => gen.get(i) === gen.get(id));
    const make = id => {
      const all = [id], seen = new Set(all); for (const i of all) for (const j of beside(i)) if (!seen.has(j)) { seen.add(j); all.push(j); }
      const u = {gen:gen.get(id), ids:[], x:0}, walk = i => { if (u.ids.includes(i)) return; u.ids.push(i); beside(i).forEach(walk); };
      walk(all.find(i => beside(i).length === 1) || id); for (const i of all) unit.set(i, u); return u;
    };
    for (const id of g) if (!unit.has(id)) make(id);
    const width = u => u.ids.length * W + (u.ids.length - 1) * CG, off = (u, id) => W / 2 + u.ids.indexOf(id) * (W + CG), X = id => unit.get(id).x + off(unit.get(id), id);
    const kidsOf = id => famsOf.get(id).flatMap(f => f.kids).sort((a, b) => birth(a) - birth(b));
    let rows = Array.from({length:Math.max(...g.map(id => gen.get(id))) + 1}, () => []);
    const put = u => { if (rows[u.gen].includes(u)) return; rows[u.gen].push(u); for (const id of u.ids) for (const k of kidsOf(id)) put(unit.get(k)); };
    const units = [...new Set(unit.values())];
    for (const u of units) u.fams = [...new Set(u.ids.flatMap(i => famsOf.get(i)))];
    units.filter(u => u.ids.every(id => !at.get(id).parents.length)).sort((a, b) => a.gen - b.gen).forEach(put); units.forEach(put);

    const wish = u => { // where parents above and children below would like this unit to be
      let s = 0, n = 0; const add = (v, k) => { s += v * k; n += k; };
      for (const id of u.ids) { const ps = at.get(id).parents; if (ps.length) add(mean(ps.map(X)) - off(u, id), 1); }
      for (const f of u.fams) { const k = f.kids.map(X), mine = f.parents.filter(i => u.ids.includes(i)); add((Math.min(...k) + Math.max(...k)) / 2 - mean(mine.map(i => off(u, i))), 1.5); }
      return n ? s / n : u.x;
    };
    const place = row => { // closest positions to the wishes without overlap, keeping the order
      let c = 0; const blocks = [];
      for (const u of row) { u.c = c; c += width(u) + GAP; blocks.push({s:wish(u) - u.c, n:1, us:[u]});
        while (blocks.length > 1 && blocks.at(-2).s / blocks.at(-2).n > blocks.at(-1).s / blocks.at(-1).n) { const b = blocks.pop(), a = blocks.at(-1); a.s += b.s; a.n += b.n; a.us.push(...b.us); } }
      for (const b of blocks) for (const u of b.us) u.x = b.s / b.n + u.c;
    };
    const settle = n => { while (n--) { rows.forEach(place); [...rows].reverse().forEach(place); } };
    const cost = () => {
      const by = rows.map(() => []); let v = 0; // per generation: from, to
      for (const f of fams) { const m = mean(f.parents.map(X)), r = by[Math.max(...f.parents.map(i => gen.get(i)))]; for (const k of f.kids) { r.push(m, X(k)); v += Math.abs(m - X(k)) / 500; } }
      for (const r of by) for (let i = 2; i < r.length; i += 2) for (let j = 0; j < i; j += 2) if ((r[i] - r[j]) * (r[i + 1] - r[j + 1]) < -1) v += 10;
      for (const f of fams) for (const i of f.kids) for (const j of f.kids) if (birth(i) < birth(j) && X(i) > X(j)) v += 1; // siblings by age
      return v;
    };
    for (const row of rows) { let c = 0; for (const u of row) { u.x = c; c += width(u) + GAP; } }
    settle(8); let best = null;
    const keep = () => { const v = cost(); if (!best || v < best.v - .01) best = {v, rows:rows.map(r => r.map(u => [u, [...u.ids], u.x]))}; };
    keep();
    for (let t = 0; t < (g.length > 1500 ? 2 : g.length > 600 ? 5 : 10) && g.length > 2; t++) {
      for (const row of rows) {
        for (const u of row) { const [a, b] = [u.ids[0], u.ids.at(-1)].map(i => at.get(i).parents); if (a.length && b.length && mean(a.map(X)) > mean(b.map(X)) + 1) u.ids.reverse(); u.k = wish(u) + width(u) / 2; }
        row.sort((a, b) => a.k - b.k); place(row);
      }
      settle(4); keep();
    }
    rows = best.rows.map(r => r.map(([u, ids, ux]) => { u.ids = ids; u.x = ux; return u; })); settle(20);

    // lines from parents to children, each family on its own height so they stay apart
    const shift = ox - Math.min(...units.map(u => u.x)); for (const u of units) u.x += shift;
    const adjacent = (a, b) => unit.get(a) === unit.get(b) && Math.abs(unit.get(a).ids.indexOf(a) - unit.get(b).ids.indexOf(b)) === 1;
    const gaps = rows.map(() => []);
    for (const f of fams) {
      f.join = f.parents.length === 1 || adjacent(...f.parents); f.from = f.join ? [mean(f.parents.map(X))] : f.parents.map(X);
      const all = [...f.from, ...f.kids.map(X)]; f.a = Math.min(...all); f.b = Math.max(...all); f.gen = Math.max(...f.parents.map(i => gen.get(i)));
      gaps[f.gen].push(f);
    }
    let top = 0; const rowY = [];
    rows.forEach((r, i) => {
      rowY[i] = top; const ends = [];
      for (const f of gaps[i].sort((a, b) => a.a - b.a)) { let n = ends.findIndex(e => e < f.a - 10); if (n < 0) n = ends.length; ends[n] = f.b; f.lane = n; }
      top += H + 52 + Math.max(0, ends.length - 1) * 11;
    });
    for (const id of g) { x.set(id, X(id)); y.set(id, rowY[gen.get(id)]); }
    for (const f of fams) {
      const by = rowY[f.gen] + H + 24 + f.lane * 11;
      let d = `M${f.a} ${by}H${f.b}`;
      f.from.forEach((v, i) => { d += `M${v} ${f.join && f.parents.length > 1 ? rowY[f.gen] + H / 2 : rowY[gen.get(f.parents[i])] + H}V${by}`; });
      for (const k of f.kids) d += `M${X(k)} ${by}V${rowY[gen.get(k)]}`;
      lines.push({d, kind:'family'});
    }
    for (const c of pairs) {
      const [a, b] = [...c.ids].sort((i, j) => X(i) - X(j)), ya = y.get(a), yb = y.get(b), near = adjacent(a, b);
      if (near) lines.push({d:`M${X(a) + W / 2} ${ya + H / 2}H${X(b) - W / 2}`, kind:c.kind, wedding:c.wedding, x:(X(a) + X(b)) / 2, y:ya + H / 2});
      else { const t = Math.min(ya, yb) - 12; lines.push({d:`M${X(a) + 24} ${ya}V${t}H${X(b) - 24}V${yb}`, kind:c.kind, wedding:c.wedding, x:(X(a) + X(b)) / 2, y:t}); }
    }
    for (const [a, b] of sibs) if (inG.has(a)) lines.push({d:`M${X(a) - 30} ${y.get(a)}V${Math.min(y.get(a), y.get(b)) - 12}H${X(b) - 30}V${y.get(b)}`, kind:'sibling'});
    ox = Math.max(...units.map(u => u.x + width(u))) + 70; bottom = Math.max(bottom, rowY.at(-1) + H);
  }
  // people without any link wait in a block below
  const loose = groups.filter(g => g.length === 1).map(g => g[0]), linked = ox > 0, cols = Math.max(3, Math.floor((ox - 70 + GAP) / (W + GAP)));
  const looseY = linked ? bottom + 84 : 0;
  loose.forEach((id, i) => { x.set(id, W / 2 + i % cols * (W + GAP)); y.set(id, looseY + Math.floor(i / cols) * (H + 16)); });
  const cards = P.map(p => ({p, x:x.get(p.id), y:y.get(p.id)}));
  return {cards, lines, looseY:loose.length && linked ? looseY : null,
    w:Math.max(W, ...cards.map(c => c.x + W / 2)), h:Math.max(H, ...cards.map(c => c.y + H))};
}
if (typeof module !== 'undefined') module.exports = {layoutTree, CARD};
