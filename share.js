// Share links: a project ZIP is encrypted on the device, the key travels only in the part of the link after "#".
// Browsers never send that part to a server, so the host sees an unreadable file. No drawing.
const Share = (() => {
  const MAGIC = new TextEncoder().encode('FTL1'), EXT = '.family'; // file: "FTL1", 12 random bytes, AES-256-GCM data
  const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const newKey = () => b64(crypto.getRandomValues(new Uint8Array(32)));
  const goodKey = k => /^[A-Za-z0-9_-]{43}$/.test(k), goodName = n => /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(n);
  const load = k => crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, ['encrypt', 'decrypt']);
  async function seal(blob, key) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), data = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:MAGIC}, await load(key), await blob.arrayBuffer());
    return new Blob([MAGIC, iv, data], {type:'application/octet-stream'});
  }
  async function open(bytes, key) { // throws when the key is wrong or the file was changed
    if (bytes.length < 32 || MAGIC.some((v, i) => bytes[i] !== v)) throw Error('format');
    return new Blob([await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.subarray(4, 16), additionalData:MAGIC}, await load(key), bytes.subarray(16))]);
  }
  const digest = async bytes => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  const fileOf = name => name + EXT, link = (name, key) => new URL('./', location.href).href + '?open=' + encodeURIComponent(name) + '#' + key;
  return {newKey, goodKey, goodName, seal, open, digest, fileOf, link, ready:() => !!globalThis.crypto?.subtle};
})();
