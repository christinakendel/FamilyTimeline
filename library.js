// The library: every JSON, ZIP or GEDCOM file in the folder "library". No drawing.
// A web host does not list a folder's files, so GitHub is asked for the list. library/index.json adds titles and serves other hosts.
const Library = (() => {
  const known = f => typeof f === 'string' && /^[^\/\\]+\.(json|zip|ged|gdz)$/i.test(f) && f.toLowerCase() !== 'index.json';
  const get = async url => { const r = await fetch(url, {cache:'no-cache'}); if (!r.ok) throw Error(r.status); return r.json(); };
  function folders() { // where the files are on GitHub, judging by the address of the page
    const user = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i)?.[1]; if (!user) return [];
    const p = location.pathname.replace(/[^\/]*$/, '').split('/').filter(Boolean), at = (repo, path) => ['', 'docs/'].map(d => `https://api.github.com/repos/${user}/${repo}/contents/${d}${path.concat('library').join('/')}`);
    return [...p.length ? at(p[0], p.slice(1)) : [], ...at(user + '.github.io', p)];
  }
  async function fromGithub() { for (const url of folders()) { try { const l = await get(url); if (Array.isArray(l)) return l.filter(f => f.type === 'file' && known(f.name)).map(f => ({file:f.name, size:f.size})); } catch (e) { if (e.message !== '404') return null; } } return null; }
  async function fromIndex() { try { const l = await get('library/index.json'); return (Array.isArray(l) ? l : []).map(f => typeof f === 'string' ? {file:f} : f || {}).filter(f => known(f.file)); } catch { return null; } }
  async function list() { // null: nothing could be reached
    const [a, b] = await Promise.all([fromGithub(), fromIndex()]); if (!a && !b) return null;
    const extra = new Map((b || []).map(f => [f.file, f])), text = v => typeof v === 'string' ? v : '';
    return (a || b).map(f => { const x = extra.get(f.file) || {}; return {file:f.file, size:f.size, title:text(x.title) || f.file.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(), description:text(x.description)}; }).sort((x, y) => x.title.localeCompare(y.title));
  }
  async function load(file) { const r = await fetch('library/' + encodeURIComponent(file), {cache:'no-cache'}); if (!r.ok) throw Error(r.status); return new File([await r.blob()], file); }
  return {list, load};
})();
