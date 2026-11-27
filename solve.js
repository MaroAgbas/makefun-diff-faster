// Faster drop-in for makefun-diff 1.0.0 — v1: interned-line Myers with V trace.
// Exact same edit script as the reference: prefix/suffix trim, Myers greedy,
// deletion preferred on ties, no edge pruning, snake follows equal lines.
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;
const FORMAT = 'makefun-diff/1';

function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

// Myers on integer-id arrays a[0..n), b[0..m); returns runs [{kind,count}] for the
// middle segment (after caller trimmed prefix/suffix).
// Trace stores only the k-range [-d,d] for each d.
function myersRuns(a, n, b, m) {
  if (n === 0 && m === 0) return [];
  if (n === 0) return [{ kind: INSERT, count: m }];
  if (m === 0) return [{ kind: DELETE, count: n }];
  const maxD = n + m;
  const off = maxD + 1;
  const v = new Int32Array(2 * maxD + 3).fill(-1);
  const trace = [];
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  v[off] = x;
  trace.push(new Int32Array([x])); // d=0, k=0
  if (x >= n && x >= m) return [{ kind: KEEP, count: x }];
  let D = -1;
  for (let d = 1; d <= maxD; d++) {
    const prev = trace[d - 1];
    const prevAt = (k) => (k < -(d - 1) || k > d - 1) ? -1 : prev[k + (d - 1)];
    let done = false;
    for (let k = -d; k <= d; k += 2) {
      const delPrev = prevAt(k - 1);
      const insPrev = prevAt(k + 1);
      const canDel = delPrev >= 0 && delPrev < n;
      const canIns = insPrev >= 0 && (insPrev - (k + 1)) < m;
      if (!canDel && !canIns) { v[off + k] = -1; continue; }
      const delX = canDel ? delPrev + 1 : -2;
      const insX = canIns ? insPrev : -2;
      let xx = (canDel && (!canIns || delX >= insX)) ? delX : insX;
      let yy = xx - k;
      while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
      v[off + k] = xx;
      if (xx >= n && yy >= m) { D = d; done = true; break; }
    }
    const snap = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) snap[k + d] = v[off + k];
    trace.push(snap);
    if (done) break;
  }
  if (D < 0) throw new Error('myers: no path');
  const rev = [];
  let cx = trace[D][(n - m) + D];
  let cy = cx - (n - m);
  const pushRev = (kind, count) => {
    if (count <= 0) return;
    const last = rev[rev.length - 1];
    if (last && last.kind === kind) last.count += count; else rev.push({ kind, count });
  };
  for (let d = D; d >= 1; d--) {
    const k = cx - cy;
    const prev = trace[d - 1];
    const prevAt = (kk) => (kk < -(d - 1) || kk > d - 1) ? -1 : prev[kk + (d - 1)];
    const delPrev = prevAt(k - 1);
    const insPrev = prevAt(k + 1);
    const canDel = delPrev >= 0 && delPrev < n;
    const canIns = insPrev >= 0 && (insPrev - (k + 1)) < m;
    const delX = canDel ? delPrev + 1 : -2;
    const insX = canIns ? insPrev : -2;
    const isDel = canDel && (!canIns || delX >= insX);
    let px, py;
    if (isDel) { px = delPrev; py = px - (k - 1); } else { px = insPrev; py = px - (k + 1); }
    const editX = isDel ? px + 1 : px;
    pushRev(KEEP, cx - editX);
    pushRev(isDel ? DELETE : INSERT, 1);
    cx = px; cy = py;
  }
  pushRev(KEEP, cx);
  rev.reverse();
  return rev;
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aStr = tokenize(input.old);
  const bStr = tokenize(input.new);
  const n = aStr.length, m = bStr.length;
  // Intern lines to ids (shared map, so equal strings get equal ids).
  const ids = new Map();
  const a = new Int32Array(n), b = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) { const s = aStr[i]; let id = ids.get(s); if (id === undefined) { id = nextId++; ids.set(s, id); } a[i] = id; }
  for (let i = 0; i < m; i++) { const s = bStr[i]; let id = ids.get(s); if (id === undefined) { id = nextId++; ids.set(s, id); } b[i] = id; }
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const midRuns = myersRuns(a.subarray(prefix, n - suffix), n - prefix - suffix, b.subarray(prefix, m - suffix), m - prefix - suffix);
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...midRuns);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) { c = { o, p, dels: 0, ins: 0 }; changes.push(c); }
    if (r.kind === DELETE) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h?.[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c); else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, aStr[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, aStr[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, bStr[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, aStr[at]));
  }
  return out.join('');
}
