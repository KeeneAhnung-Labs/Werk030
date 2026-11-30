  /* Geometry: node boxes, ports, orthogonal routes, label slots. */
  function layoutGraph(dg, map) {
    const CG = map ? (dg.mainSteps && !dg.containers ? 38 : 66) : CG0, RG = map ? 44 : RG0; // family borders also need clearance between columns
    const NH = dg.nodeH || 64, pitch = NH + RG;
    const nodes = (dg.nodes || []).map((n, i) => {
      const k = kindOf(n.kind, map);
      const w = n.w || (map ? mapNodeW(n) : NW);
      return { ...n, k, col: n.col ?? i, row: n.row ?? 0, w, h: n.h || NH };
    });
    const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
    const cols = dg.abs ? [] : [...new Set(nodes.map(n => n.col))].sort((a, b) => a - b);
    const colX = {}, colW = {}; let x = 0;
    cols.forEach(c => { colW[c] = Math.max(...nodes.filter(n => n.col === c).map(n => n.w)); });
    for (let c = Math.floor(cols[0] ?? 0); c <= Math.ceil(cols[cols.length - 1] ?? 0); c++) { colX[c] = x; x += (colW[c] || NW) + CG; }
    const cx = c => Number.isInteger(c) ? colX[c] : colX[Math.floor(c)] + (c % 1) * ((colW[Math.floor(c)] || NW) + CG);
    if (dg.abs) nodes.forEach(n => { n.x = n.ax; n.y = n.ay; if (map && n.k === 'm-script') { n.h -= 22; n.y += 11; } });
    else nodes.forEach(n => { n.x = cx(n.col) + ((colW[n.col] || n.w) - n.w) / 2; n.y = n.row * pitch; if (map && n.k === 'm-script') { n.h = NH - 22; n.y += 11; } });
    // decorations hanging on a node's top/bottom border (kind tab, step badge, ⤢ badge, author name tag):
    // ports keep off them, routes and labels treat the name tag as an obstacle
    if (map) nodes.forEach(n => {
      n.decoT = []; n.decoB = [];
      const tab = mapTab(n); if (tab) n.decoT.push([n.x + 12, tab.length * 6.4 + 10]);
      if (n.step) n.decoT.push([n.x - 10, 24]);
      if (n.kids) n.decoT.push([n.x + n.w - 46, 40]);
      if (n.author || n.k === 'm-ext') {
        const A = (D.authors || {})[n.author] || {}, max = n.w - 40;
        let t = n.author ? '@' + n.author : 'unknown';
        while (t.length > 4 && textW(t, 10) * .92 + 42 > max) t = t.slice(0, -2) + '…';
        const w = Math.ceil(textW(t, 10) * .92 + 42);
        n.tag = { x: n.x + n.w - 12 - w, y: n.y + n.h - 9, w, h: 22, text: t, img: A.avatar || '', name: A.name || '' };
        n.decoB.push([n.tag.x - 2, n.tag.w + 4]);
      }
    });
    const tagRects = nodes.filter(n => n.tag).map(n => ({ x: n.tag.x - 2, y: n.tag.y - 2, w: n.tag.w + 4, h: n.tag.h + 6 }));
    // Family frames enclose ordinary cards, so clicks, ports and focus keep their existing owners.
    // Children contribute their entire frame to their parent's bounds, rather than just their cards.
    const familyDefs = dg.containers || [], familyCache = {};
    const frameOf = (f, trail = new Set()) => {
      if (familyCache[f.id]) return familyCache[f.id];
      if (trail.has(f.id)) return null;
      const next = new Set([...trail, f.id]);
      const children = familyDefs.filter(c => c.parent === f.id).map(c => frameOf(c, next)).filter(Boolean);
      const members = (f.nodeIds || []).map(id => byId[id]).filter(Boolean);
      const rects = [...members.map(n => ({x:n.x - 8,y:n.y - 14,w:n.w + 16,h:n.h + 22 + (n.tag ? 14 : 0)})), ...children];
      if (!rects.length) return null;
      const p = 12, x = Math.min(...rects.map(r => r.x)) - p, y = Math.min(...rects.map(r => r.y)) - p - 24;
      return familyCache[f.id] = {...f, x, y, w:Math.max(...rects.map(r => r.x+r.w)) + p - x, h:Math.max(...rects.map(r => r.y+r.h)) + p - y};
    };
    const families = familyDefs.map(f => frameOf(f)).filter(Boolean);
    // intake sources: brand badges stacked left of the node they feed, each with its own short feeds line
    const intake = map ? (dg.intake || []).filter(b => byId[b.to]).map((b, i, all) => {
      const n = byId[b.to], mine = all.filter(o => o.to === b.to), k = mine.indexOf(b), off = k - (mine.length - 1) / 2;
      const cx = n.x - 72, cy = n.y + n.h / 2 + off * 34, py = n.y + n.h / 2 + off * Math.min(16, (n.h - 20) / Math.max(1, mine.length - 1));
      const ex = n.x - 38 + Math.abs(off) * 6; // nested elbows: an outer badge turns nearer the card, so lines never cross
      return { ...b, cx, cy, r: 14, pts: simplify([[cx + 15, cy], [ex, cy], [ex, py], [n.x, py]]) };
    }) : [];
    intake.forEach(b => tagRects.push({ x: b.cx - b.r - 4, y: b.cy - b.r - 4, w: 2 * b.r + 8, h: 2 * b.r + 8 }));
    /* ---- routing: one orthogonal route per edge, no shared trunks ----
       Ported in approach from archify's router (MIT): renderers/shared/route-quality.mjs
       shortestOrthogonalGridRoute + renderers/architecture/routing.mjs. Each edge gets its own
       port, spread along the node side in the order its far end lies; then a sparse orthogonal
       visibility grid (node edges ± clearance, endpoint stubs, gap centre lines, earlier routes
       ± separation) is searched with Dijkstra, carrying the incoming direction so turns cost a
       bend penalty. Earlier routes may never be overlapped and are crossed only when no clean
       route exists; earlier labels are obstacles, so later routes keep clear of them. */
    const edges = (dg.edges || []).filter(e => byId[e.from] && byId[e.to] && e.from !== e.to).map(e => ({ ...e, s: byId[e.from], t: byId[e.to] }));
    // fixed edges arrive with their route already drawn (the hub comb); the router works around them
    // a loop back out of a family runs under the frames: out the source's right side, down past every
    // frame and card it would cut through, left along the bottom, and up into the target's bottom
    const inFam = n => families.filter(f => n.x >= f.x && n.x + n.w <= f.x + f.w && n.y >= f.y && n.y + n.h <= f.y + f.h);
    edges.filter(e => map && e.back && !e.fixed && (inFam(e.s).length || inFam(e.t).length)).forEach((e, k) => {
      const { s, t } = e, sy = s.y + s.h / 2;
      const xr = Math.max(s.x + s.w + 22, ...inFam(s).map(f => f.x + f.w + 14)) + k * 10;
      const tx = t.tag ? Math.max(t.x + 12, (t.x + t.tag.x - 2) / 2) : t.x + t.w / 2, ty = t.y + t.h + (t.kids ? 8 : 0);
      const span = nodes.filter(n => n.x < xr && n.x + n.w > tx), yb = Math.max(...[...inFam(s), ...inFam(t)].map(f => f.y + f.h), ...span.map(n => n.y + n.h + (n.tag ? 22 : 8))) + 24 + k * 10;
      e.fixed = [[s.x + s.w, sy], [xr, sy], [xr, yb], [tx, yb], [tx, ty]]; e.under = true;
    });
    const free = edges.filter(e => !e.fixed);
    edges.filter(e => e.fixed).forEach(e => { e.pts = e.fixed; e.p1 = e.pts[0]; e.p2 = e.pts[e.pts.length - 1]; e.fs = 'R'; e.ts = e.under ? 'B' : 'L'; e.stubs = []; e.how = e.under ? 'under' : 'comb'; });
    const sides = {};
    const pushSide = (n, side, e, other) => ((sides[n.id + '|' + side] ||= []).push({ e, other, n }));
    free.forEach(e => {
      const { s, t } = e, sc = s.x + s.w / 2, tc = t.x + t.w / 2, sy = s.y + s.h / 2, ty = t.y + t.h / 2;
      const gapX = tc > sc ? t.x - (s.x + s.w) : s.x - (t.x + t.w);
      if (gapX > 24) { e.fs = tc > sc ? 'R' : 'L'; e.ts = tc > sc ? 'L' : 'R'; }
      else { e.fs = ty >= sy ? 'B' : 'T'; e.ts = ty >= sy ? 'T' : 'B'; }
    });
    // a side holds only as many ports as fit 14px apart; the steepest extras move to the top/bottom side
    const sideSpan = (n, side) => { // longest stretch of a top/bottom border free of decorations
      const decos = side === 'T' ? n.decoT : side === 'B' ? n.decoB : null;
      if (!decos || !decos.length) return null;
      let spans = [[n.x + 8, n.x + n.w - 8]];
      decos.forEach(([dx, dw]) => { spans = spans.flatMap(([a, b]) => { const c = dx - 8, d = dx + dw + 8; if (d <= a || c >= b) return [[a, b]]; return [[a, c], [d, b]].filter(([p, q]) => q - p > 0); }); });
      const best = spans.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0];
      return best && best[1] - best[0] >= 24 ? best : null;
    };
    const PORT = 14, cap = (n, side) => { const sp = sideSpan(n, side); return Math.max(1, Math.floor(((side === 'L' || side === 'R') ? n.h : sp ? sp[1] - sp[0] : n.w) * 0.84 / PORT)); };
    for (let pass = 0; pass < 2; pass++) nodes.forEach(n => {
      ['R', 'L'].forEach(side => {
        const mine = free.filter(e => (e.s === n && e.fs === side) || (e.t === n && e.ts === side));
        const over = mine.length - cap(n, side); if (over <= 0) return;
        const far = e => { const o = e.s === n ? e.t : e.s; return (o.y + o.h / 2) - (n.y + n.h / 2); };
        mine.sort((a, b) => Math.abs(far(b)) - Math.abs(far(a))).slice(0, over).forEach(e => {
          const ns = far(e) < 0 ? 'T' : 'B';
          if (e.s === n) e.fs = ns; else e.ts = ns;
        });
      });
    });
    free.forEach(e => { pushSide(e.s, e.fs, e, e.t); pushSide(e.t, e.ts, e, e.s); });
    Object.entries(sides).forEach(([key, list]) => {
      const side = key.split('|').pop(), vertical = side === 'L' || side === 'R';
      const n = list[0].n;
      // order ports by where the far end lies, so neighbouring routes do not cross at the node
      list.sort((a, b) => vertical ? (a.other.y - b.other.y) || ((side === 'R' ? -1 : 1) * (a.other.x - b.other.x))
        : (a.other.x - b.other.x) || ((side === 'B' ? -1 : 1) * (a.other.y - b.other.y)));
      const sp = vertical ? null : sideSpan(n, side);
      const len = vertical ? n.h : sp ? sp[1] - sp[0] : n.w, mid = sp ? (sp[0] + sp[1]) / 2 : n.x + n.w / 2;
      const gap = Math.min(vertical ? 16 : 26, (len * 0.84) / Math.max(1, list.length));
      list.forEach((it, i) => {
        const off = (i - (list.length - 1) / 2) * gap;
        const p = side === 'R' ? [n.x + n.w, n.y + n.h / 2 + off] : side === 'L' ? [n.x, n.y + n.h / 2 + off]
          : side === 'T' ? [mid + off, n.y] : [mid + off, n.y + n.h];
        if (it.n === it.e.s && it.e.fs === side) it.e.p1 = p; else it.e.p2 = p;
      });
    });
    const C = map ? 16 : 12, STUB = dg.mainSteps ? C : C + 6, SEP = 10, BEND = map ? 60 : 26, CROSS = 900; // maps: 16 px clear of other nodes, few bends
    const OUT = { R: [1, 0], L: [-1, 0], T: [0, -1], B: [0, 1] };
    const nodeRects = nodes.map(n => ({ x: n.x, y: n.y, w: n.w, h: n.h }));
    const gapLinesX = [], gapLinesY = [];
    if (dg.abs) {
      (dg.lanes || []).forEach(l => gapLinesX.push(l.x - (dg.laneGap || 32) / 2, l.x + 8, l.x + l.w - 8, l.x + l.w + (dg.laneGap || 32) / 2));
      nodes.forEach(n => gapLinesY.push(n.y - RG / 2, n.y + n.h + RG / 2));
    } else {
      Object.keys(colX).map(Number).forEach(c => gapLinesX.push(colX[c] - CG / 2, colX[c] + (colW[c] || NW) + CG / 2));
      [...new Set(nodes.map(n => n.y))].forEach(y => gapLinesY.push(y - RG / 2, y + NH + RG / 2));
    }
    const routed = [], reserved = [];
    const segsOf = pts => pts.slice(0, -1).map((a, i) => [a, pts[i + 1]]);
    const inRect = (p, r) => p[0] > r.x && p[0] < r.x + r.w && p[1] > r.y && p[1] < r.y + r.h;
    const segHitsRect = (a, b, r) => { const x1 = Math.min(a[0], b[0]), x2 = Math.max(a[0], b[0]), y1 = Math.min(a[1], b[1]), y2 = Math.max(a[1], b[1]); return x2 > r.x && x1 < r.x + r.w && y2 > r.y && y1 < r.y + r.h; };
    const colinear = (a, b, c, d) => {
      if (a[0] === b[0] && c[0] === d[0] && Math.abs(a[0] - c[0]) < SEP - 1) return Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1])) - Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])) > 0;
      if (a[1] === b[1] && c[1] === d[1] && Math.abs(a[1] - c[1]) < SEP - 1) return Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) - Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])) > 0;
      return false;
    };
    const onSegInterior = (p, a, b) => (a[0] === b[0] && Math.abs(p[0] - a[0]) < 0.5 && p[1] > Math.min(a[1], b[1]) && p[1] < Math.max(a[1], b[1]))
      || (a[1] === b[1] && Math.abs(p[1] - a[1]) < 0.5 && p[0] > Math.min(a[0], b[0]) && p[0] < Math.max(a[0], b[0]));
    function gridRoute(e, allowCross, win) {
      const st = [e.p1[0] + OUT[e.fs][0] * STUB, e.p1[1] + OUT[e.fs][1] * STUB];
      const en = [e.p2[0] + OUT[e.ts][0] * STUB, e.p2[1] + OUT[e.ts][1] * STUB];
      const W = win ? { x: Math.min(st[0], en[0]) - win, y: Math.min(st[1], en[1]) - win, x2: Math.max(st[0], en[0]) + win, y2: Math.max(st[1], en[1]) + win } : null;
      const obs = [...nodeRects.map(r => ({ x: r.x - C, y: r.y - C, w: r.w + 2 * C, h: r.h + 2 * C })), ...tagRects, ...reserved.map(r => ({ x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }))];
      const avoid = [...routed.flatMap(r => segsOf(r.pts)), ...free.filter(o => o !== e && !routed.includes(o)).flatMap(o => o.stubs || [])];
      const xs = new Set([st[0], en[0], ...gapLinesX]), ys = new Set([st[1], en[1], ...gapLinesY]);
      obs.forEach(r => { xs.add(r.x - 1); xs.add(r.x + r.w + 1); ys.add(r.y - 1); ys.add(r.y + r.h + 1); });
      avoid.forEach(([a, b]) => { if (a[0] === b[0]) { xs.add(a[0]); xs.add(a[0] - SEP); xs.add(a[0] + SEP); } else { ys.add(a[1]); ys.add(a[1] - SEP); ys.add(a[1] + SEP); } });
      const keep = new Set([st[0], en[0], st[1], en[1]]);
      avoid.forEach(([a, b]) => { if (a[0] === b[0]) keep.add(a[0]); else keep.add(a[1]); }); // a route's own line is never merged away
      const co = vals => vals.filter(v => !W || keep.has(v) || true).sort((a, b) => a - b).filter((v, i, s) => i === 0 || keep.has(v) || v - s[i - 1] >= 5);
      let X = co([...xs]), Y = co([...ys]);
      if (W) { X = X.filter(v => keep.has(v) || (v >= W.x && v <= W.x2)); Y = Y.filter(v => keep.has(v) || (v >= W.y && v <= W.y2)); }
      const nx = X.length, ny = Y.length, N = nx * ny;
      const ok = new Uint8Array(N), crossAt = new Uint8Array(N);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const p = [X[i], Y[j]];
        if (obs.some(r => inRect(p, r))) continue;
        const onAv = avoid.some(([a, b]) => onSegInterior(p, a, b));
        if (onAv && !allowCross) continue;
        ok[i * ny + j] = 1; crossAt[i * ny + j] = onAv ? 1 : 0;
      }
      const ix = v => X.indexOf(v), iy = v => Y.indexOf(v);
      const s0 = ix(st[0]) * ny + iy(st[1]), t0 = ix(en[0]) * ny + iy(en[1]);
      if (!ok[s0] || !ok[t0]) return null;
      const passable = (i1, j1, i2, j2) => {
        const a = [X[i1], Y[j1]], b = [X[i2], Y[j2]];
        if (obs.some(r => segHitsRect(a, b, { x: r.x + .5, y: r.y + .5, w: r.w - 1, h: r.h - 1 }))) return false;
        return !avoid.some(([c, d]) => colinear(a, b, c, d));
      };
      // Dijkstra over (cell, incoming direction)
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]], dist = new Float64Array(N * 4).fill(Infinity), prev = new Int32Array(N * 4).fill(-1);
      const heap = [], hpush = (k, d) => { heap.push([d, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
      const hpop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
      const d0 = DIRS.findIndex(d => d[0] === OUT[e.fs][0] && d[1] === OUT[e.fs][1]);
      const dEnd = DIRS.findIndex(d => d[0] === -OUT[e.ts][0] && d[1] === -OUT[e.ts][1]);
      dist[s0 * 4 + d0] = 0; hpush(s0 * 4 + d0, 0);
      let best = -1;
      while (heap.length) {
        const [d, k] = hpop(); if (d > dist[k]) continue;
        const cell = k >> 2, dir = k & 3;
        if (cell === t0) { best = k; if (dir === dEnd) break; continue; }
        const i = Math.floor(cell / ny), j = cell % ny;
        for (let nd = 0; nd < 4; nd++) {
          if ((nd ^ 1) === dir && ((nd >> 1) === (dir >> 1))) continue; // no reversal
          const i2 = i + DIRS[nd][0], j2 = j + DIRS[nd][1];
          if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny) continue;
          const c2 = i2 * ny + j2; if (!ok[c2] || !passable(i, j, i2, j2)) continue;
          let w = Math.abs(X[i2] - X[i]) + Math.abs(Y[j2] - Y[j]) + (nd === dir ? 0 : BEND) + (crossAt[c2] ? CROSS : 0);
          if (c2 === t0 && nd !== dEnd) w += BEND;
          const k2 = c2 * 4 + nd; if (d + w < dist[k2]) { dist[k2] = d + w; prev[k2] = k; hpush(k2, d + w); }
        }
      }
      if (best < 0) return null;
      const cells = []; for (let k = best; k >= 0; k = prev[k]) { cells.push(k >> 2); if (k === s0 * 4 + d0) break; }
      const pts = [e.p1, ...cells.reverse().map(c => [X[Math.floor(c / ny)], Y[c % ny]]), e.p2];
      return simplify(pts);
    }
    function simplify(pts) {
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i], a = out[out.length - 1];
        if (Math.abs(p[0] - a[0]) < .01 && Math.abs(p[1] - a[1]) < .01) continue;
        if (out.length > 1) { const b = out[out.length - 2]; if ((b[0] === a[0] && a[0] === p[0]) || (b[1] === a[1] && a[1] === p[1])) out.pop(); }
        out.push(p);
      }
      return out;
    }
    function fallback(e) { // last resort: a plain elbow
      const st = [e.p1[0] + OUT[e.fs][0] * STUB, e.p1[1] + OUT[e.fs][1] * STUB], en = [e.p2[0] + OUT[e.ts][0] * STUB, e.p2[1] + OUT[e.ts][1] * STUB];
      const horiz = e.fs === 'R' || e.fs === 'L', mid = horiz ? (st[0] + en[0]) / 2 : (st[1] + en[1]) / 2;
      return simplify(horiz ? [e.p1, st, [mid, st[1]], [mid, en[1]], en, e.p2] : [e.p1, st, [st[0], mid], [en[0], mid], en, e.p2]);
    }
    // labels: on the edge's own segment, in free space — never across another route, node, or label
    const placed = [];
    function placeLabel(e) {
      if (!e.label && e.step == null) return;
      const full = map ? fit(e.label || '', 10.5, e.under ? 320 : 170) : fit((e.step != null ? e.step + ' · ' : '') + (e.label || ''), 10, 150);
      const tries = [full]; if (e.step != null && e.label && !dg.abs) tries.push(map ? '' : String(e.step));
      const segs = segsOf(e.pts).map((s, i) => ({ a: s[0], b: s[1], i, l: Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]), h: s[0][1] === s[1][1] }));
      const order = [...segs].sort((p, q) => (q.h - p.h) * 40 + (q.l - p.l));
      for (const text of tries) {
        const pill = map && e.step != null, w = map ? (text ? textW(text, 10.5) * .92 + 18 : 0) + (pill ? (text ? 20 : 22) : 0) : textW(text, 10) + 12, hgt = map ? 20 : 18;
        for (const sg of order) {
          if (sg.h && sg.l < w + 10) continue;
          if (!sg.h && sg.l < hgt + 14) continue;
          for (const f of [.5, .32, .68, .2, .8]) {
            const lx = sg.a[0] + (sg.b[0] - sg.a[0]) * f, ly = sg.a[1] + (sg.b[1] - sg.a[1]) * f;
            const box = { x: lx - w / 2, y: ly - hgt / 2, w, h: hgt };
            const grow = { x: box.x - 3, y: box.y - 3, w: box.w + 6, h: box.h + 6 };
            if (nodeRects.some(r => hit({ x: r.x - STUB - 4, y: r.y - STUB - 4, w: r.w + 2 * STUB + 8, h: r.h + 2 * STUB + 8 }, box))) continue; // keep port stubs free
            if (tagRects.some(r => hit(r, grow))) continue;
            if (placed.some(r => hit(r, grow))) continue;
            if (routed.some(r => r !== e && segsOf(r.pts).some(([a, b]) => segHitsRect(a, b, grow)))) continue;
            if (segs.some(s2 => s2.i !== sg.i && segHitsRect(s2.a, s2.b, box))) continue;
            placed.push(box); reserved.push(grow); e.lbl = { ...box, text, step: map ? e.step : null, short: text !== full }; return;
          }
        }
      }
    }
    let stats = {};
    free.forEach(e => { // every port's stub is reserved before routing starts
      const st = [e.p1[0] + OUT[e.fs][0] * STUB, e.p1[1] + OUT[e.fs][1] * STUB], en = [e.p2[0] + OUT[e.ts][0] * STUB, e.p2[1] + OUT[e.ts][1] * STUB];
      e.stubs = [[e.p1, st], [en, e.p2]];
    });
    const runRouting = order => {
      routed.length = 0; reserved.length = 0; placed.length = 0; stats = {};
      (dg.blocks || []).forEach(b => { reserved.push(b); placed.push(b); }); // lane headers and arrows stay clear
      edges.filter(e => e.fixed).forEach(e => { routed.push(e); if (e.under) { placeLabel(e); stats.under = (stats.under || 0) + 1; return; } if (e.lbl) { placed.push(e.lbl); reserved.push({ x: e.lbl.x - 3, y: e.lbl.y - 3, w: e.lbl.w + 6, h: e.lbl.h + 6 }); } stats.comb = (stats.comb || 0) + 1; });
      order.forEach(e => {
        let how = 'grid'; e.lbl = null; e.pts = gridRoute(e, false, 320) || gridRoute(e, false, 0);
        if (!e.pts) { how = 'cross'; e.pts = gridRoute(e, true, 0); } if (!e.pts) { how = 'fallback'; e.pts = fallback(e); }
        stats[how] = (stats[how] || 0) + 1; e.how = how;
        routed.push(e); placeLabel(e);
      });
      return (stats.cross || 0) + (stats.fallback || 0);
    };
    let order = [...free].sort((a, b) => (Math.abs(a.p1[0] - a.p2[0]) + Math.abs(a.p1[1] - a.p2[1])) - (Math.abs(b.p1[0] - b.p2[0]) + Math.abs(b.p1[1] - b.p2[1])));
    let bad = runRouting(order);
    // rip-up and reroute: an edge that had to cross goes first next time; keep the best attempt
    for (let tries = 0; bad && tries < 4; tries++) {
      const stuck = order.filter(e => e.how !== 'grid');
      const next = [...stuck, ...order.filter(e => e.how === 'grid')];
      const snap = order.map(e => [e, e.pts, e.lbl, e.how]), snapStats = stats, snapR = [routed.slice(), reserved.slice(), placed.slice()];
      const b2 = runRouting(next);
      if (b2 < bad) { bad = b2; order = next; }
      else { snap.forEach(([e, p, l, hw]) => { e.pts = p; e.lbl = l; e.how = hw; }); stats = snapStats; routed.splice(0, routed.length, ...snapR[0]); reserved.splice(0, reserved.length, ...snapR[1]); placed.splice(0, placed.length, ...snapR[2]); break; }
    }
    // port repair: two routes that cross next to a shared node side swap ports, keep it if issues drop
    const issueCount = () => routeAudit({ edges }, '').length;
    const endAt = (e, n, side) => (e.s === n && e.fs === side) ? 'p1' : (e.t === n && e.ts === side) ? 'p2' : null;
    let issues = issueCount();
    for (let round = 0; issues && dg.repair !== false && round < 8; round++) {
      let fixed = false;
      const segsE = e => e.pts.slice(0, -1).map((p, i) => [p, e.pts[i + 1]]);
      const xing = (a, b) => segsE(a).some(([p, q]) => segsE(b).some(([r, s]) => { // perpendicular interior crossing
        const pv = p[0] === q[0], rv = r[0] === s[0]; if (pv === rv) return false;
        const [v, hz] = pv ? [[p, q], [r, s]] : [[r, s], [p, q]];
        return hz[0][1] > Math.min(v[0][1], v[1][1]) && hz[0][1] < Math.max(v[0][1], v[1][1]) && v[0][0] > Math.min(hz[0][0], hz[1][0]) && v[0][0] < Math.max(hz[0][0], hz[1][0]); }));
      const pairs = []; edges.forEach((a, i) => edges.slice(i + 1).forEach(b => { if (xing(a, b)) pairs.push([a, b]); }));
      // a crossing pair, or a pair where one shares a node side with the other's crossing partner
      const cand = [];
      pairs.forEach(([a, b]) => { cand.push([a, b]); free.forEach(o => { if (o !== a && o !== b) { cand.push([a, o]); cand.push([b, o]); } }); });
      outer3: for (const [a, b] of cand.filter(([x, y]) => !x.fixed && !y.fixed)) {
        for (const n of [a.s, a.t]) for (const side of ['L', 'R', 'T', 'B']) {
          const ka = endAt(a, n, side), kb = endAt(b, n, side); if (!ka || !kb) continue;
          const pa = a[ka], pb = b[kb]; a[ka] = pb; b[kb] = pa;
          free.forEach(e => { e.stubs = [[e.p1, [e.p1[0] + OUT[e.fs][0] * STUB, e.p1[1] + OUT[e.fs][1] * STUB]], [[e.p2[0] + OUT[e.ts][0] * STUB, e.p2[1] + OUT[e.ts][1] * STUB], e.p2]]; });
          const snap = edges.map(e => [e, e.pts, e.lbl, e.how]), snapStats = stats, snapR = [routed.slice(), reserved.slice(), placed.slice()];
          runRouting(order);
          const now = issueCount();
          if (now < issues) { issues = now; fixed = true; break outer3; }
          a[ka] = pa; b[kb] = pb;
          free.forEach(e => { e.stubs = [[e.p1, [e.p1[0] + OUT[e.fs][0] * STUB, e.p1[1] + OUT[e.fs][1] * STUB]], [[e.p2[0] + OUT[e.ts][0] * STUB, e.p2[1] + OUT[e.ts][1] * STUB], e.p2]]; });
          snap.forEach(([e, p, l, hw]) => { e.pts = p; e.lbl = l; e.how = hw; }); stats = snapStats;
          routed.splice(0, routed.length, ...snapR[0]); reserved.splice(0, reserved.length, ...snapR[1]); placed.splice(0, placed.length, ...snapR[2]);
        }
      }
      if (!fixed) break;
    }
    const groups = (dg.groups || []).map(g => {
      const ms = (g.nodes || []).map(i => byId[i]).filter(Boolean);
      if (!ms.length) return null;
      const P = 18;
      return { ...g, k: kindOf(g.kind || 'external'), x: Math.min(...ms.map(n => n.x)) - P, y: Math.min(...ms.map(n => n.y)) - P - 16,
        x2: Math.max(...ms.map(n => n.x + n.w)) + P, y2: Math.max(...ms.map(n => n.y + n.h)) + P };
    }).filter(Boolean);
    const xs = [...families.flatMap(f => [f.x,f.x+f.w]), ...(dg.lanes || []).flatMap(l => [l.x, l.x + l.w]), ...nodes.flatMap(n => [n.x - 14, n.x + n.w + 8]), ...groups.flatMap(g => [g.x, g.x2]), ...edges.flatMap(e => e.pts.map(p => p[0])), ...placed.flatMap(p => [p.x, p.x + p.w])];
    const ys = [...families.flatMap(f => [f.y,f.y+f.h]), ...(dg.lanes || []).flatMap(l => [l.y, l.y + l.h]), ...nodes.flatMap(n => [n.y - 14, n.y + n.h + (n.tag ? 18 : 8)]), ...groups.flatMap(g => [g.y, g.y2]), ...edges.flatMap(e => e.pts.map(p => p[1])), ...placed.flatMap(p => [p.y, p.y + p.h])];
    intake.forEach(b => { xs.push(b.cx - b.r - 8 - textW(b.label || '', 10.5), b.cx + b.r); ys.push(b.cy - b.r, b.cy + b.r); });
    const M = 36, minX = Math.min(...xs) - M, minY = Math.min(...ys) - M;
    return { stats, nodes, edges, groups, families, intake, tour: dg.tour || null, byId, map, hub: dg.hub || null, lanes: dg.lanes || [], blocks: dg.blocks || [], bounds: { x: minX, y: minY, w: Math.max(...xs) - minX + M, h: Math.max(...ys) - minY + M } };
  }

