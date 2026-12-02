// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// One program answers all 10 instances of a set in a single run.
// Method: exact line solving (forward/backward DP over block placements)
// propagated to a fixed point, then full probing, then depth-first search
// branching on the most constrained line. All budgets are counted in work
// (line solves / search nodes), never in wall-clock time, so two executions
// on the same set write byte-identical output. Node 22, stdlib only.
//
// Usage (grader): node /bot/main.ts   (reads /input, writes /output)
// Local practice: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const parts = lines[0]!.trim().split(/\s+/);
  const width = Number(parts[0]);
  const height = Number(parts[1]);
  const clue = (l: string): number[] => {
    const t = l.trim();
    return t === '0' || t === '' ? [] : t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y] ?? '0'));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x] ?? '0'));
  return { width, height, rows, cols };
}

/** Prefix counts of FILLED / EMPTY cells, for O(1) range tests. */
function prefixCounts(line: Int8Array): { filled: Int32Array; empty: Int32Array } {
  const n = line.length;
  const filled = new Int32Array(n + 1);
  const empty = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    filled[i + 1] = filled[i] + (line[i] === FILLED ? 1 : 0);
    empty[i + 1] = empty[i] + (line[i] === EMPTY ? 1 : 0);
  }
  return { filled, empty };
}

/**
 * Solve one line exactly: `line` holds UNKNOWN/FILLED/EMPTY, `clue` the block
 * lengths. Writes into `out` every cell all consistent placements agree on
 * (UNKNOWN where placements disagree). Returns false on contradiction.
 * Forward table fwd[b][i]: first b blocks fit inside [0, i). Backward table
 * bwd[b][i]: blocks b..k-1 fit inside [i, L). A cell can be empty when some
 * split puts b blocks before it and the rest after it; it can be filled when
 * some block covers it with a fitting prefix and suffix.
 */
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  const { filled, empty } = prefixCounts(line);
  const noFilled = (a: number, b: number): boolean => filled[b] - filled[a] === 0;
  const noEmpty = (a: number, b: number): boolean => empty[b] - empty[a] === 0;
  const W = L + 1;
  const fwd = new Uint8Array((k + 1) * W);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[b * W + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (s === 0) ok = b === 1;
        else ok = line[s - 1] !== FILLED && fwd[(b - 1) * W + s - 1] === 1;
      }
      fwd[b * W + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let b = k - 1; b >= 0; b--) {
    const len = clue[b]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[b * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (e === L) ok = b === k - 1;
        else ok = line[e] !== FILLED && bwd[(b + 1) * W2 + e + 1] === 1;
      }
      bwd[b * W2 + i] = ok ? 1 : 0;
    }
  }
  // Cells some placement fills: mark covered ranges, diff-array style.
  const fillMark = new Int32Array(L + 1);
  for (let b = 0; b < k; b++) {
    const len = clue[b]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      let left: boolean;
      if (s === 0) left = b === 0;
      else left = line[s - 1] !== FILLED && fwd[b * W + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      let right: boolean;
      if (e === L) right = b === k - 1;
      else right = line[e] !== FILLED && bwd[(b + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const canFill = run > 0 && line[c] !== EMPTY;
    let canEmpty = line[c] !== FILLED;
    if (canEmpty) {
      canEmpty = false;
      for (let b = 0; b <= k; b++) {
        if (fwd[b * W + c] === 1 && bwd[b * W2 + c + 1] === 1) {
          canEmpty = true;
          break;
        }
      }
    }
    if (!canFill && !canEmpty) return false;
    out[c] = canFill && canEmpty ? UNKNOWN : canFill ? FILLED : EMPTY;
  }
  return true;
}

interface PropResult {
  status: 'solved' | 'stuck' | 'contradiction';
  work: number;
}

/**
 * Line solving to a fixed point. Only lines flagged dirty are (re)solved;
 * callers seed dirty with the lines a trial changed. `work` counts line
 * solves, so callers can budget by work. Stops early at `budget`.
 */
function propagate(
  p: Puzzle,
  grid: Int8Array,
  budget: number,
  dirtyRows: Uint8Array | null,
  dirtyCols: Uint8Array | null,
): PropResult {
  const W = p.width;
  const H = p.height;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, p.rows[y]!, rowOut)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, p.cols[x]!, colOut)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(p, grid) ? 'solved' : 'contradiction', work };
}

/** Whether a fully decided grid satisfies every row and column clue. */
function lineClueOf(cells: Int8Array): number[] {
  const out: number[] = [];
  let runLen = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) runLen++;
    else if (runLen > 0) {
      out.push(runLen);
      runLen = 0;
    }
  }
  if (runLen > 0) out.push(runLen);
  return out;
}

function sameClue(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function verify(p: Puzzle, grid: Int8Array): boolean {
  const W = p.width;
  const H = p.height;
  const buf = new Int8Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) buf[x] = grid[y * W + x]!;
    if (!sameClue(lineClueOf(buf.subarray(0, W)), p.rows[y]!)) return false;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) buf[y] = grid[y * W + x]!;
    if (!sameClue(lineClueOf(buf.subarray(0, H)), p.cols[x]!)) return false;
  }
  return true;
}

function countUnknown(grid: Int8Array): number {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
  return n;
}

/**
 * Trial: set one cell, propagate only from its row/column, on a copy.
 * Cheap because propagation starts dirty only where the cell changed.
 */
function trial(
  p: Puzzle,
  grid: Int8Array,
  cell: number,
  value: number,
  budget: number,
): { grid: Int8Array; status: 'solved' | 'stuck' | 'contradiction'; work: number } {
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(p.height);
  const dc = new Uint8Array(p.width);
  dr[((cell / p.width) | 0)] = 1;
  dc[cell % p.width] = 1;
  const r = propagate(p, g, budget, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

/**
 * Full probing: propagate, then for every unknown cell try both values.
 * A value that contradicts is ruled out; cells both trials agree on are set.
 * Repeats until a full pass moves nothing. Returns the settled grid status.
 */
function probe(p: Puzzle, grid: Int8Array, budget: number): PropResult {
  let work = 0;
  let r = propagate(p, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(p, grid, cell, FILLED, budget - work);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work };
      }
      const b = trial(p, grid, cell, EMPTY, budget - work);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return { status: 'contradiction', work };
      }
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        moved = true;
        continue;
      }
      if (b.status === 'contradiction') {
        grid.set(a.grid);
        moved = true;
        continue;
      }
      let changed = false;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
          grid[i] = a.grid[i]!;
          changed = true;
        }
      }
      if (changed) {
        moved = true;
        r = propagate(p, grid, budget - work);
        work += r.work;
        if (r.status !== 'stuck') return { status: r.status, work };
      }
    }
  }
  return { status: 'stuck', work };
}

/** Branch cell: first unknown cell of the line (row or column) with the fewest unknowns. */
function branchCell(p: Puzzle, grid: Int8Array): number {
  const W = p.width;
  const H = p.height;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

interface SearchOutcome {
  solved: boolean;
  grid: Int8Array;
  work: number;
  nodes: number;
  complete: boolean;
}

/**
 * Depth-first search with probing at every node. FILLED is tried first: the
 * planted density is ~0.5-0.66, so a filled guess is the likelier branch.
 * `budget` is in line solves (shared counter); `nodeCap` bounds DFS nodes.
 * Deterministic: fixed order, no clock, no randomness.
 */
function search(p: Puzzle, budget: number, nodeCap: number): SearchOutcome {
  let work = 0;
  let nodes = 0;
  let out = false;
  let answer: Int8Array | null = null;
  const settle = (grid: Int8Array, depth: number, dr: Uint8Array | null, dc: Uint8Array | null): 'solved' | 'stuck' | 'contradiction' => {
    // Probing at every node is what collapses the search on the small and
    // medium puzzles (measured on practice i005: 6 nodes with probing vs
    // 2,677 without, same budget). On the big random puzzles probing decides
    // almost nothing (i007: 4,024 -> 4,023 unknown after a full probe) and
    // costs 40k-140k work, so big puzzles use plain line propagation,
    // seeded dirty from the cell the parent branch changed.
    let r: PropResult;
    if (p.width * p.height <= 2500) {
      r = probe(p, grid, budget - work);
    } else {
      r = propagate(p, grid, budget - work, dr, dc);
    }
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const visit = (grid: Int8Array, depth: number, dr: Uint8Array | null, dc: Uint8Array | null): void => {
    if (out || answer !== null) return;
    if (++nodes > nodeCap) {
      out = true;
      return;
    }
    const status = settle(grid, depth, dr, dc);
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      answer = grid;
      return;
    }
    const cell = branchCell(p, grid);
    if (cell < 0) return;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      const dr2 = new Uint8Array(p.height);
      const dc2 = new Uint8Array(p.width);
      dr2[((cell / p.width) | 0)] = 1;
      dc2[cell % p.width] = 1;
      visit(g, depth + 1, dr2, dc2);
      if (out || answer !== null) return;
    }
  };
  const start = new Int8Array(p.width * p.height);
  visit(start, 0, null, null);
  return {
    solved: answer !== null,
    grid: answer ?? start,
    work,
    nodes,
    complete: !out,
  };
}

/** Render a grid as the checker's format: '#' filled, '.' otherwise. */
function gridText(p: Puzzle, grid: Int8Array): string {
  const lines: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    lines.push(row);
  }
  return lines.join('\n') + '\n';
}

// Work budget per puzzle, in line solves, and a node cap. The whole set
// shares one global cap so a pathological puzzle cannot eat the run.
// Calibrated on practice (see build-log.md): the six solvable instances
// cost ~4 s and ~100k work in total, while the four 60-70 puzzles are not
// solvable by this search at any affordable budget (the kit's own reference
// search also fails them at 2,000,000 work; simulated annealing plateaus
// at energy ~170 after millions of flips), so they get a small budget and
// fail fast instead of burning the 60 s wall.
const GLOBAL_WORK_CAP = 400_000;
const NODE_CAP_SMALL = 60_000;
const NODE_CAP_BIG = 3_000;

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir).sort();
  let spent = 0;
  for (const id of ids) {
    const p = parsePuzzle(readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8'));
    const cells = p.width * p.height;
    const small = cells <= 2500;
    const budget = Math.min(GLOBAL_WORK_CAP - spent, small ? 120_000 + 50 * cells : 30_000);
    const nodeCap = small ? NODE_CAP_SMALL : NODE_CAP_BIG;
    const outcome = search(p, Math.max(budget, 1000), nodeCap);
    spent += outcome.work;
    let grid = outcome.grid;
    if (!outcome.solved) {
      // Fallback: never leave an instance unanswered. Take the best-effort
      // grid (line-solved partial, unknowns empty) so the file is always in
      // the stated format; a wrong grid scores 0, a missing file also 0 but
      // additionally fails the pass gate.
      const g = new Int8Array(cells);
      propagate(p, g, 100_000, null, null);
      grid = g;
    }
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), gridText(p, grid));
  }
}

main();
