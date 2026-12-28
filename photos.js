// Photo files: kept in IndexedDB on the device, and packed into or read from a ZIP. No drawing.
const Photos = (() => {
  const urls = new Map(), memory = new Map(); // urls: small preview per photo id
  let base = null, blocked = false;
  const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  async function store(mode) {
    if (!base) { const r = indexedDB.open('family-timeline-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos'); base = await wait(r); }
    return base.transaction('photos', mode).objectStore('photos');
  }
  const remember = (id, thumb) => { if (urls.has(id)) URL.revokeObjectURL(urls.get(id)); urls.set(id, URL.createObjectURL(thumb)); };
  async function shrink(bmp, side, q) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('image')), 'image/jpeg', q));
  }
  async function put(id, file, asIs) { // asIs keeps an imported picture unchanged; new ones are reduced to 2400 px
    const bmp = await createImageBitmap(file), thumb = await shrink(bmp, 360, .8), full = asIs ? file : await shrink(bmp, 2400, .87); bmp.close();
    try {
      const s = await store('readwrite'), t = s.transaction; s.put({full, thumb}, id);
      await new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error); });
    } catch (e) { if (e?.name === 'QuotaExceededError') throw e; blocked = true; memory.set(id, {full, thumb}); }
    remember(id, thumb);
  }
  const smaller = async (blob, side) => { const bmp = await createImageBitmap(blob); try { if (Math.max(bmp.width, bmp.height) <= side) return blob; const b = await shrink(bmp, side, .8); return b.size < blob.size ? b : blob; } finally { bmp.close(); } };
  async function full(id) { if (memory.has(id)) return memory.get(id).full; try { return (await wait((await store('readonly')).get(id)))?.full; } catch {} }
  async function load(keep) { // previews at start; keep: ids still in use, or null to delete nothing
    try {
      const s = await store('readwrite');
      await new Promise((ok, no) => { const r = s.openCursor(); r.onerror = () => no(r.error); r.onsuccess = () => { const c = r.result; if (!c) return ok(); if (keep && !keep.has(c.key)) c.delete(); else remember(c.key, c.value.thumb); c.continue(); }; });
    } catch { blocked = true; }
  }

  /* ---------- ZIP, stored without compression because JPEG is already compressed ---------- */
  const TABLE = Uint32Array.from({length:256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  async function zip(files) { // [{name, blob}]
    const out = [], dir = []; let at = 0;
    for (const {name, blob} of files) {
      const n = new TextEncoder().encode(name), sum = crc(new Uint8Array(await blob.arrayBuffer()));
      const head = (sig, central) => { const b = new Uint8Array((central ? 46 : 30) + n.length), v = new DataView(b.buffer); let p = 0; const w2 = x => { v.setUint16(p, x, true); p += 2; }, w4 = x => { v.setUint32(p, x, true); p += 4; };
        w4(sig); if (central) w2(20); w2(20); w2(0x800); w2(0); w2(0); w2(0x21); w4(sum); w4(blob.size); w4(blob.size); w2(n.length); w2(0); if (central) { w2(0); w2(0); w2(0); w4(0); w4(at); } b.set(n, p); return b; };
      const h = head(0x04034b50); dir.push(head(0x02014b50, true)); out.push(h, blob); at += h.length + blob.size;
    }
    const size = dir.reduce((s, d) => s + d.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, dir.length, true); e.setUint16(10, dir.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
    return new Blob([...out, ...dir, e.buffer], {type:'application/zip'});
  }
  async function unzip(file) { // Map of name to a function that returns the content
    const tail = Math.max(0, file.size - 65557), t = new DataView(await file.slice(tail).arrayBuffer()); let i = t.byteLength - 22;
    while (i >= 0 && t.getUint32(i, true) !== 0x06054b50) i--;
    if (i < 0) throw Error('This is not a readable ZIP file.');
    const count = t.getUint16(i + 10, true), from = t.getUint32(i + 16, true), d = new DataView(await file.slice(from, from + t.getUint32(i + 12, true)).arrayBuffer()), out = new Map();
    for (let p = 0, k = 0; k < count && p + 46 <= d.byteLength; k++) {
      const how = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), n = d.getUint16(p + 28, true), start = d.getUint32(p + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, n));
      out.set(name, async () => {
        const h = new DataView(await file.slice(start, start + 30).arrayBuffer()), a = start + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = file.slice(a, a + size);
        if (how === 0) return body; if (how === 8) return new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        throw Error('The ZIP uses an unknown compression.');
      });
      p += 46 + n + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return out;
  }
  return {urls, put, smaller, full, load, zip, unzip, isBlocked:() => blocked};
})();
