  function toggleTheme() {
    const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('visual-theme', next); } catch (e) {}
  }

  function renderDoc() {
  const kind = D.kind || 'explore';
  const L = {
    recap:   { key: 'Key changes', files: 'Files changed', dia: 'What changed', tests: 'What to test', hunks: 'Annotated changes' },
    plan:    { key: 'What will change', files: 'Files to touch', dia: 'Design', tests: 'Verification', hunks: 'Code sketches' },
    explore: { key: 'Highlights', files: 'Map', dia: 'Diagram', tests: 'Try it', hunks: 'Key code' },
  }[kind] || {};
  const labels = Object.assign({}, L, D.labels || {});
  const navItems = [];
  const sec = (id, title, count) => { navItems.push([id, title]);
    const s = h(`<section id="${id}"><h2>${esc(title)}${count != null ? ` <span class="count">${count}</span>` : ''}</h2></section>`);
    app.appendChild(s); return s; };
  const base = p => p.split('/').pop();
  const dir = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
  const hunkByFile = {};

  /* ---------- hero ---------- */
  const m = D.meta || {};
  const eyebrow = [`<span class="kind ${esc(kind)}">${esc(kind)}</span>`];
  if (m.project) eyebrow.push(`<span>${esc(m.project)}</span>`);
  if (m.branch) eyebrow.push(`<span>⎇ ${esc(m.branch)}${m.base ? ' → ' + esc(m.base) : ''}</span>`);
  if (D.source) eyebrow.push(`<span>◇ ${esc(D.source)}</span>`);
  const st = D.stats || {};
  const stats = [];
  if (st.files != null) stats.push(`<div class="stat"><b>${st.files}</b><span>files</span></div>`);
  if (st.add != null) stats.push(`<div class="stat add"><b>+${st.add}</b><span>added</span></div>`);
  if (st.del != null) stats.push(`<div class="stat del"><b>−${st.del}</b><span>removed</span></div>`);
  if (st.commits) stats.push(`<div class="stat"><b>${st.commits}</b><span>commits</span></div>`);
  if (kind === 'plan' && (D.steps || []).length) stats.push(`<div class="stat"><b>${D.steps.length}</b><span>steps</span></div>`);
  if (kind === 'plan' && (D.files || []).length && st.files == null) stats.push(`<div class="stat"><b>${D.files.length}</b><span>files</span></div>`);
  if ((D.questions || []).length) stats.push(`<div class="stat"><b>${D.questions.length}</b><span>open questions</span></div>`);
  app.appendChild(h(`<header class="hero"><div class="eyebrow">${eyebrow.join('<span>·</span>')}</div>
    <h1>${inline(D.title || 'Visual')}</h1>${D.subtitle ? `<p class="sub">${inline(D.subtitle)}</p>` : ''}
    <div class="stats">${stats.join('')}</div></header>`));

  if (D.summary) sec('summary', 'Summary').appendChild(h(`<div class="card summary prose">${md(D.summary)}</div>`));

  /* ---------- key changes + files ---------- */
  const keys = D.keyChanges || [];
  const files = D.files || [];
  if (keys.length || files.length) {
    const s = sec('changes', keys.length ? labels.key : labels.files);
    const grid = h(`<div class="split"></div>`); s.appendChild(grid);
    if (keys.length) {
      const col = h(`<div class="changes"></div>`);
      keys.forEach((k, i) => {
        const tag = k.tag ? `<span class="tag t-${esc(String(k.tag).toLowerCase())}">${esc(k.tag)}</span>` : '';
        const chips = (k.files || []).map(f => `<span class="chip" data-file="${esc(f)}" title="${esc(f)}">${esc(base(f))}</span>`).join('');
        col.appendChild(h(`<div class="card change"><div class="num">${String(i + 1).padStart(2, '0')}</div><div>
          <h3>${inline(k.title)} ${tag}</h3>${k.detail ? `<div class="detail prose">${md(k.detail)}</div>` : ''}
          ${chips ? `<div class="chips">${chips}</div>` : ''}</div></div>`));
      });
      grid.appendChild(col);
    }
    if (files.length) grid.appendChild(renderFiles(files));
    if (!keys.length) grid.style.gridTemplateColumns = '1fr';
  }

  function normStatus(f) {
    const s = String(f.status || 'M').toUpperCase();
    return ({ ADD: 'A', ADDED: 'A', NEW: 'A', CREATE: 'A', MODIFY: 'M', MODIFIED: 'M', CHANGE: 'M', EDIT: 'M',
      DELETE: 'D', DELETED: 'D', REMOVE: 'D', RENAME: 'R', RENAMED: 'R' })[s] || s[0];
  }
  function renderFiles(files) {
    const aside = h(`<aside class="card files"></aside>`);
    const tot = files.reduce((a, f) => [a[0] + (f.add || 0), a[1] + (f.del || 0)], [0, 0]);
    const hasNums = files.some(f => f.add || f.del);
    aside.appendChild(h(`<div class="head"><span>${esc(labels.files)} · ${files.length}</span>${hasNums ? `<span><span class="plus">+${tot[0]}</span> <span class="minus">−${tot[1]}</span></span>` : ''}</div>`));
    const areas = {};
    files.forEach(f => (areas[f.area || '(root)'] ||= []).push(f));
    const many = Object.keys(areas).length > 8;
    Object.entries(areas).forEach(([area, fs]) => {
      const a = fs.reduce((x, f) => [x[0] + (f.add || 0), x[1] + (f.del || 0)], [0, 0]);
      const d = h(`<details class="area" ${many && fs.length > 6 ? '' : 'open'}><summary>${esc(area)}<span class="n">${hasNums ? `<span class="plus">+${a[0]}</span> <span class="minus">−${a[1]}</span>` : fs.length}</span></summary></details>`);
      fs.forEach(f => {
        const s = normStatus(f), tot = (f.add || 0) + (f.del || 0);
        const g = tot ? Math.round(5 * (f.add || 0) / tot) : 0;
        const blocks = hasNums ? `<span class="blocks">${[0,1,2,3,4].map(i => `<i class="${tot ? (i < g ? 'g' : 'r') : ''}"></i>`).join('')}</span>` : '';
        const nums = hasNums ? `${f.binary ? '<span>bin</span>' : `<span class="plus">+${f.add || 0}</span><span class="minus">−${f.del || 0}</span>`}${blocks}` : '';
        const pre = f.prefix ?? (f.area ? f.area + '/' : ''), rel = pre && f.path.startsWith(pre) && f.path !== pre ? f.path.slice(pre.length) : f.path;
        const row = h(`<div class="frow" data-path="${esc(f.path)}" title="${esc(f.path)}${f.from ? ' (from ' + esc(f.from) + ')' : ''}">
          <span class="st ${s}">${s}</span><span class="p"><bdi><span class="dir">${esc(dir(rel))}</span>${esc(base(rel))}</bdi></span>
          <span class="ad">${nums}</span>${f.note ? `<div class="fnote">${inline(f.note)}</div>` : ''}</div>`);
        d.appendChild(row);
      });
      aside.appendChild(d);
    });
    return aside;
  }

  /* ---------- diagrams (archify-style inline SVG, zoom + pan) ---------- */
  const cams = [];
  window.__geos = [];
  function renderDiagram(dg) {
    const geo = layoutGraph(dg, false);
    const used = [...new Set(geo.nodes.map(n => n.k))];
    const col = k => `var(--${KIND[k][0]})`, fill = k => `var(--${KIND[k][0]}-f)`;
    const legend = used.map(k => `<span><i style="border-color:${col(k)};background:${fill(k)}"></i>${KIND[k][1]}</span>`).join('')
      + (geo.nodes.some(n => CHG[String(n.change || '').toLowerCase()]) ? '<span style="color:var(--green)">● new</span><span style="color:var(--amber)">● changed</span>' : '');
    const fig = h(`<figure class="card dia"><figcaption><div class="ft">${inline(dg.title || '')}</div><div class="legend">${legend}</div></figcaption>
      <div class="canvas cam" tabindex="0" aria-label="Diagram canvas: drag to pan, pinch or Ctrl+scroll to zoom">${svgOf(geo, { title: dg.title })}
        <div class="ctl mini-ctl"><button data-z="out" title="Zoom out (−)">−</button><button data-z="fit" class="pct" title="Fit (0)">100%</button><button data-z="in" title="Zoom in (+)">+</button><button data-z="flow" title="Animate flow direction">≋</button><button data-z="full" title="Full screen (F)">⛶</button></div>
        <div class="cam-hint">Drag to pan · pinch or ⌘/Ctrl + scroll to zoom</div></div>
      ${dg.caption ? `<div class="fc">${inline(dg.caption)}</div>` : ''}</figure>`);
    fig._geo = geo; window.__geos.push([fig, geo, dg.title || 'diagram']);
    return fig;
  }
  function initDocCameras() {
    document.querySelectorAll('figure.dia').forEach(fig => {
      const el = fig.querySelector('.canvas'), svg = el.querySelector('svg'), geo = fig._geo, b = geo.bounds;
      const sizeIt = () => { if (el.classList.contains('full')) { el.style.height = ''; return; } const w = el.clientWidth || 800; el.style.height = Math.round(Math.max(220, Math.min(680, w * b.h / b.w + 8))) + 'px'; };
      sizeIt();
      const pct = el.querySelector('.pct');
      const cam = new Camera(el, svg, { wheel: 'ctrl', maxFit: 1, onChange: c => { pct.textContent = Math.round(c.s.k * 100) + '%'; } });
      cam.setSvg(svg, b); cam.fit(false); cams.push(cam);
      el.querySelector('.ctl').addEventListener('click', ev => {
        const z = ev.target.closest('button')?.dataset.z; if (!z) return;
        if (z === 'in') cam.zoomAt(1.4, null, null, true); else if (z === 'out') cam.zoomAt(1 / 1.4, null, null, true);
        else if (z === 'fit') cam.fit(); else if (z === 'flow') { el.classList.toggle('flowing'); ev.target.closest('button').classList.toggle('on'); } else if (z === 'full') { el.classList.toggle('full'); document.body.classList.toggle('noscroll', el.classList.contains('full')); sizeIt(); requestAnimationFrame(() => cam.fit(false)); }
      });
      el.addEventListener('keydown', ev => {
        if (ev.key === '+' || ev.key === '=') cam.zoomAt(1.4, null, null, true); else if (ev.key === '-') cam.zoomAt(1 / 1.4, null, null, true);
        else if (ev.key === '0') cam.fit(); else if (ev.key === 'f' || ev.key === 'F') el.querySelector('[data-z=full]').click();
        else if (ev.key === 'Escape' && el.classList.contains('full')) el.querySelector('[data-z=full]').click();
        else if (ev.key.startsWith('Arrow')) { const d = 60, m = { ArrowLeft: [d, 0], ArrowRight: [-d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[ev.key]; cam.pan(m[0], m[1], true); }
        else return; ev.preventDefault();
      });
      addEventListener('resize', () => { sizeIt(); if (!cam.touched) cam.fit(false); else cam.apply(); });
    });
  }
  if ((D.diagrams || []).length) {
    const s = sec('diagram', labels.dia);
    D.diagrams.forEach(dg => { try { s.appendChild(renderDiagram(dg)); } catch (err) { s.appendChild(h(`<div class="card empty">Diagram failed: ${esc(err.message)}</div>`)); } });
  }

  /* ---------- endpoints ---------- */
  if ((D.endpoints || []).length) {
    const s = sec('endpoints', 'Endpoints', D.endpoints.length);
    const g = h(`<div class="eps"></div>`); s.appendChild(g);
    const pj = v => esc(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
    D.endpoints.forEach(e => {
      const M = String(e.method || 'GET').toUpperCase(), ch = CHG[String(e.change || '').toLowerCase()];
      g.appendChild(h(`<div class="card ep"><div class="line"><span class="method m-${esc(M)}">${esc(M)}</span><span class="path">${esc(e.path)}</span>
        ${ch ? `<span class="tag" style="color:var(--${ch[0]})">${ch[1]}</span>` : ''}${e.auth ? `<span class="tag t-risk">${esc(e.auth)}</span>` : ''}</div>
        ${e.summary ? `<div class="desc">${inline(e.summary)}</div>` : ''}
        ${e.request != null ? `<details><summary>request</summary><pre class="json">${pj(e.request)}</pre></details>` : ''}
        ${e.response != null ? `<details><summary>response</summary><pre class="json">${pj(e.response)}</pre></details>` : ''}</div>`));
    });
  }

  /* ---------- steps (plan) ---------- */
  if ((D.steps || []).length) {
    const s = sec('steps', 'Steps', D.steps.length);
    const list = h(`<div class="steps"></div>`); s.appendChild(list);
    D.steps.forEach((st, i) => {
      const chips = (st.files || []).map(f => `<span class="chip" data-file="${esc(f)}" title="${esc(f)}">${esc(base(f))}</span>`).join('');
      list.appendChild(h(`<div class="step"><div class="dot">${i + 1}</div><div class="card body"><h3>${inline(st.title)}</h3>
        ${st.detail ? `<div class="detail prose">${md(st.detail)}</div>` : ''}${chips ? `<div class="chips">${chips}</div>` : ''}</div></div>`));
    });
  }

  /* ---------- annotated hunks ---------- */
  const hunks = (D.hunks || []).filter(x => (x.lines && x.lines.length) || x.code);
  if (hunks.length) {
    const s = sec('hunks', labels.hunks, hunks.length);
    const box = h(`<div class="card"></div>`); s.appendChild(box);
    const tabs = h(`<div class="tabs" role="tablist"></div>`); box.appendChild(tabs);
    hunks.forEach((hk, i) => {
      const lines = hk.lines && hk.lines.length ? hk.lines : String(hk.code).replace(/\n$/, '').split('\n').map((s, j) => ({ t: ' ', n: (hk.start || 1) + j, s }));
      const notes = (hk.notes || []).map((n, j) => ({ ...n, at: n.at ?? (n.match ? lines.findIndex(l => l.s.includes(n.match)) : n.line != null ? lines.findIndex(l => l.n === n.line) : -1), k: j + 1 }));
      const pinAt = {}; notes.forEach(n => { if (n.at >= 0) (pinAt[n.at] ||= []).push(n.k); });
      const tab = h(`<button class="tab" role="tab" aria-selected="${i === 0}" title="${esc(hk.file)}">${esc(hk.label || base(hk.file || 'snippet'))}</button>`);
      tabs.appendChild(tab);
      const isNew = lines.every(l => l.t === '+');
      const rows = (hk.header && !isNew ? `<tr class="hdr"><td colspan="5">${esc(hk.header)}</td></tr>` : '') + lines.map((l, j) => {
        const cls = l.t === '+' ? 'add' : l.t === '-' ? 'del' : '';
        return `<tr class="${cls}${pinAt[j] ? ' noted' : ''}"><td class="ln o">${l.o ?? ''}</td><td class="ln">${l.n ?? ''}</td><td class="mk">${(pinAt[j] || []).map(k => `<span class="pin">${k}</span>`).join('')}</td><td class="sg">${l.t === ' ' ? '' : esc(l.t)}</td><td class="code">${esc(l.s)}</td></tr>`;
      }).join('');
      const panel = h(`<div class="hpanel${i === 0 ? ' on' : ''}" role="tabpanel"><div class="hhead"><div class="fn">${esc(hk.file || '')}${hk.lang ? ' · ' + esc(hk.lang) : ''}</div>${hk.summary ? `<div class="hs">${inline(hk.summary)}</div>` : ''}</div>
        <div class="hbody${notes.length ? ' has-notes' : ''}"><div class="diff${isNew ? ' newfile' : ''}"><table>${rows}</table></div>
        ${notes.length ? `<div class="notes">${notes.map(n => `<div class="note"><span class="pin">${n.k}</span><div>${inline(n.text)}</div></div>`).join('')}</div>` : ''}</div>
        ${hk.truncated ? `<div class="more">Excerpt: lines ${lines[0].n ?? lines[0].o}–${lines[lines.length - 1].n ?? lines[lines.length - 1].o}${isNew ? ' of a new file' : ''}${hk.hunkCount > 1 ? ` · ${hk.hunkCount} hunks in this file` : ''}</div>` : ''}</div>`);
      box.appendChild(panel);
      tab.addEventListener('click', () => select(i));
      if (hk.file) hunkByFile[hk.file] = i;
    });
    function select(i) {
      box.querySelectorAll('.tab').forEach((t, j) => t.setAttribute('aria-selected', j === i));
      box.querySelectorAll('.hpanel').forEach((p, j) => p.classList.toggle('on', j === i));
    }
    window.__selectHunk = (i) => { select(i); s.scrollIntoView({ behavior: 'smooth' }); };
  }

  /* ---------- risks + tests ---------- */
  const risks = D.risks || [], tests = D.tests || [];
  if (risks.length || tests.length) {
    navItems.push(['checks', risks.length ? 'Risks' : labels.tests]);
    const s = h(`<section id="checks"><div class="two"></div></section>`); app.appendChild(s);
    const two = s.firstChild;
    if (risks.length) two.appendChild(h(`<div><h2>Risks <span class="count">${risks.length}</span></h2><div class="card list">${risks.map(r => {
      const o = typeof r === 'string' ? { text: r } : r; const lv = String(o.level || 'med').toLowerCase();
      return `<div class="li"><span class="lvl ${esc(lv)}">${esc(lv)}</span><div>${inline(o.text)}</div></div>`; }).join('')}</div></div>`));
    if (tests.length) two.appendChild(h(`<div><h2>${esc(labels.tests)} <span class="count">${tests.length}</span></h2><div class="card list">${tests.map(t => {
      const o = typeof t === 'string' ? { text: t } : t;
      return `<label class="li"><input type="checkbox"><div>${inline(o.text)}${o.cmd ? `<code class="cmd">${esc(o.cmd)}</code>` : ''}</div></label>`; }).join('')}</div></div>`));
  }

  /* ---------- open questions ---------- */
  if ((D.questions || []).length) {
    const s = sec('questions', 'Open questions', D.questions.length);
    s.appendChild(h(`<div class="card">${D.questions.map(q => { const o = typeof q === 'string' ? { q } : q;
      return `<div class="q"><div class="qq">${inline(o.q)}</div>${o.default || o.why ? `<div class="qd">${o.default ? `Recommended: <b>${inline(o.default)}</b>` : ''}${o.why ? ' — ' + inline(o.why) : ''}</div>` : ''}</div>`; }).join('')}</div>`));
  }

  /* ---------- free sections ---------- */
  (D.sections || []).forEach((x, i) => {
    const s = sec('s' + i, x.title || 'Notes');
    s.appendChild(h(`<div class="card summary prose">${md(x.body)}</div>`));
  });

  app.appendChild(h(`<footer>Generated by /visual${m.generated ? ' · ' + esc(m.generated) : ''}${m.commits && m.commits.length ? ' · ' + m.commits.length + (m.commits.length === 1 ? ' commit' : ' commits') : ''}</footer>`));

  /* ---------- nav, cross-links, theme ---------- */
  document.getElementById('nav').innerHTML = navItems.map(([id, t]) => `<a href="#${id}">${esc(t)}</a>`).join('');
  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-file],[data-path]'); if (!el) return;
    const f = el.dataset.file || el.dataset.path;
    if (hunkByFile[f] != null && window.__selectHunk) return window.__selectHunk(hunkByFile[f]);
    const row = document.querySelector(`.frow[data-path="${CSS.escape(f)}"]`);
    if (row && el !== row) { row.closest('details').open = true; row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.add('hl'); setTimeout(() => row.classList.remove('hl'), 1600); }
  });
  document.querySelectorAll('.frow').forEach(r => { if (hunkByFile[r.dataset.path] != null) r.classList.add('link'); });
  initDocCameras();
  document.getElementById('theme').addEventListener('click', toggleTheme);
  }
  /* ================= map mode: drill-down skill / architecture map =================
     Viewer UX ported in spirit from archify (MIT): camera with reading depths, minimap
     ("semantic radar"), node focus panel ("semantic passport") with upstream/downstream
     reach, node finder, export. Drill-down views, swimlanes, breadcrumbs and deep links are /visual's own.
     Page: one-row top bar · column browser of views on the left · map on top · details strip below. */
  /* Swimlanes for run-order views. A view may set `lanes` ([{title, nodeIds}] or false); otherwise a
     sequence view is read step by step and each part is filed under the first workflow phase its own
     label (then the step's label, then its sub line) names. Phases only move forward, so a lane is a
     contiguous stretch of the run order. Fewer than three lanes, or a lane layout that would need a
     crossing, falls back to the free graph. */
  const PHASES = [
    ['Ask', /\b(grill|ask|interview|question|intake|taste|intent|clarif)/i],
    ['Plan', /\b(plan|spec\b|scope|claim|triage|ticket|backlog)/i],
    ['Build', /\b(build|implement|launch|scaffold|develop)/i],
    ['Check', /\b(check|review|detect|shots?\b|screenshot|audit|test|qa\b|verif|critique|lint|scan|grade)/i],
    ['Fix', /\b(fix|polish|refine|repair|patch|rework)/i],
    ['Finish', /\b(pr\b|pull request|merge|ship|publish|release|deploy|human|ledger|manifest|report)/i],
  ];
  function phaseOf(texts) {
    for (const t of texts) {
      let best = null;
      PHASES.forEach((p, i) => { const m = p[1].exec(String(t || '')); if (m && (!best || m.index < best[1])) best = [i, m.index]; });
      if (best) return best[0];
    }
    return null;
  }

