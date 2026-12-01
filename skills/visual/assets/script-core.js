(() => {
  const D = JSON.parse(document.getElementById('visual-data').textContent) || {};
  const Q = new URLSearchParams(location.hash.slice(1));
  if (Q.get('theme')) document.documentElement.dataset.theme = Q.get('theme');
  if (Q.get('shot') || Q.get('check')) window.__instant = true;
  const errors = []; addEventListener('error', e => errors.push(String(e.message || e)));
  const app = document.getElementById('app');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const md = s => String(s ?? '').trim().split(/\n{2,}/).map(b => /^\s*[-*] /.test(b)
      ? '<ul>' + b.split(/\n/).map(l => '<li>' + inline(l.replace(/^\s*[-*] /, '')) + '</li>').join('') + '</ul>'
      : '<p>' + inline(b).replace(/\n/g, '<br>') + '</p>').join('');
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  /* ================= diagram engine (shared by document diagrams and the map) =================
     Style adapted from tt-a1i/archify (MIT): semantic palette, opaque mask under a translucent
     fill, per-kind sigils, grid canvas, orthogonal rounded routes, arrow markers. */
  const KIND = {
    frontend: ['cyan', 'Client / UI'], backend: ['green', 'Service / API'], database: ['violet', 'Data store'],
    cloud: ['amber', 'Infra / Cloud'], security: ['rose', 'Auth / Security'], queue: ['orange', 'Queue / Event'],
    external: ['slate', 'External'], file: ['slate', 'File / Doc'], ai: ['fuchsia', 'Agent / AI'],
    // map-mode kinds (skill / architecture maps)
    'm-public': ['k-public', 'Public skill', 'you run it'], 'm-lane': ['k-lane', 'Board lane', 'the board starts it'],
    'm-ext': ['k-ext', 'External skill', 'from another pack'], 'm-verb': ['k-verb', 'Impeccable verb', 'a design command'],
    'm-script': ['k-script', 'Script', 'code a skill runs'], 'm-hook': ['k-hook', 'Hook / guard', 'fires on its own'],
    'm-board': ['k-board', 'State', 'board, config, ledgers'],
    'm-step': ['k-public', 'Process step', 'open for implementation details'],
  };
  const MAPK = { public: 'm-public', lane: 'm-lane', script: 'm-script', external: 'm-ext', 'skill-dep': 'm-ext', dep: 'm-ext', verb: 'm-verb', step: 'm-step', hook: 'm-hook', guard: 'm-hook', board: 'm-board', state: 'm-board' };
  const ALIAS = { client: 'frontend', ui: 'frontend', web: 'frontend', page: 'frontend', browser: 'frontend', app: 'frontend',
    api: 'backend', service: 'backend', server: 'backend', function: 'backend', endpoint: 'backend', route: 'backend', script: 'backend', cli: 'backend', worker: 'backend', module: 'backend',
    db: 'database', store: 'database', storage: 'database', cache: 'database', table: 'database', data: 'database',
    infra: 'cloud', cdn: 'cloud', deploy: 'cloud', host: 'cloud', ci: 'cloud',
    auth: 'security', secret: 'security', policy: 'security', guard: 'security', hook: 'security',
    bus: 'queue', event: 'queue', stream: 'queue', webhook: 'queue', cron: 'queue', job: 'queue',
    user: 'external', human: 'external', thirdparty: 'external', vendor: 'external',
    doc: 'file', config: 'file', skill: 'file', md: 'file', template: 'file', output: 'file',
    agent: 'ai', llm: 'ai', model: 'ai' };
  const kindOf = (k, map) => { k = String(k || '').toLowerCase(); if (map && MAPK[k]) return MAPK[k]; return KIND[k] ? k : (ALIAS[k] || (map ? 'm-script' : 'backend')); };
  const SIGIL = {
    frontend: '<rect x="2" y="3" width="12" height="8.5" rx="1.2"/><path d="M5.5 14h5M8 11.5V14"/>',
    backend: '<rect x="2.5" y="2.5" width="11" height="4.5" rx="1"/><rect x="2.5" y="9" width="11" height="4.5" rx="1"/><path d="M5 4.75h.01M5 11.25h.01"/>',
    database: '<ellipse cx="8" cy="4" rx="5" ry="2"/><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2"/>',
    cloud: '<path d="M4.3 12.5h7.3a2.4 2.4 0 0 0 .2-4.8 4 4 0 0 0-7.5-1.3A3.1 3.1 0 0 0 4.3 12.5Z"/>',
    security: '<path d="M8 2.2 13 4v3.5c0 3.1-1.8 5.4-5 6.5-3.2-1.1-5-3.4-5-6.5V4Z"/><path d="m5.8 8 1.5 1.5 3-3"/>',
    queue: '<path d="M2 5h8M2 8h11M2 11h8"/><path d="m11 3.5 2 1.5-2 1.5M11 9.5l2 1.5-2 1.5"/>',
    external: '<rect x="2.5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M8 2.5h5.5V8M13.5 2.5 7.5 8.5"/>',
    file: '<path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3M6 8.5h4M6 11h4"/>',
    ai: '<path d="M8 2l1.4 4.6L14 8l-4.6 1.4L8 14l-1.4-4.6L2 8l4.6-1.4z"/>',
    'm-public': '<rect x="1.8" y="2.5" width="12.4" height="11" rx="1.8"/><path d="m4.6 6.3 2 1.8-2 1.8M8.4 10.4h3"/>',
    'm-lane': '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M2 6.2h12M2 9.8h12"/><path d="m9.5 3.4 1.2.95-1.2.95"/>',
    'm-script': '<path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3"/><path d="m7 8.3-1.5 1.6L7 11.5M9 8.3l1.5 1.6L9 11.5"/>',
    'm-ext': '<path d="M6.6 9.4 9.4 6.6"/><path d="m7.2 4.6 1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M8.8 11.4l-1 1a2.5 2.5 0 0 1-3.5-3.5l1-1"/>',
    'm-hook': '<path d="M8 2.2 13 4v3.5c0 3.1-1.8 5.4-5 6.5-3.2-1.1-5-3.4-5-6.5V4Z"/><path d="m5.8 8 1.5 1.5 3-3"/>',
    'm-verb': '<path d="M3 13 9.5 6.5M8 3l.7 1.6L10.3 5.3 8.7 6 8 7.6 7.3 6 5.7 5.3 7.3 4.6zM12 8.5l.45 1.05L13.5 10l-1.05.45L12 11.5l-.45-1.05L10.5 10l1.05-.45z"/>',
    'm-step': '<path d="M2 8h11M9 4l4 4-4 4"/>',
    'm-board': '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6 2.5v11M10 2.5v11"/><path d="M3.4 5.2h1.2M7.4 5.2h1.2M7.4 7.6h1.2M11.4 5.2h1.2"/>',
  };
  const CHG = { added: ['green', 'NEW'], new: ['green', 'NEW'], modified: ['amber', 'CHANGED'], changed: ['amber', 'CHANGED'], removed: ['rose', 'REMOVED'], planned: ['cyan', 'PLANNED'] };
  const NW = 168, CG0 = 84, RG0 = 44;
  const textW = (s, px) => String(s ?? '').length * px * 0.6;   // node text is monospace, so this is exact
  function fit(s, px, max) { s = String(s ?? ''); if (textW(s, px) <= max) return s; const n = Math.floor(max / (px * 0.6)) - 1; return s.slice(0, Math.max(n, 3)) + '…'; }
  function roundPath(pts, r = 9) {
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
      const l1 = Math.hypot(x - px, y - py), l2 = Math.hypot(nx - x, ny - y), rr = Math.min(r, l1 / 2, l2 / 2);
      if (rr < 1) { d += ` L ${x} ${y}`; continue; }
      const ax = x - (x - px) / l1 * rr, ay = y - (y - py) / l1 * rr, bx = x + (nx - x) / l2 * rr, by = y + (ny - y) / l2 * rr;
      d += ` L ${ax} ${ay} Q ${x} ${y} ${bx} ${by}`;
    }
    const last = pts[pts.length - 1]; return d + ` L ${last[0]} ${last[1]}`;
  }
  const hit = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

  /* Layered auto-layout for views that carry no col/row: longest-path layers (cycles broken by DFS),
     barycentre ordering sweeps, integer rows so row gaps stay free as routing channels. */
  /* A view about one node: the node sits in the middle, callers to its left, callees to its right,
     each further ring one column out on the side its neighbours are on. */
  function hubLayout(ids, edges, hub) {
    const set = new Set(ids), es = edges.filter(e => set.has(e.from) && set.has(e.to) && e.from !== e.to);
    const nb = {}; ids.forEach(i => { nb[i] = new Set(); }); es.forEach(e => { nb[e.from].add(e.to); nb[e.to].add(e.from); });
    if (!nb[hub] || !nb[hub].size) return null;
    const dist = { [hub]: 0 }, q = [hub];
    while (q.length) { const u = q.shift(); nb[u].forEach(v => { if (dist[v] == null) { dist[v] = dist[u] + 1; q.push(v); } }); }
    const ring = [...nb[hub]], callers = ring.filter(i => es.some(e => e.from === i && e.to === hub) && !es.some(e => e.from === hub && e.to === i));
    const callees = ring.filter(i => !callers.includes(i));
    const side = { [hub]: 0 }, capCol = 7;
    callers.forEach(i => { side[i] = -1; });
    const leaves = callees.filter(i => [...nb[i]].every(v => v === hub || dist[v] === 1)).reverse();
    const deep = callees.filter(i => !leaves.includes(i));
    let right = [...deep, ...leaves.slice().reverse()];
    let left = callers.length;
    while (right.length > capCol && left < right.length - 1) { const mv = leaves.find(i => right.includes(i)) || right[right.length - 1]; right = right.filter(i => i !== mv); side[mv] = -1; left++; }
    right.forEach(i => { side[i] = 1; });
    ids.filter(i => dist[i] > 1).sort((a, b) => dist[a] - dist[b]).forEach(i => {
      const s = [...nb[i]].filter(v => side[v] != null && dist[v] < dist[i]).reduce((a, v) => a + Math.sign(side[v]), 0);
      side[i] = (s < 0 ? -1 : 1) * dist[i];
    });
    ids.filter(i => dist[i] === 1).forEach(i => { side[i] = Math.sign(side[i]) || 1; });
    const cols = {}; ids.filter(i => side[i] != null).forEach(i => (cols[side[i]] ||= []).push(i));
    const keys = Object.keys(cols).map(Number).sort((a, b) => Math.abs(a) - Math.abs(b));
    const rowOf = {}; rowOf[hub] = 0;
    keys.forEach(c => { // order by the rows of inner neighbours (barycentre)
      const inner = cols[c].map(i => { const ps = [...nb[i]].filter(v => rowOf[v] != null); return [i, ps.length ? ps.reduce((a, v) => a + rowOf[v], 0) / ps.length : 0]; });
      inner.sort((a, b) => a[1] - b[1]);
      inner.forEach(([i], k) => { rowOf[i] = k - (inner.length - 1) / 2; });
    });
    const pos = {}, minC = Math.min(...keys);
    let maxR = 0; keys.forEach(c => { maxR = Math.max(maxR, cols[c].length); });
    keys.forEach(c => cols[c].forEach(i => { pos[i] = [c - minC, Math.round(rowOf[i] + (maxR - 1) / 2)]; }));
    // resolve rounding collisions inside a column
    keys.forEach(c => { const used = new Set(); cols[c].sort((a, b) => pos[a][1] - pos[b][1]).forEach(i => { while (used.has(pos[i][1])) pos[i][1]++; used.add(pos[i][1]); }); });
    const loose = ids.filter(i => side[i] == null);
    if (loose.length) { const base = Math.max(...Object.values(pos).map(p => p[1])) + 1, per = Math.max(2, keys.length);
      loose.forEach((i, j) => { pos[i] = [j % per, base + Math.floor(j / per)]; }); }
    return pos;
  }

  function autoLayout(ids, edges, hub) {
    if (hub) { const hp = hubLayout(ids, edges, hub); if (hp) return hp; }
    ids = [...ids];
    const out = {}, inn = {}; ids.forEach(i => { out[i] = []; inn[i] = []; });
    const es = edges.filter(e => out[e.from] && out[e.to] && e.from !== e.to);
    const state = {}, back = new Set();
    const dfs = u => { state[u] = 1; es.filter(e => e.from === u).forEach(e => { if (state[e.to] === 1) back.add(e); else if (!state[e.to]) dfs(e.to); }); state[u] = 2; };
    const roots = ids.filter(i => !es.some(e => e.to === i));
    [hub, ...roots, ...ids].filter(i => i && out[i]).forEach(i => { if (!state[i]) dfs(i); });
    es.filter(e => !back.has(e)).forEach(e => { out[e.from].push(e.to); inn[e.to].push(e.from); });
    const layer = {}, linked = ids.filter(i => out[i].length || inn[i].length);
    const lay = (i, seen = new Set()) => { if (layer[i] != null) return layer[i]; if (seen.has(i)) return 0; seen.add(i);
      return (layer[i] = inn[i].length ? Math.max(...inn[i].map(p => lay(p, seen) + 1)) : 0); };
    if (hub && out[hub] && out[hub].length) { // a view about one node: it leads, its direct callees form the first ring
      layer[hub] = 0; out[hub].forEach(c => { layer[c] = 1; });
      inn[hub].forEach(p => { if (layer[p] == null) layer[p] = 1; });
      const lay2 = (i, seen = new Set()) => { if (layer[i] != null) return layer[i]; if (seen.has(i)) return 2; seen.add(i);
        const ps = inn[i].map(p => lay2(p, seen) + 1); return (layer[i] = Math.max(2, ...ps)); };
      linked.forEach(i => lay2(i));
    }
    linked.forEach(i => lay(i));
    // pull sinks right next to their callers instead of leaving them at layer 0
    if (!hub) linked.forEach(i => { if (!inn[i].length && out[i].length) layer[i] = Math.max(0, Math.min(...out[i].map(c => layer[c])) - 1); });
    const loose = ids.filter(i => !out[i].length && !inn[i].length);
    let maxL = linked.length ? Math.max(...linked.map(i => layer[i])) : -1;
    const below = loose.length && linked.length && (maxL + 2) * 290 > 1.5 * 114 * Math.max(1, ...Object.values(linked.reduce((a, i) => { a[layer[i]] = (a[layer[i]] || 0) + 1; return a; }, {})));
    if (below) ids = ids.filter(i => !loose.includes(i));
    if (loose.length && !below) { // isolated nodes: a compact block of extra columns
      const per = Math.max(3, Math.ceil(Math.sqrt(loose.length * 1.6)));
      loose.forEach((i, j) => { layer[i] = maxL + 1 + Math.floor(j / per); });
      maxL = Math.max(...ids.map(i => layer[i]));
    }
    const cols = Array.from({ length: maxL + 1 }, () => []);
    ids.forEach(i => cols[layer[i]].push(i));
    // split very tall columns so the map stays landscape
    const cap = Math.max(5, Math.ceil(Math.sqrt(ids.length) * 1.4));
    const pos = {};
    for (let sweep = 0; sweep < 6; sweep++) {
      cols.forEach((col, c) => {
        const ref = sweep % 2 ? cols[c + 1] : cols[c - 1]; if (!ref) return;
        const idx = Object.fromEntries(ref.map((n, k) => [n, k]));
        const bc = n => { const nb = (sweep % 2 ? out[n] : inn[n]).filter(x => idx[x] != null); return nb.length ? nb.reduce((a, x) => a + idx[x], 0) / nb.length : null; };
        const keyed = col.map((n, k) => [n, bc(n) ?? k]);
        keyed.sort((a, b) => a[1] - b[1]); cols[c] = keyed.map(x => x[0]);
      });
    }
    let cx = 0; const tallest = Math.min(cap, Math.max(...cols.map(c => c.length)));
    cols.forEach(col => {
      const chunks = []; for (let k = 0; k < col.length; k += cap) chunks.push(col.slice(k, k + cap));
      chunks.forEach(ch => { const off = Math.floor((tallest - ch.length) / 2); ch.forEach((n, r) => { pos[n] = [cx, r + off]; }); cx++; });
    });
    if (below) { // a wide graph keeps its loose nodes in a tidy row underneath
      const per = Math.max(2, cx), base = Math.max(...Object.values(pos).map(p => p[1])) + 1;
      loose.forEach((n, j) => { pos[n] = [j % per + Math.max(0, Math.floor((per - Math.min(per, loose.length)) / 2)), base + Math.floor(j / per)]; });
    }
    return pos;
  }

  /* wire kinds on maps: colour says what the line means; state reads/writes stay light */
  const WIRES = [['calls', 'calls', 'runs or invokes it'], ['feeds', 'feeds', 'hands work on'], ['triggers', 'triggers', 'suggests, offers, fires'], ['state', 'state', 'reads or writes a file, board, config'], ['guard', 'guard', 'a hook steps in']];
  const mapTab = n => n.k === 'm-public' ? 'PUBLIC' : n.k === 'm-ext' ? 'EXTERNAL' : n.k === 'm-lane' ? 'LANE' : '';
  const mapNodeW = n => {
    const px = n.emphasis ? 15 : 13;
    const sub = n.sub || n.sublabel || '';
    return Math.min(n.emphasis ? 205 : 240, Math.max(n.emphasis ? 146 : 138,
      Math.ceil(textW(n.label, px) + 38), Math.min(205, Math.ceil(textW(sub, 10) + 24))));
  };
