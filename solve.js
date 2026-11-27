// solve.js — a faster drop-in for makefun-diff 1.0.0 (MIT).
//
// Exact re-implementation of makefun-diff's rule, faster:
//   * lines are interned to small integer ids (one Map over both texts), so every
//     line comparison in the search is a single integer compare;
//   * the common prefix / suffix are trimmed exactly as the reference does;
//   * the middle is solved by Myers's greedy search with the reference's own
//     tie-break (furthest into the old text; the deletion when both reach one
//     point), no edge pruning, snakes followed to the end — with the V arrays
//     kept as Int32Arrays, one per depth, so backtracking reproduces the very
//     path the reference's search finds first;
//   * the patch (header, hunks, context of 3, '%' after a line with no newline)
//     is built exactly as the reference builds it.
//
// No network, no I/O, no state kept between calls: run(input) is pure and
// deterministic, so two executions write byte-identical answers.

/** makefun-diff/1's kept-lines context around each change run. */
const CONTEXT = 3;

/** Run kinds in the edit script. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * Intern the lines of a text to integer ids.
 * Two lines are equal exactly when they are the same code units, newline or its
 * absence included, so a line's id is (part id, has-newline): the split pieces
 * are interned once per distinct piece, shared between both texts.
 */
function internLines(text, shared) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  // A trailing empty piece is not a line; a non-empty last piece is a bare line.
  const n = parts[last] === '' ? last : parts.length;
  const ids = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let id = shared.get(parts[i]);
    if (id === undefined) {
      id = shared.size;
      shared.set(parts[i], id);
    }
    // Lines but the last carry '\n'; the last line carries one only when the
    // text ends in one (then it is not the last line at all — see n above).
    ids[i] = id * 2 + (i < last ? 0 : 1);
  }
  return { parts, ids, n, bareLast: parts[last] !== '' };
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const shared = new Map();
  const oldT = internLines(input.old, shared);
  const newT = internLines(input.new, shared);
  const a = oldT.ids;
  const b = newT.ids;
  const n = oldT.n;
  const m = newT.n;

  // The common prefix, then the common suffix of what is left — as the reference.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  // The edit script of the middle, as runs [{kind, count}], in order.
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = myersRuns(a, b, prefix, n - suffix, prefix, m - suffix);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept
  // lines, at old line o and new line p — exactly the reference's grouping.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length === 0 ? undefined : changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks.length === 0 ? undefined : hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  // The patch text. A line is written from its split piece: with its newline
  // when it had one, else with one added and a '%' line after it.
  const op = oldT.parts;
  const np = newT.parts;
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const emit = (mark, parts, i, bare) => {
    out.push(bare ? `${mark}${parts[i]}\n%\n` : `${mark}${parts[i]}\n`);
  };
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) emit('=', op, at, oldT.bareLast && at === n - 1);
      for (let i = 0; i < c.dels; i++) emit('-', op, c.o + i, oldT.bareLast && c.o + i === n - 1);
      for (let i = 0; i < c.ins; i++) emit('+', np, c.p + i, newT.bareLast && c.p + i === m - 1);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) emit('=', op, at, oldT.bareLast && at === n - 1);
  }
  return out.join('');
}

/**
 * The edit script of a[o0..o1) into b[p0..p1) as runs [{kind, count}], in
 * order — the reference's Myers greedy search, with its tie-break, on integer
 * line ids. V6: V5's per-depth rows with x+1 encoding, plus two padding slots
 * on each side of every row, so both predecessor reads are always in bounds
 * (padding reads as 0 = not reached) and the hot loop needs no bounds checks.
 */
function myersRuns(a, b, o0, o1, p0, p1) {
  const N = o1 - o0;
  const M = p1 - p0;
  if (N === 0) return M === 0 ? [] : [{ kind: INSERT, count: M }];
  if (M === 0) return [{ kind: DELETE, count: N }];
  const am = a.subarray(o0, o1);
  const bm = b.subarray(p0, p1);

  const Vs = [];
  let x = 0;
  let y = 0;
  while (x < N && y < M && am[x] === bm[y]) {
    x++;
    y++;
  }
  // Row d has length 2d+5; diagonal k lives at index k + d + 2.
  const v0 = new Int32Array(5);
  v0[2] = x + 1;
  Vs.push(v0);
  if (x >= N && y >= M) return [{ kind: KEEP, count: N }];

  let D = -1;
  let kEnd = 0;
  for (let d = 1; d <= N + M; d++) {
    const v = new Int32Array(2 * d + 5);
    const vp = Vs[d - 1];
    let done = false;
    let ki = 2;
    for (let k = -d; k <= d; k += 2, ki += 2) {
      const xsDel = vp[ki - 2] - 1;
      const xsIns = vp[ki] - 1;
      let xDel = -1;
      let xIns = -1;
      if (xsDel >= 0 && xsDel < N) xDel = xsDel + 1;
      if (xsIns >= 0 && xsIns - (k + 1) < M) xIns = xsIns;
      let xx;
      if (xDel >= 0 && (xIns < 0 || xDel >= xIns)) xx = xDel;
      else if (xIns >= 0) xx = xIns;
      else continue;
      let yy = xx - k;
      while (xx < N && yy < M && am[xx] === bm[yy]) {
        xx++;
        yy++;
      }
      v[ki] = xx + 1;
      if (xx >= N && yy >= M) {
        D = d;
        kEnd = k;
        done = true;
        break;
      }
    }
    Vs.push(v);
    if (done) break;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  const rev = [];
  let k = kEnd;
  let d = D;
  x = Vs[D][k + D + 2] - 1;
  y = x - k;
  while (d > 0) {
    const vp = Vs[d - 1];
    const ki = k + d + 2;
    const xsDel = vp[ki - 2] - 1;
    const xsIns = vp[ki] - 1;
    let xDel = -1;
    let xIns = -1;
    let xDelSrc = -1;
    let xInsSrc = -1;
    if (xsDel >= 0 && xsDel < N) {
      xDelSrc = xsDel;
      xDel = xsDel + 1;
    }
    if (xsIns >= 0 && xsIns - (k + 1) < M) {
      xInsSrc = xsIns;
      xIns = xsIns;
    }
    const isDel = xDel >= 0 && (xIns < 0 || xDel >= xIns);
    const px = isDel ? xDel : xIns;
    const keep = x - px;
    if (keep > 0) rev.push({ kind: KEEP, count: keep });
    if (isDel) {
      rev.push({ kind: DELETE, count: 1 });
      x = xDelSrc;
      k = k - 1;
    } else {
      rev.push({ kind: INSERT, count: 1 });
      x = xInsSrc;
      k = k + 1;
    }
    y = x - k;
    d--;
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  rev.reverse();
  return rev;
}
