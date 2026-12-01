  function renderMap() {
    document.body.classList.add('map-mode');
    const views = (D.views || []).filter(v => v && v.id);
    const nodes = [...(D.nodes || []), ...views.flatMap(v => v.nodes || [])];
    const N = Object.fromEntries(nodes.map(n => [n.id, n]));
    const V = Object.fromEntries(views.map(v => [v.id, v]));
    const viewOfParent = p => V[p] ? p : (views.find(v => v.id === p || v.node === p) || {}).id; // parent may name a node
    views.forEach(v => { if (v.parent) v.parent = viewOfParent(v.parent) || null; });
    const rootId = (D.root && V[D.root]) ? D.root : (views.find(v => !v.parent) || views[0] || {}).id;
    const nodeIn = (nid, vid = cur) => ({ ...(N[nid] || {}), ...((V[vid] || {}).nodeOverrides || {})[nid] });
    const childOf = (nid, vid = cur) => { const n = nodeIn(nid, vid); const o = n.view || n.opensView; return o && V[o] ? o : V[nid] ? nid : (views.find(v => v.node === nid) || {}).id; };
    const subjectOf = v => v.node || (N[v.id] ? v.id : null);
    const viewsWith = nid => views.filter(v => (v.nodeIds || []).includes(nid));
    const kidsOf = id => views.filter(x => (x.parent || null) === id);
    const chain = vid => { const out = []; let c = V[vid]; const seen = new Set(); while (c && !seen.has(c.id)) { seen.add(c.id); out.unshift(c.id); c = V[c.parent]; } return out; };
    const viewEdges = v => {
      const ids = new Set(v.nodeIds || []);
      const list = Array.isArray(v.edges) ? v.edges : (D.edges || []).filter(e => ids.has(e.from) && ids.has(e.to));
      return list.map(e => typeof e === 'string' ? (D.edges || []).find(x => x.id === e) : e).filter(e => e && ids.has(e.from) && ids.has(e.to));
    };
    const shortT = t => String(t || '').split(' · ')[0];
    const root = D.meta && D.meta.root ? D.meta.root.replace(/\/$/, '') : '';
    const base = D.sourcesBase ? String(D.sourcesBase).replace(/\/$/, '') + '/' : '';
    const srcPath = p => p.replace(/:\d+(-\d+)?$/, '');
    // meta.root is the repo root relative to this page (older pages: absolute). `~/…` sources live
    // outside the repo, so they get no link.
    // meta.sourceBase (render --source-base): in-pack sources were rewritten to URLs under it and
    // show as their pack-relative path; any other relative source gets no link on a published page.
    const sb = D.meta && D.meta.sourceBase ? String(D.meta.sourceBase) : '';
    const srcLabel = p => sb && p.startsWith(sb) ? decodeURI(p.slice(sb.length)).replace(/#L(\d+)(?:-L(\d+))?$/, (_, a, b) => ':' + a + (b ? '-' + b : '')) : p;
    const srcHref = p => /^https?:/.test(p) ? p
      : p.startsWith('~') || sb ? ''
      : p.startsWith('/') ? 'file://' + encodeURI(srcPath(p))
      : root.startsWith('/') ? 'file://' + encodeURI(root + '/' + base + srcPath(p))
      : encodeURI((root ? root + '/' : '') + base + srcPath(p));
    const srcList = n => (Array.isArray(n.source) ? n.source : n.source ? [n.source] : []);
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    const modK = mac ? '⌘K' : 'Ctrl K';
    const touch = matchMedia('(hover: none)').matches;
    const HINT = touch ? '<span>pinch = zoom</span><span>drag = move</span><span>tap = details</span>'
      : `<span>scroll = zoom</span><span>drag = move</span><span>double-click ⤢ = open</span><span>${modK} = search</span><span>? = keys</span>`;
    const ghost = [[10, 26, 22], [40, 18, 24], [40, 46, 24], [10, 60, 22], [70, 32, 20], [70, 70, 20]].map(([l, t, w]) => `<span style="left:${l}%;top:${t}%;width:${w}%"></span>`).join('');

    const app = document.getElementById('app'); app.className = 'mapapp';
    document.querySelector('.bar').remove();
    app.innerHTML = `
      <header class="mbar">
        <button class="ibtn" id="m-outline" title="Views (O)" aria-label="Toggle the views list" aria-expanded="false">☰</button>
        <span class="mbrand"><i></i><span>${esc(D.title || 'Map')}</span></span>
        <nav class="crumbs" id="m-crumbs" aria-label="Breadcrumb"></nav>
        <button class="findbtn" id="m-find" type="button" aria-label="Search nodes and views (${modK})"><span aria-hidden="true">⌕</span><span class="ft">Find a node or view…</span><span class="kbd">${modK}</span></button>
        <button class="ibtn" id="m-theme" title="Light / dark" aria-label="Toggle theme">◐</button>
        <div class="menu"><button class="pbtn" id="m-export" aria-haspopup="true" aria-expanded="false">Export ▾</button>
          <div class="menu-pop" id="m-export-pop" hidden><button data-x="svg">SVG · this view</button><button data-x="png">PNG · this view (2×)</button><button data-x="link">Copy link to view</button><hr><button data-x="json">Map model (JSON)</button></div></div>
        <button class="ibtn" id="m-help" title="Keys (?)" aria-label="Keyboard shortcuts" aria-haspopup="true" aria-expanded="false">?</button>
      </header>
      <aside class="outline" id="m-tree" aria-label="Views"></aside>
      <div class="mmain">
        <div class="stage" id="m-stage" tabindex="-1">
          <div class="ghosts" id="m-ghosts" aria-hidden="true">${ghost}</div>
          <div class="vpill" id="m-vpill"></div>
          <div class="m-legend" id="m-legend"></div>
          <div class="mctl">
            <div class="minimap" id="m-mini" title="Overview — click or drag to move"></div>
            <div class="ctl" id="m-ctl">
              <button data-z="up" id="m-up" title="Up one level (Esc)" aria-label="Up one level">↑</button><span class="sep"></span>
              <button data-z="out" title="Zoom out (−)" aria-label="Zoom out">−</button><button data-z="fit" class="pct" id="m-pct" title="Fit to screen (0)">100%</button><button data-z="in" title="Zoom in (+)" aria-label="Zoom in">+</button><span class="sep"></span>
              <button data-z="one" title="Actual size (1)">1:1</button><button data-z="flow" id="m-flow" title="Animate flow direction (F)" aria-label="Animate flow">≋</button><span class="depth" id="m-depth" title="Reading depth follows zoom">READ</span>
            </div>
          </div>
          <div class="hint" id="m-hint" role="status" aria-live="polite">${HINT}</div>
        </div>
        <aside class="panel" id="m-panel" aria-label="Node details" hidden></aside>
      </div>
      <div class="hpop" id="m-helpbox" role="dialog" aria-label="Keys" hidden><b>Keys</b>
        <dl><dt>/ or ${modK}</dt><dd>search nodes and views</dd><dt>Scroll · pinch</dt><dd>zoom (two-finger drag pans)</dd><dt>Click</dt><dd>details below the map</dd><dt>Double-click · Enter</dt><dd>open a stacked node ⤢</dd>
        <dt>Esc · Backspace</dt><dd>close, then up one level</dd><dt>+ − 0 1</dt><dd>zoom in, out, fit, 100%</dd><dt>← ↑ → ↓</dt><dd>pan</dd><dt>[ ]</dt><dd>previous / next details tab</dd><dt>i</dt><dd>about this view</dd><dt>O</dt><dd>views list</dd><dt>F</dt><dd>flow on/off</dd></dl></div>
      <div class="scrim" id="m-pal" hidden><div class="pal" role="dialog" aria-label="Search">
        <div class="in"><span aria-hidden="true">⌕</span><input id="m-q" type="text" autocomplete="off" spellcheck="false" placeholder="Search nodes and views" aria-label="Search nodes and views" aria-controls="m-res"><span class="kbd">esc</span></div>
        <div class="res" id="m-res" role="listbox"></div>
        <div class="pft"><span>↑↓ move</span><span>↵ open</span><span>esc close</span></div></div></div>`;
    const $ = id => document.getElementById(id);
    const stage = $('m-stage'), panel = $('m-panel');
    let cam = null, geo = null, svg = null, cur = null, sel = null, stack = [], busy = false;
    let tab = 'what'; try { tab = localStorage.getItem('visual-tab') || 'what'; } catch (_) {}
    const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches || window.__instant;
    const sleep = ms => new Promise(r => setTimeout(r, reduce() ? 0 : ms));
    const status = (t, ms = 1800) => { const el = $('m-hint'); el.textContent = t; el.classList.add('msg'); clearTimeout(status.t); status.t = setTimeout(() => { el.innerHTML = HINT; el.classList.remove('msg'); }, ms); };

    /* ---------- reading order: every view runs left → right ----------
       The trigger sits at the far left; each next step or callee goes one column to the right, branches
       stack inside a column, state (board, config, repo) sits at the end of its column. A view whose
       focus node starts three or more things is a hub: its callees go into phase lanes, and one comb of
       lines feeds them — a single trunk, one split per lane, one short branch per callee with its label
       just left of the callee. A line that closes a loop is the only one allowed to run right to left. */
    const HUB_PHASES = [
      ['Prepare', /\b(grill|ask|interview|plan|spec|scope|shape|sharpen|ladder|docs?\b|reads?\b|design|picks?|init|triage|on-ramp|vocabular|idea|requires|climbs)/i],
      ['Build', /\b(build|implement|routes?|test|tdd|writes?|fix|diagnos|resolv|fetch|runs?\b|prototype|split|code|finds?|drafts?|bridges?|wires?)/i],
      ['Check', /\b(review|verif|proves?|audit|critique|judge|coverage|polish|humaniz|hunts?|checks?|grades?)/i],
      ['Hand off', /\b(pr\b|moves? card|files?\b|board|merges?|gate|closes?|bounces?|ships?|posts?|parks?|ticks|updates|backlog)/i],
    ];
    const latestPhase = texts => { for (const t of texts) { let best = null; HUB_PHASES.forEach((p, i) => { if (p[1].test(String(t || ''))) best = i; }); if (best != null) return best; } return null; };
    const isState = id => (N[id] || {}).kind === 'board';
    function loopsOf(v) { // edges that close a cycle, found depth-first in run order from the roots
      const ids = (v.nodeIds || []).filter(i => N[i]), edges = viewEdges(v), back = new Set(), st = {};
      const dfs = u => { st[u] = 1; edges.forEach((e, k) => { if (e.from !== u || e.from === e.to) return; if (st[e.to] === 1) back.add(k); else if (!st[e.to]) dfs(e.to); }); st[u] = 2; };
      [...ids.filter(i => !edges.some(e => e.to === i && e.from !== i)), ...ids].forEach(i => { if (!st[i]) dfs(i); });
      if (v.render === 'sequence') { // run order: a step back to a part an earlier step already reached loops back (state may be written again later)
        const first = {}; edges.forEach((e, k) => { if (first[e.from] == null && !edges.some((x, j) => j < k && x.to === e.from)) first[e.from] = -1; if (first[e.to] == null) first[e.to] = k; });
        edges.forEach((e, k) => { if (first[e.to] < k && !isState(e.to) && e.from !== e.to) back.add(k); });
      }
      return { edges, back, keys: new Set(edges.filter((e, k) => back.has(k)).map(e => e.from + '>' + e.to)) };
    }
    function deriveLanes(v, hub) { // sequence views: lanes named by workflow phase, in run order
      if (v.lanes === false) return null;
      const ids = (v.nodeIds || []).filter(i => N[i]), edges = viewEdges(v);
      if (Array.isArray(v.lanes)) {
        const lanes = v.lanes.map(l => ({ title: l.title || l.label || '', ids: (l.nodeIds || []).filter(i => ids.includes(i) && i !== hub) })).filter(l => l.ids.length);
        return lanes.length ? { lanes, explicit: true } : null;
      }
      if (v.render !== 'sequence' || edges.length < 4) return null;
      const lanes = [], laneOf = {}, pending = [];
      let curP = -1, named = 0, filed = 0;
      const file = (id, p) => {
        filed++; if (p != null) named++;
        if (p == null) { if (!lanes.length) { pending.push(id); return; } lanes[lanes.length - 1].ids.push(id); laneOf[id] = lanes.length - 1; return; }
        if (p > curP) { curP = p; lanes.push({ title: PHASES[p][0], ids: [] }); }
        lanes[lanes.length - 1].ids.push(id); laneOf[id] = lanes.length - 1;
      };
      edges.forEach(e => [e.from, e.to].forEach(id => {
        if (id === hub || laneOf[id] != null || pending.includes(id)) return;
        const n = N[id];
        file(id, phaseOf([n.label, id === e.to ? e.label : '', n.sublabel || n.sub]));
      }));
      if (lanes.length < 3 || lanes.length > 6 || named < filed * 0.6) return null; // lanes only when most parts name their phase
      lanes[0].ids.unshift(...pending);
      ids.forEach(i => { if (i !== hub && laneOf[i] == null && !pending.includes(i)) lanes[lanes.length - 1].ids.push(i); });
      return { lanes };
    }
    function hubPlan(v, hub, lp) {
      const ids = (v.nodeIds || []).filter(i => N[i] && i !== hub), seq = v.render === 'sequence';
      const fwd = lp.edges.filter((e, k) => !lp.back.has(k) && e.from !== e.to);
      const callees = []; lp.edges.forEach(e => { if (e.from === hub && e.to !== hub && !callees.includes(e.to)) callees.push(e.to); });
      const laneOf = {}; let titles = [], boxed = true;
      const dl = deriveLanes(v, hub);
      if (dl) { titles = dl.lanes.map(l => l.title); dl.lanes.forEach((l, i) => l.ids.forEach(id => { laneOf[id] = i; })); }
      else if (seq) { // run order, three to a column
        boxed = false;
        const stepOf = id => lp.edges.findIndex(e => e.from === hub && e.to === id) + 1;
        callees.forEach((id, k) => { laneOf[id] = Math.floor(k / 3); });
        for (let i = 0; i * 3 < callees.length; i++) { const grp = callees.slice(i * 3, i * 3 + 3).map(stepOf); titles.push(grp.length > 1 ? `Steps ${grp[0]}–${grp[grp.length - 1]}` : `Step ${grp[0]}`); }
      } else { // by the kind of work the line names; unnamed ones follow the previous callee
        let prev = 1;
        lp.edges.forEach(e => { if (e.from !== hub || laneOf[e.to] != null) return; const p = isState(e.to) ? 3 : latestPhase([condTag(e.label) ? 'routes' : e.label, N[e.to].label]); laneOf[e.to] = p == null ? prev : p; prev = laneOf[e.to]; });
        titles = HUB_PHASES.map(p => p[0]);
      }
      const raise = () => { for (let it = 0; it <= ids.length; it++) fwd.forEach(e => { if (e.from === hub || laneOf[e.from] == null) return; if (laneOf[e.to] == null || laneOf[e.to] < laneOf[e.from]) laneOf[e.to] = laneOf[e.from]; }); };
      raise();
      ids.forEach(i => { if (laneOf[i] == null) { const t = fwd.filter(e => e.from === i && laneOf[e.to] != null).map(e => laneOf[e.to]); laneOf[i] = t.length ? Math.min(...t) : 0; } });
      if (!dl && !seq) { const last = Math.max(...ids.map(i => laneOf[i])); ids.forEach(i => { if (isState(i)) laneOf[i] = Math.max(laneOf[i], last); }); raise(); }
      const used = [...new Set(ids.map(i => laneOf[i]))].sort((a, b) => a - b);
      // branches: hub → callee is drawn unless the callee already has another line coming in
      const branch = new Set(callees.filter(c => !isState(c) && !lp.edges.some(e => e.to === c && e.from !== hub)));
      const sub = {}; ids.forEach(i => { sub[i] = 0; });
      for (let it = 0; it <= ids.length; it++) fwd.forEach(e => { if (e.from === hub || e.to === hub) return; if (laneOf[e.from] === laneOf[e.to] && sub[e.to] < sub[e.from] + 1) sub[e.to] = Math.min(3, sub[e.from] + 1); });
      const seen = id => { const k = lp.edges.findIndex(e => e.to === id); return k < 0 ? 999 + lp.edges.findIndex(e => e.from === id) : k; };
      const lanes = used.map(u => {
        const mine = ids.filter(i => laneOf[i] === u), nCols = Math.max(...mine.map(i => sub[i])) + 1;
        const cols = Array.from({ length: nCols }, (_, j) => mine.filter(i => sub[i] === j)
          .sort((a, b) => (branch.has(b) - branch.has(a)) || (isState(a) - isState(b)) || (seen(a) - seen(b))));
        return { title: titles[u] || `Lane ${u + 1}`, ids: mine, cols };
      });
      return { lanes, branch, boxed: boxed && lanes.length > 1 };
    }
    const planCache = {};
    function planOf(vid) {
      if (vid in planCache) return planCache[vid];
      const v = V[vid], ids = (v.nodeIds || []).filter(i => N[i]), lp = loopsOf(v);
      const outs = id => lp.edges.filter(e => e.from === id && e.to !== id).length;
      let hub = subjectOf(v); if (hub && !ids.includes(hub)) hub = null;
      const sources = ids.filter(i => outs(i) && !lp.edges.some(e => e.to === i && e.from !== i));
      if (!hub && lp.edges.length && outs(lp.edges[0].from) >= 3 && sources.length === 1 && /^(public|lane|verb|external)$/.test(N[lp.edges[0].from]?.kind || '')) hub = lp.edges[0].from; // one trigger only; an overview with several stays a flow
      if (hub && outs(hub) < 3) hub = null;
      const steps = {}; if (v.render === 'sequence') lp.edges.forEach((e, i) => { (steps[e.to] ||= []).push(i + 1); });
      const flow = { flow: true, backKeys: lp.keys, steps, hub: null };
      if (!hub || v.containers || v.mainSteps || v.render === 'process') return (planCache[vid] = flow);
      planCache[vid] = { ...hubPlan(v, hub, lp), hub, backKeys: lp.keys, steps };
      // a hub plan that cannot route cleanly gives way to the plain left-to-right flow, if that does better
      const bad = g => routeAudit(g, '').length + ((g.stats.cross || 0) + (g.stats.fallback || 0)) * 5;
      let hb = bad(buildGeo(vid));
      if (hb) { // try other orders inside each lane column before giving up on the hub layout
        const P0 = planCache[vid]; let evals = 0;
        for (let pass = 0; pass < 2 && hb && evals < 80; pass++) P0.lanes.forEach(L => L.cols.forEach(col => {
          for (let a = 0; a < col.length && hb && evals < 80; a++) for (let b = a + 1; b < col.length && hb && evals < 80; b++) {
            if (P0.branch.has(col[a]) !== P0.branch.has(col[b])) continue;
            [col[a], col[b]] = [col[b], col[a]]; evals++;
            const nb = bad(buildGeo(vid)); if (nb < hb) hb = nb; else [col[a], col[b]] = [col[b], col[a]];
          }
        }));
      }
      if (hb) { const keep = planCache[vid]; planCache[vid] = flow; const fb = bad(buildGeo(vid)); if (fb >= hb) planCache[vid] = keep; }
      return planCache[vid];
    }
    /* plain views: longest-path columns from the roots, state at the bottom of its column */
    function flowPos(vid) {
      const v = V[vid], ids = (v.nodeIds || []).filter(i => N[i]), lp = loopsOf(v);
      const fwd = lp.edges.filter((e, k) => !lp.back.has(k) && e.from !== e.to);
      const rank = {}; ids.forEach(i => { rank[i] = 0; });
      for (let it = 0; it <= ids.length; it++) fwd.forEach(e => { if (rank[e.to] < rank[e.from] + 1) rank[e.to] = rank[e.from] + 1; });
      const seen = id => { const k = lp.edges.findIndex(e => e.to === id || e.from === id); return k < 0 ? 999 : k; };
      const sink = i => isState(i) && !fwd.some(e => e.from === i); // state that leads nowhere sits along the bottom
      const cols = {}; ids.forEach(i => (cols[rank[i]] ||= []).push(i));
      const pos = {};
      const height = Math.max(1, ...Object.values(cols).map(c => c.filter(i => !sink(i)).length));
      Object.entries(cols).forEach(([c, list]) => {
        const main = list.filter(i => !sink(i)).sort((a, b) => seen(a) - seen(b)), st = list.filter(sink).sort((a, b) => seen(a) - seen(b));
        main.forEach((i, r) => { pos[i] = [+c, r]; });
        st.forEach((i, r) => { pos[i] = [+c, height + r]; }); // state along the bottom, never above the flow
      });
      return pos;
    }

    function buildView(vid) {
      const g = buildGeo(vid), v = V[vid];
      return { g, markup: svgOf(g, { title: v.title, subject: subjectOf(v) }) };
    }
    const layoutCache = {};
    const kidCount = (nid, vid) => { const c = childOf(nid, vid); return c && c !== vid ? (V[c].nodeIds || []).length : 0; };
    const wireKind = e => { const t = N[e.to] || {}, f = N[e.from] || {}, l = String(e.label || '');
      if (WIRES.some(w => w[0] === e.kind)) return e.kind; // an edge may name its wire kind
      if (f.kind === 'hook') return 'guard';
      if (t.kind === 'board' || f.kind === 'board' || /\b(reads?|writes? config|saves?|records?|appends?)\b/i.test(l)) return 'state';
      if (t.kind === 'hook' || /\b(trigger|fires|suggests?|offers?|requires|wires)/i.test(l)) return 'triggers';
      if (/\b(feeds?|hands? off|routes?|passes|returns|bounces|then)\b/i.test(l)) return 'feeds';
      return 'calls'; };
    function prepEdges(vid, edges, backKeys) {
      const par = {}; // parallel edges between one pair read as one edge listing every relation
      const merged = edges.filter(e => { const k = e.from + '>' + e.to, m = par[k]; if (!m) { par[k] = e; e.all = [e]; return true; } m.all.push(e); return false; })
        .map(e => e.all.length < 2 ? e : { ...e, label: (e.label || '') + ' +' + (e.all.length - 1), when: e.all.map(x => (x.step != null ? x.step + '. ' : '') + (x.label || '')).join('\n') });
      const out = merged.map(e => ({ ...e, wk: wireKind(e), back: backKeys && backKeys.has(e.from + '>' + e.to) }));
      const pair = {}; // A→B plus B→A reads as one two-way edge
      return out.filter(e => { const r = pair[e.to + '>' + e.from]; if (r) { r.both = true; r.back = false; if (e.label && e.label !== r.label) r.label = (r.label ? r.label + ' / ' : '') + e.label; if (e.when) r.when = [r.when, e.when].filter(Boolean).join(' · '); return false; } pair[e.from + '>' + e.to] = e; return true; });
    }
    const condTag = l => { const m = /^(?:routes|on-ramp:?)\s+(\S+)$/i.exec(String(l || '').trim()); return m ? m[1] : null; }; // "routes bug" → a "bug" tag
    function buildGeo(vid, override, repair = true) {
      const v = V[vid], ids = (v.nodeIds || []).filter(i => N[i]);
      const edges = viewEdges(v).map(e => ({ ...e }));
      if (v.render === 'sequence') edges.forEach((e, i) => { e.step = i + 1; });
      const P = planCache[vid] || { flow: true, backKeys: loopsOf(v).keys, steps: {} };
      if (!override && P.hub) return hubGeo(vid, P, edges, repair);
      const pos = override || v.layout || (layoutCache[vid] ||= flowPos(vid));
      const mainSteps = v.mainSteps || v.render === 'process';
      const stepIds = v.stepIds || ids;
      const dg = { nodeH: mainSteps ? 82 : 64, mainSteps, containers: v.containers, nodes: ids.map(i => { const n = nodeIn(i, vid), step = mainSteps && stepIds.includes(i); return { ...n, sub: n.sub || n.sublabel, emphasis: !!step || !!n.emphasis, step: step ? stepIds.indexOf(i) + 1 : null, verbs: step ? [] : n.verbs, kids: kidCount(i, vid), col: (pos[i] || [0, 0])[0], row: (pos[i] || [0, 0])[1] }; }),
        edges: prepEdges(vid, edges, P.backKeys) };
      dg.repair = repair; dg.intake = v.intake; dg.tour = v.tour;
      return layoutGraph(dg, true);
    }
    function hubGeo(vid, P, edges, repair) {
      const NH = 64, CG = 108, RG = 44, pitch = NH + RG, hub = P.hub;
      const all = P.lanes.flatMap(l => l.ids).concat(hub);
      const widths = Object.fromEntries(all.map(i => [i, mapNodeW(nodeIn(i, vid))]));
      const nodeW = widths[hub];
      const stepTxt = id => { const s = (P.steps || {})[id] || []; return s.length > 2 ? s[0] + '+' : s.join('·'); };
      const nodesOut = [{ ...nodeIn(hub, vid), sub: nodeIn(hub, vid).sub || nodeIn(hub, vid).sublabel, kids: kidCount(hub, vid), ax: 0, ay: 0, w: nodeW, h: NH }];
      const lanes = [], blocks = [], spine = [];
      let x = nodeW + CG, maxRows = 1;
      const rowAt = {};
      P.lanes.forEach((L, li) => {
        const x0 = x; spine[li] = x0 - CG + 28;
        const SUBG = 54; // columns inside a lane carry no branch labels, so they sit closer
        L.cols.forEach((col, j) => {
          const colW = Math.max(...col.map(id => widths[id]));
          const taken = new Set();
          col.forEach((id, r) => { // a follow-on part lines up with the part that leads to it
            let row = r;
            if (j > 0) { const src = edges.find(e => e.to === id && rowAt[e.from] != null && P.lanes[li].ids.includes(e.from)); row = src ? rowAt[src.from] : r; while (taken.has(row)) row++; }
            taken.add(row); rowAt[id] = row; maxRows = Math.max(maxRows, row + 1);
            nodesOut.push({ ...nodeIn(id, vid), sub: nodeIn(id, vid).sub || nodeIn(id, vid).sublabel, kids: kidCount(id, vid), ax: x, ay: row * pitch, w: widths[id], h: NH, lane: li, step: stepTxt(id) });
          });
          x += colW + (j < L.cols.length - 1 ? SUBG : CG);
        });
        const right = x - CG + 16;
        const lx = P.boxed ? x0 - CG + 40 : x0 - 12, lw = P.boxed ? right - lx : right - 4 - lx;
        lanes.push({ title: L.title, ids: L.ids, x: lx, y: -62, w: lw, h: 0, gap: 24, bare: !P.boxed });
        const hx = P.boxed ? lx : x0 - 12;
        blocks.push({ x: hx + 12, y: -52, w: Math.min(lw - 24, 34 + textW(L.title, 11) * .95 + 8 + textW('00 parts', 11)), h: 22, title: L.title });
        if (P.boxed && li < P.lanes.length - 1) blocks.push({ x: lx + lw + 4, y: -48, w: 16, h: 18, title: L.title + ' → next' });
      });
      lanes.forEach(l => { l.h = maxRows * pitch - RG + 30 + 62; });
      // the comb: trunk from the hub, a spine per lane, a branch into each callee with its label at the end
      const yh = NH / 2, yt = -24, hubR = nodeW, byIdLocal = Object.fromEntries(nodesOut.map(n => [n.id, n]));
      const comb = [], others = [];
      const prepared = prepEdges(vid, edges.filter(e => e.from !== hub || P.branch.has(e.to)), P.backKeys);
      prepared.forEach(e => {
        if (e.from !== hub) return others.push(e);
        const c = byIdLocal[e.to]; if (!c) return;
        const li = c.lane, xs = spine[li], yc = c.ay + NH / 2;
        let pts = li === 0 ? [[hubR, yh], [xs, yh], [xs, yc], [c.ax, yc]] : [[hubR, yh], [spine[0], yh], [spine[0], yt], [xs, yt], [xs, yc], [c.ax, yc]];
        pts = pts.filter((p, k) => !k || p[0] !== pts[k - 1][0] || p[1] !== pts[k - 1][1]);
        pts = pts.filter((p, k) => k === 0 || k === pts.length - 1 || !((pts[k - 1][0] === p[0] && p[0] === pts[k + 1][0]) || (pts[k - 1][1] === p[1] && p[1] === pts[k + 1][1])));
        const tag = condTag(e.label), avail = c.ax - 26 - (xs + 10);
        const text = avail >= 44 ? fit(tag || e.label || '', 10.5, Math.max(30, avail - 20) / .92) : '';
        const w = Math.min(avail, textW(text, 10.5) * .92 + 18);
        e.fixed = pts; e.lbl = text ? { x: c.ax - 26 - w, y: yc - 10, w, h: 20, text, step: null, tag: !!tag } : null;
        comb.push(e);
      });
      return layoutGraph({ nodeH: NH, abs: true, nodes: nodesOut, edges: [...comb, ...others], lanes, blocks, laneGap: 24, repair, hub }, true);
    }
    /* crossing-minimising local search over rows and sides; `visual.py render` bakes the result into the page */
    function scoreGeo(g) {
      const bad = routeAudit(g, '').length, len = g.edges.reduce((a, e) => a + e.pts.slice(1).reduce((s, p, i) => s + Math.abs(p[0] - e.pts[i][0]) + Math.abs(p[1] - e.pts[i][1]), 0), 0);
      const bends = g.edges.reduce((a, e) => a + e.pts.length, 0), drop = g.edges.filter(e => e.label && !e.lbl).length;
      return bad * 1000 + ((g.stats.cross || 0) + (g.stats.fallback || 0)) * 150 + drop * 40 + len / 15 + bends * 12 + g.bounds.w * g.bounds.h / 4e5;
    }
    function optimize(vid, budget = 160) {
      budget = Math.max(budget, Math.min(400, 20 * (V[vid].nodeIds || []).length));
      const t0 = performance.now(); let wall = 4000; // per-view time box, extended while problems remain
      const v = V[vid], ids = (v.nodeIds || []).filter(i => N[i]);
      let pos = JSON.parse(JSON.stringify(flowPos(vid)));
      let best = scoreGeo(buildGeo(vid, pos, false)), evals = 1;
      const hub = subjectOf(v), hubCol = hub && pos[hub] ? pos[hub][0] : null;
      const tryPos = cand => { evals++; const s = scoreGeo(buildGeo(vid, cand, false)); if (s < best - 0.5) { best = s; pos = cand; return true; } return false; };
      let improved = true;
      while (improved && evals < budget * (best >= 1000 ? 2.5 : 1) && performance.now() - t0 < (best >= 1000 ? 12000 : wall)) {
        improved = false;
        for (const a of ids) {
          if (evals >= budget * (best >= 1000 ? 2.5 : 1) || performance.now() - t0 > (best >= 1000 ? 12000 : wall)) break;
          const [ca, ra] = pos[a];
          const moves = [];
          // columns are the reading order, so only the order inside a column may change
          const band = i => isState(i) && !viewEdges(v).some(e => e.from === i);
          const stateFloor = () => Math.max(-1, ...ids.filter(i => !band(i)).map(i => pos[i][1]));
          ids.forEach(b => { if (b !== a && pos[b][0] === ca && band(a) === band(b)) moves.push(['swap', b]); });
          moves.push(['row', -1], ['row', 1]);
          for (const [kind, arg] of moves) {
            if (evals >= budget) break;
            const c = JSON.parse(JSON.stringify(pos));
            if (kind === 'swap') { if (a === hub) continue; const t2 = c[a]; c[a] = c[arg]; c[arg] = t2; }
            else if (kind === 'col') { const nc = ca + arg; let r = ra; while (ids.some(b => c[b][0] === nc && c[b][1] === r)) r++; c[a] = [nc, r]; }
            else if (kind === 'row') {
              let r = ra + arg;
              if (band(a) && r <= stateFloor()) r = stateFloor() + 1;
              while (ids.some(b => c[b][0] === ca && c[b][1] === r)) r += arg > 0 ? 1 : -1;
              if (r < 0 || (band(a) && r <= stateFloor())) continue;
              c[a][1] = r;
            }
            else { const nc = 2 * hubCol - ca; const occ = ids.find(b => c[b][0] === nc && c[b][1] === ra); if (occ) c[occ][0] = ca; c[a][0] = nc; }
            if (Math.min(...ids.map(i => c[i][0])) < 0) { const m = Math.min(...ids.map(i => c[i][0])); ids.forEach(i => { c[i][0] -= m; }); }
            if (tryPos(c)) { improved = true; break; }
          }
        }
      }
      return { pos, score: best, evals };
    }

    function mount(vid) {
      cur = vid; planOf(vid);
      stage.querySelectorAll('svg.map-svg, .empty-view').forEach(s => s.remove());
      const v = V[vid], empty = !(v.nodeIds || []).some(i => N[i]);
      if (empty) { // a view with nothing in it gets a friendly card, not a blank canvas
        geo = { nodes: [], edges: [], groups: [], lanes: [], byId: {}, stats: {}, bounds: { x: 0, y: 0, w: 400, h: 300 } };
        stage.insertAdjacentHTML('afterbegin', '<svg class="map-svg" viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg"></svg>');
        const p = v.parent;
        stage.insertAdjacentHTML('beforeend', `<div class="empty-view"><div class="ico">◌</div><h4>Nothing here yet</h4><p>This view has no nodes. Add them to the map model and run /visual again.</p>${p ? `<button class="btn" data-v="${esc(p)}">← Back to ${esc(shortT(V[p].title || p))}</button>` : ''}</div>`);
      } else {
        const { g, markup } = buildView(vid);
        stage.insertAdjacentHTML('afterbegin', markup); geo = g;
      }
      svg = stage.querySelector('svg'); svg.classList.add('map-svg');
      if (!cam) cam = new Camera(stage, svg, { wheel: 'zoom', maxFit: 1.15, max: 4, mapDepth: 0.3, onChange: onCam, inset: () => { const top = Math.max(58, 26 + $('m-vpill').offsetHeight); if (innerWidth <= 820) return { t: top, r: 12, b: 12, l: 12 }; const lg = $('m-legend'), on = lg && !lg.hidden; // the legend box sits bottom-left: keep the map above it or beside it
        return [{ t: top, r: 20, b: 40 + (on ? lg.offsetHeight + 8 : 0), l: 20 }, { t: top, r: 20, b: 40, l: 20 + (on ? lg.offsetWidth + 8 : 0) }]; } });
      cam.setSvg(svg, geo.bounds);
      renderChrome(); buildMini(); sel = null; hidePanel(); stage.classList.remove('focusing');
    }

    function onCam(c) {
      $('m-pct').textContent = Math.round(c.s.k * 100) + '%';
      $('m-depth').textContent = (stage.dataset.depth || 'read').toUpperCase();
      if (mini.vp) {
        const [W, H] = c.size(), k = c.s.k;
        mini.vp.setAttribute('x', c.s.cx - W / (2 * k)); mini.vp.setAttribute('y', c.s.cy - H / (2 * k));
        mini.vp.setAttribute('width', W / k); mini.vp.setAttribute('height', H / k);
        const b = geo.bounds; $('m-mini').classList.toggle('all', W / k >= b.w && H / k >= b.h);
      }
    }

