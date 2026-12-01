    /* minimap */
    const mini = {};
    function buildMini() {
      const b = geo.bounds, el = $('m-mini');
      const ln = (geo.lanes || []).map(l => `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx="14" fill="none" stroke="var(--border-2)" stroke-width="${Math.max(2, b.w / 300)}"/>`).join('');
      const r = geo.nodes.map(n => `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8" fill="var(--${KIND[n.k][0]})" opacity="${n.k === 'm-public' ? .95 : .55}"/>`).join('');
      const l = geo.edges.map(e => `<polyline points="${e.pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--arrow)" stroke-width="${Math.max(2, b.w / 260)}" opacity=".6"/>`).join('');
      el.innerHTML = `<svg viewBox="${b.x} ${b.y} ${b.w} ${b.h}" preserveAspectRatio="xMidYMid meet">${ln}${l}${r}<rect class="vp" rx="${b.w / 80}"/></svg>`;
      mini.svg = el.firstChild; mini.vp = el.querySelector('.vp');
      mini.vp.setAttribute('stroke-width', Math.max(2, b.w / 160));
      cam && onCam(cam);
    }
    (() => {
      const el = $('m-mini'); let down = false;
      const go2 = (e, anim) => { const p = mini.svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const w = p.matrixTransform(mini.svg.getScreenCTM().inverse()); cam.touched = true; anim ? cam.animate({ cx: w.x, cy: w.y }, 240) : cam.set({ cx: w.x, cy: w.y }); };
      el.addEventListener('pointerdown', e => { down = true; el.setPointerCapture(e.pointerId); go2(e, true); e.stopPropagation(); });
      el.addEventListener('pointermove', e => { if (down) go2(e, false); });
      el.addEventListener('pointerup', () => { down = false; });
    })();

    /* chrome: breadcrumbs, view pill, legend, column browser */
    function renderChrome() {
      const v = V[cur];
      $('m-crumbs').innerHTML = stack.map((id, i) => i === stack.length - 1
        ? `<span class="crumb cur" aria-current="page">${esc(V[id].title || id)}</span>`
        : `<button class="crumb" data-v="${esc(id)}">${esc(shortT(V[id].title || id))}</button><span class="crumb-sep">›</span>`).join('');
      const parent = stack.length > 1 ? stack[stack.length - 2] : v.parent;
      $('m-up').disabled = !parent;
      renderPill(parent); renderLegend(); renderTree();
      document.title = `${v.title || v.id} · ${D.title || 'map'}`;
    }
    function renderPill(parent) {
      const v = V[cur], mainSteps = v.mainSteps || v.render === 'process', seq = v.render === 'sequence', ve = viewEdges(v), L = planCache[cur] && planCache[cur].hub ? planCache[cur] : null;
      const depth = Math.max(...views.map(x => chain(x.id).length));
      $('m-vpill').innerHTML = `<button class="pill" id="m-pillbtn" aria-expanded="false" aria-controls="m-vpop" title="About this view (i)"><b>${esc(shortT(v.title || v.id))}</b><span class="n">${mainSteps ? (v.stepIds || v.nodeIds || []).length + ' steps' : seq ? ve.length + ' steps' : geo.nodes.length + ' nodes'}</span><span class="kbd">i</span></button>
        ${mainSteps && (v.note || v.caption) ? `<p class="view-note">${inline(v.note || v.caption)}</p>` : ''}
        <div class="vpop" id="m-vpop" hidden>${parent ? `<button class="back" data-v="${esc(parent)}">← ${esc(shortT(V[parent].title || parent))}</button>` : ''}
          <h4>${esc(v.title || v.id)}</h4>${v.caption || v.description ? `<p>${inline(v.caption || v.description)}</p>` : ''}
          ${L ? `<div class="vlanes">${L.lanes.map((l, i) => `${i ? '<i>→</i>' : ''}<span><em>${i + 1}</em>${esc(l.title)} <small>${l.ids.length}</small></span>`).join('')}</div>` : ''}
          ${seq ? `<ol>${ve.map(e => `<li title="${esc((N[e.from] || {}).label || e.from)} → ${esc((N[e.to] || {}).label || e.to)}">${esc(e.label || (N[e.to] || {}).label || e.to)}</li>`).join('')}</ol>` : ''}
          <div class="vm">${geo.nodes.length} nodes · ${geo.edges.length} wires${views.length > 1 ? ` · level ${chain(cur).length} of ${depth}` : ''}</div></div>`;
    }
    const togglePill = force => { const b = $('m-pillbtn'), p = $('m-vpop'); if (!b) return; const on = force != null ? force : p.hidden; p.hidden = !on; b.setAttribute('aria-expanded', on); };
    let legendFolded = false; try { legendFolded = localStorage.getItem('visual-legend') === '0'; } catch (_) {}
    function renderLegend() {
      const used = [...new Set(geo.nodes.map(n => n.k))];
      const order = ['m-public', 'm-step', 'm-lane', 'm-ext', 'm-verb', 'm-board', 'm-hook', 'm-script'];
      const shape = k => k === 'm-verb' ? 'p' : k === 'm-ext' ? 'd' : k === 'm-hook' ? 'h' : '';
      const items = order.filter(k => used.includes(k)).map(k => `<span class="lgi" title="${esc(KIND[k][1] + ' — ' + KIND[k][2])}"><i class="${shape(k)}" style="border-color:var(--${KIND[k][0]});background:var(--${KIND[k][0]}-f)${k === 'm-hook' ? `;background:var(--${KIND[k][0]})` : ''}"></i><b>${KIND[k][1]}</b><span>${KIND[k][2]}</span></span>`)
        .concat(geo.nodes.some(n => n.kids) ? ['<span class="lgi"><i class="s"></i><b>⤢ Stacked</b><span>double-click to open</span></span>'] : [])
        .concat(geo.nodes.some(n => n.step) ? ['<span class="lgi"><i class="num">1</i><b>Step</b><span>run order</span></span>'] : [])
        .concat(geo.nodes.some(n => n.tag) ? ['<span class="lgi"><i class="tag"></i><b>@author</b><span>who wrote it</span></span>'] : [])
        .concat(WIRES.filter(w => geo.edges.some(e => e.wk === w[0])).map(w => `<span class="lgi"><i class="w" style="border-color:var(--w-${w[0]})"></i><b>${w[1]}</b><span>${w[2]}</span></span>`))
        .concat(geo.edges.some(e => e.back) ? ['<span class="lgi"><i class="w dash" style="border-color:var(--w-calls)"></i><b>loops back</b><span>the one line that runs right to left</span></span>'] : []);
      const el = $('m-legend');
      el.hidden = !items.length;
      el.classList.toggle('folded', legendFolded);
      el.innerHTML = `<div class="t"><span>LEGEND</span><button type="button" id="m-lfold" aria-label="${legendFolded ? 'Show' : 'Hide'} legend" aria-expanded="${!legendFolded}">${legendFolded ? '+' : '–'}</button></div>${items.join('')}`;
    }
    function renderTree() { // Readable columns; a declared order may include shortcuts to descendants.
      const ch = chain(cur);
      const roots = views.filter(x => !x.parent), cols = roots.length > 1 ? [{ head: 'Map', items: roots, on: ch[0] }] : [];
      ch.forEach((id, i) => { const order = V[id].browserOrder || [], k = [...new Set([...order, ...kidsOf(id).map(v => v.id)])].map(id => V[id]).filter(Boolean); if (k.length) cols.push({ head: shortT(V[id].title || id), items: k, on: ch[i + 1] }); });
      document.body.style.setProperty('--browser-width', Math.min(448, Math.max(1, cols.length) * 224) + 'px');
      $('m-tree').innerHTML = `<div class="miller">${cols.map(c => `<div class="mcol"><div class="mch" title="${esc(c.head)}">${esc(c.head)}</div>${c.items.map(x => { const n = kidsOf(x.id).length;
        return `<button class="mit${x.id === cur ? ' on' : x.id === c.on ? ' path' : ''}" data-v="${esc(x.id)}" title="${esc(x.title || x.id)}"${x.id === cur ? ' aria-current="page"' : ''}><span>${esc(shortT(x.title || x.id))}</span><em>${(x.nodeIds || []).length}${n ? ' ›' : ''}</em></button>`; }).join('')}</div>`).join('')}</div>`;
      const m = $('m-tree').firstChild, last = m.lastElementChild; m.style.scrollBehavior = 'auto'; m.scrollLeft = last ? Math.max(0, last.offsetLeft + last.offsetWidth - m.clientWidth) : 0; m.style.scrollBehavior = '';
    }
    const setTree = on => { document.body.classList.toggle('tree-open', on); $('m-outline').setAttribute('aria-expanded', on); };

    // Pull concise points from captured prose; retain wording and keep the full point in its tooltip.
    function detailBullets(body) {
      const normalized = String(body || '').replace(/^\s*(?:[-*]|\d+[.)])\s+/gm, '').replace(/\n+/g, ' ').trim();
      let parts = normalized.split(/(?<=[.!?])\s+(?=[A-Z`/])|;\s+|\s+[·|]\s+/).filter(Boolean);
      while (parts.length < 2 || parts.some(p => p.length > 160) && parts.length < 4) {
        const index = parts.reduce((best, p, i) => p.length > (parts[best] || '').length ? i : best, 0), value = parts[index];
        if (!value || value.length < 8) break;
        const separators = [...value.matchAll(/:\s+|,\s+|\s+(?=then\b|with\b|before\b|after\b|once\b|to\b|and\b|or\b|during\b|by\b|whose\b|outside\b|on\b|for\b|as\b|whenever\b|into\b|in\b|from\b|when\b|includes\b|typed\b)/g)].map(m => m.index + m[0].length);
        const safe = i => (value.slice(0, i).match(/`/g) || []).length % 2 === 0;
        const cuts = separators.filter(i => i >= 6 && i < value.length - 4 && safe(i));
        if (!cuts.length && parts.length < 2) cuts.push(...[...value.matchAll(/\s+/g)].map(m => m.index).filter(i => i >= 6 && i < value.length - 4 && safe(i)));
        const cut = cuts.sort((a, b) => Math.abs(a - value.length / 2) - Math.abs(b - value.length / 2))[0];
        if (!cut) break;
        parts.splice(index, 1, value.slice(0, cut).replace(/[,;:]\s*$/, '').trim(), value.slice(cut).trim());
      }
      if (parts.length > 4) parts = [...parts.slice(0, 3), parts.slice(3).join(' ')];
      return parts;
    }
    /* selection + details strip */
    function select(nid, opts = {}) {
      if (!geo.byId[nid]) return;
      sel = nid;
      const ups = new Set(), downs = new Set();
      geo.edges.forEach(e => { if (e.to === nid) ups.add(e.from); if (e.from === nid) downs.add(e.to); });
      svg.querySelectorAll('.node').forEach(g => { const id = g.dataset.id; g.classList.toggle('sel', id === nid); g.classList.toggle('nb', ups.has(id) || downs.has(id)); });
      svg.querySelectorAll('.edge-g').forEach(g => g.classList.toggle('hot', g.dataset.from === nid || g.dataset.to === nid));
      svg.querySelectorAll('.e-lab').forEach(g => { const e = geo.edges[g.dataset.i]; g.classList.toggle('hot', e.from === nid || e.to === nid); });
      svg.querySelectorAll('.n-port').forEach(p => p.classList.toggle('hot', p.dataset.edges.split(',').some(i => geo.edges[i].from === nid || geo.edges[i].to === nid)));
      stage.classList.add('focusing');
      renderPanel(nid);
      const n = geo.byId[nid];
      if (opts.reveal !== false) requestAnimationFrame(() => cam.reveal({ x: n.x, y: n.y, w: n.w, h: n.h }));
      setHash(true);
    }
    function hidePanel() { panel.hidden = true; }
    function deselect() {
      sel = null; stage.classList.remove('focusing'); hidePanel();
      svg.querySelectorAll('.sel,.nb,.hot').forEach(g => g.classList.remove('sel', 'nb', 'hot'));
      setHash(true);
    }
    function relRows(list, dir) {
      if (!list.length) return `<div class="rel-none">${dir === 'up' ? 'Nothing calls this here' : 'Calls nothing here'}</div>`;
      return '<ul class="relation-list">' + list.map(({ e, id, inView }) => { const o = N[id] || { label: id, kind: '' }, k = kindOf(o.kind, true);
        return `<li><button class="rel" data-n="${esc(id)}" title="${esc((e.when ? e.when + ' — ' : '') + (inView ? 'Select' : 'Find in another view'))}"><i style="background:var(--${KIND[k][0]})"></i><span class="rel-l">${esc(o.label)}</span>
          <span class="rel-e">${e.step != null ? esc(e.step) + ' · ' : ''}${esc(e.label || '')}${inView ? '' : ' ↗'}</span></button></li>`; }).join('') + '</ul>';
    }
    const authorChip = login => { const A = (D.authors || {})[login] || {};
      return `<a class="author" href="${esc(A.url || 'https://github.com/' + login)}" target="_blank" rel="noopener">${A.avatar ? `<img src="${A.avatar}" alt="">` : `<i>${esc(login.slice(0, 2).toUpperCase())}</i>`}<span>${esc(A.name || login)} <b>@${esc(login)}</b></span></a>`; };
    function renderPanel(nid) {
      const n = nodeIn(nid), k = kindOf(n.kind, true), c = `var(--${KIND[k][0]})`, pub = k === 'm-public', ext = k === 'm-ext';
      const inView = new Set(geo.nodes.map(x => x.id)), seen = new Set();
      const collect = dir => {
        const out = [];
        const add = (e, id, iv) => { const key = dir + id + (e.label || ''); if (seen.has(key)) return; seen.add(key); out.push({ e, id, inView: iv }); };
        geo.edges.forEach(e => { if (dir === 'up' && e.to === nid) add(e, e.from, true); if (dir === 'down' && e.from === nid) add(e, e.to, true); });
        viewEdges(V[cur]).forEach((e, i) => { const e2 = V[cur].render === 'sequence' ? { ...e, step: i + 1 } : e; if (dir === 'up' && e.to === nid) add(e2, e.from, true); if (dir === 'down' && e.from === nid) add(e2, e.to, true); });
        (D.edges || []).forEach(e => { if (dir === 'up' && e.to === nid) add(e, e.from, inView.has(e.from)); if (dir === 'down' && e.from === nid) add(e, e.to, inView.has(e.to)); });
        return out;
      };
      const ups = collect('up'), downs = collect('down'), srcs = srcList(n);
      const child = childOf(nid), canOpen = child && child !== cur;
      const vIn = viewsWith(nid).filter(v => v.id !== cur);
      const by = n.author ? `<span>·</span>${authorChip(n.author)}` : ext ? '<span class="origin">· author unknown</span>' : '';
      const tabs = [['what', 'What'], ['when', 'When'], ['how', 'How'], ['links', 'Links', ups.length + downs.length]];
      if (!tabs.some(t => t[0] === tab)) tab = 'what';
      const text = (h4, body, key) => body ? `<h4>${h4}</h4><ul class="detail-bullets">${detailBullets(body).map(b => `<li title="${esc(b)}">${inline(b)}</li>`).join('')}</ul>` : `<h4>${h4}</h4><div class="pnone">Not written yet — add <code>${key}</code> to this node in the map model.</div>`;
      const verbs = (n.verbs || []).length ? `<div class="pverbs">${n.verbs.map(v => { const vid = N[nid + ':' + v] ? nid + ':' + v : null; return `<${vid ? `button data-n="${esc(vid)}"` : 'span'} class="pverb" style="--c:${c}">${esc(v)}</${vid ? 'button' : 'span'}>`; }).join('')}</div>` : '';
      const srcHtml = srcs.length ? '<ul class="source-list">' + srcs.map(s => `<li class="src">${srcHref(s) ? `<a href="${esc(srcHref(s))}" title="Open ${esc(sb ? srcLabel(s) : base + s)}"${sb ? ' target="_blank" rel="noopener"' : ''}>${esc(srcLabel(s))}</a>` : `<span>${esc(s)}</span>`}<button class="ibtn sm" data-copy="${esc(sb ? srcLabel(s) : base + s)}" title="Copy path" aria-label="Copy path">⧉</button></li>`).join('') + '</ul>' : '<div class="rel-none">No source listed</div>';
      const bodies = {
        what: text('What it does', n.what, 'what') + verbs,
        when: text('When it triggers', n.when, 'when'),
        how: text('How it works', n.how, 'how'),
        links: `<div class="links"><div><h4>Upstream <span>${ups.length}</span></h4>${relRows(ups, 'up')}</div><div><h4>Downstream <span>${downs.length}</span></h4>${relRows(downs, 'down')}</div>
          <div><h4>Source <span>${srcs.length}</span></h4>${srcHtml}${vIn.length ? `<h4 style="margin-top:10px">Also in <span>${vIn.length}</span></h4><ul class="pviews">${vIn.map(v => `<li><button class="pview" data-v="${esc(v.id)}" data-sel="${esc(nid)}">${esc(shortT(v.title || v.id))}</button></li>`).join('')}</ul>` : ''}</div></div>`,
      };
      panel.innerHTML = `<div class="ph" style="--c:${c}">
          <span class="big" style="background:${c}" aria-hidden="true"><svg viewBox="0 0 16 16" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${SIGIL[k]}</svg></span>
          <div class="pt"><h3>${esc(n.label || nid)}</h3><small><span>${esc(KIND[k][1])}</span><span class="vis ${pub ? 'pub' : ext ? 'ext' : ''}">${pub ? 'PUBLIC' : ext ? 'EXTERNAL' : 'INTERNAL'}</span>${by}${n.origin ? `<span class="origin">${esc(n.origin)}</span>` : ''}</small></div>
          <div class="acts">${canOpen ? `<button class="obtn" data-open="${esc(child)}" style="--c:${c}">⤢ Open ${esc(shortT(V[child].title || child))} <span>${(V[child].nodeIds || []).length} nodes · Enter</span></button>` : ''}<button class="ibtn x" data-close title="Close (Esc)" aria-label="Close details">×</button></div>
        </div>
        <div class="ptabs" role="tablist" aria-label="Details">${tabs.map(t => `<button class="ptab" role="tab" id="pt-${t[0]}" data-tab="${t[0]}" aria-selected="${t[0] === tab}" aria-controls="m-pbody">${t[1]}${t[2] != null ? `<em>${t[2]}</em>` : ''}</button>`).join('')}
          <span class="pnav"><button class="ibtn sm" data-step="-1" title="Previous ([)" aria-label="Previous tab">‹</button><button class="ibtn sm" data-step="1" title="Next (])" aria-label="Next tab">›</button></span></div>
        <div class="pbody" id="m-pbody" role="tabpanel" aria-labelledby="pt-${tab}">${bodies[tab]}</div>`;
      panel.hidden = false;
      panel.querySelectorAll('.clamp').forEach(el => { if (el.scrollHeight > el.clientHeight + 2) el.insertAdjacentHTML('afterend', '<button class="morebtn" data-more>Show all</button>'); });
    }
    const TABS = ['what', 'when', 'how', 'links'];
    const setTab = t => { tab = t; try { localStorage.setItem('visual-tab', t); } catch (_) {} if (sel) renderPanel(sel); };

    /* navigation */
    function setHash(replace) {
      const p = new URLSearchParams(); p.set('view', cur); if (sel) p.set('node', sel);
      ['theme', 'check', 'shot'].forEach(k => Q.get(k) && p.set(k, Q.get(k)));
      const h = '#' + p.toString();
      if (location.hash === h) return;
      if (replace) history.replaceState(null, '', h); else history.pushState(null, '', h);
    }
    async function go(vid, how = {}) {
      if (!V[vid] || busy) return;
      if (vid === cur) { if (how.select) select(how.select); return; }
      busy = true; togglePill(false);
      const prev = cur, via = how.via;
      let mode = 'jump';
      if (prev && chain(vid).includes(prev) || how.via) mode = 'in';
      else if (prev && chain(prev).includes(vid)) mode = 'out';
      if (stack.includes(vid)) stack = stack.slice(0, stack.indexOf(vid) + 1);
      else if (mode === 'in' && prev) stack = [...stack, vid];
      else stack = chain(vid);
      if (prev && !reduce()) {
        if (mode === 'in' && via && geo.byId[via]) { const n = geo.byId[via]; await cam.animate(cam.zoomTo({ x: n.x, y: n.y, w: n.w, h: n.h }, 1.1), 420); }
        else await cam.animate({ k: cam.s.k * (mode === 'out' ? 0.6 : 1) }, mode === 'out' ? 260 : 1);
        stage.classList.add('fading'); await sleep(130);
      }
      mount(vid);
      const fitS = startView();
      if (prev && !reduce()) {
        if (mode === 'in') cam.set({ ...fitS, k: fitS.k * 0.55 });
        else if (mode === 'out') { const back = geo.nodes.find(n => childOf(n.id) === prev); cam.set(back ? cam.zoomTo({ x: back.x, y: back.y, w: back.w, h: back.h }, 1.1) : { ...fitS, k: fitS.k * 1.6 }); }
        else cam.set(fitS);
        stage.classList.remove('fading');
        await cam.animate(fitS, mode === 'jump' ? 1 : 460);
      } else { cam.set(fitS); stage.classList.remove('fading'); }
      cam.touched = false;
      if (mode === 'out') { const back = geo.nodes.find(n => childOf(n.id) === prev); if (back) flash(back.id); }
      if (how.select) select(how.select, { reveal: true });
      setHash(how.replace);
      busy = false;
    }
    /* where the camera starts: fit on a desk; on a phone a readable zoom from the top-left corner */
    function startView() {
      const f = cam.fitState();
      if (innerWidth > 820 || f.k >= 0.6) return f;
      const [W, H] = cam.size(), k = 0.6, b = geo.bounds;
      return { k, cx: b.x + (W / 2 - 12) / k, cy: b.y + (H / 2 - 56) / k };
    }
    const open = nid => { const c = childOf(nid); if (c && c !== cur) go(c, { via: nid }); else status('No inner view for this node'); };
    const up = () => { const p = stack.length > 1 ? stack[stack.length - 2] : V[cur].parent; if (p) go(p); else status('Already at the top'); };
    function flash(nid) { const g = svg.querySelector(`.node[data-id="${CSS.escape(nid)}"]`); if (!g) return; g.classList.add('flash'); setTimeout(() => g.classList.remove('flash'), 1400); }
    const findNode = nid => { if (geo.byId[nid]) return select(nid); const vs = viewsWith(nid); const v = vs.find(x => chain(x.id).includes(cur)) || vs[0]; if (v) go(v.id, { select: nid }); };

    /* events */
    stage.addEventListener('click', e => {
      const g = e.target.closest('.node');
      if (g) return select(g.dataset.id);
      if (e.target.closest('#m-pillbtn')) return togglePill();
      if (e.target.closest('#m-lfold')) { legendFolded = !legendFolded; try { localStorage.setItem('visual-legend', legendFolded ? '0' : '1'); } catch (_) {} renderLegend(); if (!cam.touched) cam.set(startView()); return; }
      const bv = e.target.closest('.vpop [data-v], .empty-view [data-v]'); if (bv) return go(bv.dataset.v);
      if (!e.target.closest('.ctl, .minimap, .vpill, .m-legend, .hint')) { togglePill(false); deselect(); }
    });
    stage.addEventListener('dblclick', e => { const g = e.target.closest('.node'); if (g) { e.preventDefault(); open(g.dataset.id); } });
    stage.addEventListener('keydown', e => { const g = e.target.closest && e.target.closest('.node'); if (!g) return; if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); sel === g.dataset.id ? open(g.dataset.id) : select(g.dataset.id); } });
    stage.addEventListener('pointerover', e => { const g = e.target.closest('.node'); if (!g) return; svg.querySelectorAll('.edge-g').forEach(x => x.classList.toggle('hov', x.dataset.from === g.dataset.id || x.dataset.to === g.dataset.id)); });
    stage.addEventListener('pointerout', e => { if (e.target.closest('.node')) svg.querySelectorAll('.edge-g.hov').forEach(x => x.classList.remove('hov')); });
    $('m-ctl').addEventListener('click', e => { const z = e.target.closest('button')?.dataset.z; if (!z) return;
      if (z === 'in') cam.zoomAt(1.4, null, null, true); else if (z === 'out') cam.zoomAt(1 / 1.4, null, null, true); else if (z === 'fit') cam.fit(); else if (z === 'one') cam.actual(); else if (z === 'up') up(); else if (z === 'flow') setFlow(!stage.classList.contains('flowing')); });
    function setFlow(on) { stage.classList.toggle('flowing', on); $('m-flow').classList.toggle('on', on); $('m-flow').setAttribute('aria-pressed', on); try { localStorage.setItem('visual-flow', on ? '1' : '0'); } catch (_) {} }
    { let f = null; try { f = localStorage.getItem('visual-flow'); } catch (_) {} setFlow(f ? f === '1' : !matchMedia('(prefers-reduced-motion: reduce)').matches); }
    const closeHelp = () => { $('m-helpbox').hidden = true; $('m-help').setAttribute('aria-expanded', 'false'); };
    const closeExport = () => { $('m-export-pop').hidden = true; $('m-export').setAttribute('aria-expanded', 'false'); };
    panel.addEventListener('click', e => {
      const t = e.target;
      const tb = t.closest('[data-tab]'); if (tb) return setTab(tb.dataset.tab);
      const st = t.closest('[data-step]'); if (st) return setTab(TABS[(TABS.indexOf(tab) + +st.dataset.step + TABS.length) % TABS.length]);
      const mb = t.closest('[data-more]'); if (mb) { mb.previousElementSibling.classList.add('open'); mb.remove(); }
    });
    document.addEventListener('click', e => {
      const t = e.target;
      if (t.closest('[data-close]')) return deselect();
      const ob = t.closest('[data-open]'); if (ob) return go(ob.dataset.open, { via: sel });
      const pv = t.closest('.pview'); if (pv) return go(pv.dataset.v, { select: pv.dataset.sel });
      const rn = t.closest('#m-panel [data-n]'); if (rn) return findNode(rn.dataset.n);
      const cv = t.closest('#m-crumbs [data-v], #m-tree [data-v]'); if (cv) { if (innerWidth <= 820) setTree(false); return go(cv.dataset.v); }
      const cp = t.closest('[data-copy]'); if (cp) { navigator.clipboard && navigator.clipboard.writeText(cp.dataset.copy).then(() => status('Path copied'), () => status(cp.dataset.copy)); return; }
      if (!t.closest('.menu')) closeExport();
      if (!t.closest('#m-helpbox, #m-help')) closeHelp();
    });
    $('m-outline').addEventListener('click', () => setTree(!document.body.classList.contains('tree-open')));
    if (innerWidth > 1180 && views.length > 1) setTree(true);
    $('m-help').addEventListener('click', () => { const on = $('m-helpbox').hidden; $('m-helpbox').hidden = !on; $('m-help').setAttribute('aria-expanded', on); });
    $('m-theme').addEventListener('click', toggleTheme);
    $('m-export').addEventListener('click', () => { const on = $('m-export-pop').hidden; $('m-export-pop').hidden = !on; $('m-export').setAttribute('aria-expanded', on); });
    $('m-export-pop').addEventListener('click', e => { const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return; closeExport(); exportView(x); });

    /* ⌘K command box: nodes and views, Enter jumps */
    const nodeIdx = nodes.map(n => ({ n, hay: [n.label, n.id, (n.verbs || []).join(' '), n.what, n.kind, n.author, ((D.authors || {})[n.author] || {}).name, n.origin].join(' ').toLowerCase() }));
    const viewIdx = views.map(v => ({ v, hay: [v.title, v.id, v.caption].join(' ').toLowerCase() }));
    const pal = $('m-pal'), q = $('m-q'), res = $('m-res');
    let hits = [], hi = 0;
    const mark = (s, words) => { let out = esc(s); words.filter(w => w.length > 1).forEach(w => { out = out.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); }); return out; };
    const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
    function drawHits() {
      const qs = q.value.trim().toLowerCase(), words = qs.split(/\s+/).filter(Boolean);
      if (!qs) { // empty query: the views you can jump to, starting from where you are
        hits = [...kidsOf(cur), ...views.filter(v => v.id !== cur && !kidsOf(cur).includes(v))].slice(0, 8).map(v => ({ t: 'v', v }));
      } else {
        const starts = s => String(s || '').toLowerCase().startsWith(qs) ? 0 : 1;
        const ns = nodeIdx.filter(x => words.every(w => x.hay.includes(w))).sort((a, b) => starts(a.n.label) - starts(b.n.label) || (geo.byId[b.n.id] ? 1 : 0) - (geo.byId[a.n.id] ? 1 : 0)).slice(0, 7).map(x => ({ t: 'n', n: x.n }));
        const vs = viewIdx.filter(x => words.every(w => x.hay.includes(w))).slice(0, 5).map(x => ({ t: 'v', v: x.v }));
        hits = [...ns, ...vs];
      }
      hi = Math.min(hi, Math.max(0, hits.length - 1));
      if (!hits.length) {
        const near = nodes.map(n => [n, lev(qs, String(n.label).toLowerCase().replace(/^\//, '').slice(0, qs.length + 2))]).sort((a, b) => a[1] - b[1])[0];
        res.innerHTML = `<div class="none"><div aria-hidden="true">⌕</div><h4>Nothing called “${esc(q.value.trim())}”</h4>${near && near[1] <= Math.max(2, qs.length / 3) ? `Did you mean <button data-fill="${esc(near[0].label)}">${esc(near[0].label)}</button>?` : 'Try a skill, verb, script or view name.'}</div>`;
        return;
      }
      let html = '', last = '';
      hits.forEach((h, i) => {
        const grp = !qs ? 'Views' : h.t === 'n' ? 'Nodes' : 'Views';
        if (grp !== last) { html += `<div class="gt">${grp}</div>`; last = grp; }
        if (h.t === 'n') { const k = kindOf(h.n.kind, true), vs = viewsWith(h.n.id), here = geo.byId[h.n.id];
          html += `<button class="fr${i === hi ? ' on' : ''}" role="option" aria-selected="${i === hi}" data-i="${i}"><i style="background:var(--${KIND[k][0]})"></i><b>${mark(h.n.label, words)}</b><span>${esc(KIND[k][1])} · ${here ? 'this view' : esc(vs.map(v => shortT(v.title || v.id)).slice(0, 2).join(', ') || 'no view')}</span></button>`; }
        else html += `<button class="fr${i === hi ? ' on' : ''}" role="option" aria-selected="${i === hi}" data-i="${i}"><i style="background:var(--accent)"></i><b>${mark(h.v.title || h.v.id, words)}</b><span>${(h.v.nodeIds || []).length} nodes${h.v.id === cur ? ' · here' : ''}</span></button>`;
      });
      res.innerHTML = html;
      const on = res.querySelector('.fr.on'); on && on.scrollIntoView({ block: 'nearest' });
    }
    const openPal = () => { closeHelp(); closeExport(); pal.hidden = false; q.value = ''; hi = 0; drawHits(); q.focus(); };
    const closePal = () => { pal.hidden = true; q.blur(); };
    const pickHit = h => { if (!h) return; closePal(); if (h.t === 'n') findNode(h.n.id); else go(h.v.id); };
    q.addEventListener('input', () => { hi = 0; drawHits(); });
    q.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { hi = Math.min(hits.length - 1, hi + 1); drawHits(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); drawHits(); e.preventDefault(); }
      else if (e.key === 'Enter') { pickHit(hits[hi]); e.preventDefault(); }
      else if (e.key === 'Escape') { closePal(); e.preventDefault(); }
      e.stopPropagation();
    });
    res.addEventListener('click', e => { const f = e.target.closest('[data-fill]'); if (f) { q.value = f.dataset.fill; hi = 0; drawHits(); q.focus(); return; } const b = e.target.closest('[data-i]'); if (b) pickHit(hits[+b.dataset.i]); });
    res.addEventListener('pointermove', e => { const b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== hi) { hi = +b.dataset.i; res.querySelectorAll('.fr').forEach(x => { const on = +x.dataset.i === hi; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); }); } });
    pal.addEventListener('click', e => { if (e.target === pal) closePal(); });
    $('m-find').addEventListener('click', openPal);

    /* keyboard */
    document.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); return pal.hidden ? openPal() : closePal(); }
      if ((e.target.matches && e.target.matches('input, textarea')) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === '+' || k === '=') cam.zoomAt(1.4, null, null, true);
      else if (k === '-' || k === '_') cam.zoomAt(1 / 1.4, null, null, true);
      else if (k === '0') cam.fit();
      else if (k === '1') cam.actual();
      else if (k === 'Escape' || k === 'Backspace') { if (!$('m-helpbox').hidden) closeHelp(); else if (!$('m-export-pop').hidden) closeExport(); else if ($('m-vpop') && !$('m-vpop').hidden) togglePill(false); else if (sel) deselect(); else up(); }
      else if (k === 'Enter' && sel) open(sel);
      else if (k === '/') openPal();
      else if (k === '?') $('m-help').click();
      else if (k === 'i' || k === 'I') togglePill();
      else if ((k === '[' || k === ']') && sel) setTab(TABS[(TABS.indexOf(tab) + (k === ']' ? 1 : -1) + TABS.length) % TABS.length]);
      else if (k === 'o' || k === 'O') setTree(!document.body.classList.contains('tree-open'));
      else if (k === 'f' || k === 'F') setFlow(!stage.classList.contains('flowing'));
      else if (k.startsWith('Arrow')) { const d = 80, m = { ArrowLeft: [d, 0], ArrowRight: [-d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[k]; cam.pan(m[0], m[1], true); }
      else return;
      e.preventDefault();
    });
    addEventListener('popstate', () => { const p = new URLSearchParams(location.hash.slice(1)); const v = p.get('view') || rootId; if (v !== cur) go(v, { replace: true, select: p.get('node') || undefined }); else if (p.get('node')) select(p.get('node')); else if (sel) deselect(); });
    // the stage changes size when the details strip opens or the window resizes: keep the zoom, refit only an untouched view
    let rz;
    new ResizeObserver(() => { if (!cam) return; cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (!cam.touched) cam.set(startView()); else cam.apply(); if (sel && geo.byId[sel]) { const n = geo.byId[sel]; cam.reveal({ x: n.x, y: n.y, w: n.w, h: n.h }); } }); }).observe(stage);

    /* export: resolve CSS variables into attributes so the file stands alone */
    function standalone(scale) {
      const clone = svg.cloneNode(true), b = geo.bounds;
      const src = svg.querySelectorAll('*'), dst = clone.querySelectorAll('*');
      const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'visibility'];
      src.forEach((el, i) => { const cs = getComputedStyle(el); props.forEach(p => { const v = cs.getPropertyValue(p); if (v) dst[i].style.setProperty(p, v); }); });
      clone.querySelectorAll('title').forEach(t => t.remove());
      clone.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`); clone.setAttribute('width', b.w * scale); clone.setAttribute('height', b.h * scale);
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      Object.entries({ x: b.x, y: b.y, width: b.w, height: b.h, fill: getComputedStyle(stage).backgroundColor }).forEach(([k2, v]) => bg.setAttribute(k2, v));
      clone.insertBefore(bg, clone.firstChild.nextSibling);
      return new XMLSerializer().serializeToString(clone);
    }
    function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
    function exportView(x) {
      const stem = (D.slug || D.title || 'map').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + cur.replace(/[^a-z0-9]+/gi, '-');
      if (x === 'svg') download(stem + '.svg', new Blob([standalone(1)], { type: 'image/svg+xml' }));
      else if (x === 'png') {
        const img = new Image(), s = standalone(2), b = geo.bounds;
        img.onload = () => { const c = document.createElement('canvas'); c.width = b.w * 2; c.height = b.h * 2; c.getContext('2d').drawImage(img, 0, 0); c.toBlob(bl => download(stem + '.png', bl)); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
      } else if (x === 'link') { navigator.clipboard && navigator.clipboard.writeText(location.href).then(() => status('Link copied'), () => status(location.href)); }
      else if (x === 'json') { const { meta, kind, ...model } = D; download(stem.split('-' + cur)[0] + '.json', new Blob([JSON.stringify(model, null, 2)], { type: 'application/json' })); }
      if (x !== 'link') status('Exported ' + x.toUpperCase());
    }

    /* boot: ghost nodes show until the first view is laid out */
    const boot = () => {
      const p0 = new URLSearchParams(location.hash.slice(1));
      const v0 = V[p0.get('view')] ? p0.get('view') : rootId;
      stack = chain(v0); mount(v0); cam.set(startView()); cam.touched = false;
      $('m-ghosts').remove();
      const n0 = p0.get('node') || (Q.get('shot') && v0 !== rootId ? subjectOf(V[v0]) || (V[v0].nodeIds || [])[0] : null);
      if (n0 && geo.byId[n0]) select(n0, { reveal: false });
      setHash(true);
    };
    if (window.__instant) boot(); else requestAnimationFrame(() => setTimeout(boot, 16));

    window.__mapAudit = () => {
      const out = [], host = document.createElement('div');
      host.style.cssText = 'position:absolute;left:-99999px;top:0;width:2000px;height:2000px;visibility:hidden';
      document.body.appendChild(host);
      const routes = {}, layouts = {}, laneReport = {};
      views.forEach(v => { const L = planOf(v.id); if (L.hub) laneReport[v.id] = L.lanes.map(l => l.title); });
      if (Q.get('optimize')) views.forEach(v => { if (!v.layout && !planOf(v.id).hub) { const r = optimize(v.id); layouts[v.id] = r.pos; layoutCache[v.id] = r.pos; } });
      views.forEach(v => { if (!(v.nodeIds || []).some(i => N[i])) return; const { g, markup } = buildView(v.id); host.innerHTML = markup; out.push(...auditSvg(host.firstChild, g, 'view ' + v.id)); Object.entries(g.stats || {}).forEach(([k, n]) => { routes[k] = (routes[k] || 0) + n; });
        g.edges.filter(e => e.how === 'fallback').forEach(e => (routes.fallbackEdges ||= []).push(`${v.id}: ${e.from}(${e.fs})→${e.to}(${e.ts})`)); });
      host.remove();
      const deep = views.filter(v => v.parent).sort((a, b) => chain(b.id).length - chain(a.id).length || (b.nodeIds || []).length - (a.nodeIds || []).length)[0];
      const laneView = laneReport['factory-build'] ? 'factory-build' : Object.keys(laneReport)[0] || null;
      return { overlaps: out, routes, layouts, lanes: laneReport, checked: views.length + ' views', childView: deep ? deep.id : null, laneView };
    };
  }

  try { (D.kind === 'map' ? renderMap : renderDoc)(); } catch (err) { errors.push('render: ' + err.message); console.error(err); }

  /* ---------- self-check hook for `visual.py check` ---------- */
  if (Q.get('check')) {
    const report = () => {
      let res = { overlaps: [], checked: 0 };
      try {
        if (window.__mapAudit) res = window.__mapAudit();
        else { (window.__geos || []).forEach(([fig, geo, name]) => res.overlaps.push(...auditSvg(fig.querySelector('svg'), geo, 'diagram ' + name))); res.checked = (window.__geos || []).length + ' diagrams'; }
      } catch (err) { errors.push('check: ' + err.message); }
      res.errors = errors;
      const pre = document.createElement('pre'); pre.id = 'visual-check'; pre.hidden = true; pre.textContent = JSON.stringify(res); document.body.appendChild(pre);
    };
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(report, report);
  }
})();
