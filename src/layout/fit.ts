// Fit to page: the layered layout folded into bands, so the whole diagram comes out close to a landscape, portrait or
// square shape. The flow's ranks are cut into consecutive bands. In a landscape, bands sit side by side; in a portrait,
// they are stacked. Every other band runs the other way (a snake), so the turn from one band to the next is a short
// arrow across, not a long diagonal. Pure: boxes + edges in, top-left positions out, starting at 0,0.
import { RANK_GAP, layeredWithRanks, type LayoutBox, type LayoutEdge, type LayoutOptions } from './layered';

export type FitTarget = 'landscape' | 'portrait' | 'square';
/** Width ÷ height of each target shape. */
export const FIT_RATIO: Record<FitTarget, number> = { landscape: 16 / 9, portrait: 9 / 16, square: 1 };
/** What one more band costs against the target shape (in log units): more bands means more arrows between bands. */
export const FOLD_COST = 0.04;

export type Placed = Map<string, { x: number; y: number }>;
type Lay = ReturnType<typeof layeredWithRanks>;

/**
 * Cut the ranks (their tops and bottoms along the flow) into `k` consecutive bands, keeping the tallest band as short
 * as it can be. Returns the first rank of each band.
 */
function cutBands(top: number[], bottom: number[], k: number): number[] {
  const n = top.length;
  const span = (i: number, j: number) => bottom[j] - top[i];
  // f[m][j]: the least possible tallest band when ranks 0..j are cut into m bands; from[m][j]: where the last band starts
  const f: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(n).fill(Infinity));
  const from: number[][] = Array.from({ length: k + 1 }, () => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) f[1][j] = span(0, j);
  for (let m = 2; m <= k; m++) {
    for (let j = m - 1; j < n; j++) {
      for (let i = m - 1; i <= j; i++) {
        const v = Math.max(f[m - 1][i - 1], span(i, j));
        if (v < f[m][j]) { f[m][j] = v; from[m][j] = i; }
      }
    }
  }
  const starts: number[] = [];
  for (let m = k, j = n - 1; m >= 2; m--) {
    const i = from[m][j];
    starts.unshift(i);
    j = i - 1;
  }
  starts.unshift(0);
  return starts;
}

/**
 * The layout folded into `k` bands. `base` is the direction the ranks are first laid out in: with TB the bands sit
 * side by side (a landscape), with LR they are stacked (a portrait). Every other band runs back the other way.
 */
export function bandLayout(lay: Lay, boxes: LayoutBox[], base: 'TB' | 'LR', k: number, opts: LayoutOptions = {}): { pos: Placed; width: number; height: number } {
  const colGap = opts.rankGap ?? RANK_GAP;
  const horizontal = base === 'LR';
  const size = new Map(boxes.map((b) => [b.id, b]));
  // "along" the flow and "across" it
  const along = (id: string) => (horizontal ? lay.pos.get(id)!.x : lay.pos.get(id)!.y);
  const across = (id: string) => (horizontal ? lay.pos.get(id)!.y : lay.pos.get(id)!.x);
  const alongSize = (id: string) => (horizontal ? size.get(id)!.w : size.get(id)!.h);
  const acrossSize = (id: string) => (horizontal ? size.get(id)!.h : size.get(id)!.w);

  // the ranks that have boxes, in flow order
  const present = [...new Set(boxes.map((b) => lay.rank.get(b.id)!))].sort((a, b) => a - b);
  const index = new Map(present.map((r, i) => [r, i]));
  const n = present.length;
  const top = new Array<number>(n).fill(Infinity), bottom = new Array<number>(n).fill(-Infinity);
  const members: string[][] = Array.from({ length: n }, () => []);
  for (const b of boxes) {
    const r = index.get(lay.rank.get(b.id)!)!;
    members[r].push(b.id);
    top[r] = Math.min(top[r], along(b.id));
    bottom[r] = Math.max(bottom[r], along(b.id) + alongSize(b.id));
  }
  const first = cutBands(top, bottom, Math.min(k, n));
  const K = first.length;
  const last = first.map((_, b) => (b + 1 < K ? first[b + 1] - 1 : n - 1));
  const bandOf = new Array<number>(n);
  for (let b = 0; b < K; b++) for (let r = first[b]; r <= last[b]; r++) bandOf[r] = b;
  const reversed = (b: number) => b % 2 === 1;
  const depth = first.map((f, b) => bottom[last[b]] - top[f]); // each band's length along the flow

  // along the flow, each turn lines up: a band's last rank is level with the next band's first rank, so the arrow
  // between them is short (a reversed band enters from its far end). Nothing may go above the first band's top, so a
  // turn that can't line up (a band longer than the one before it) starts at the top and runs as a short diagonal.
  const offset: number[] = [0];
  for (let b = 1; b < K; b++) {
    const exit = reversed(b - 1) ? offset[b - 1] : offset[b - 1] + depth[b - 1];
    offset.push(Math.max(0, reversed(b) ? exit - depth[b] : exit));
  }

  // across the flow, the bands sit one after another, each as wide as its own boxes
  const lo: number[] = [], column: number[] = [];
  let acc = 0;
  for (let b = 0; b < K; b++) {
    let l = Infinity, h = -Infinity;
    for (let r = first[b]; r <= last[b]; r++) {
      for (const id of members[r]) {
        l = Math.min(l, across(id));
        h = Math.max(h, across(id) + acrossSize(id));
      }
    }
    lo.push(l);
    column.push(acc);
    acc += h - l + colGap;
  }

  const pos: Placed = new Map();
  for (let r = 0; r < n; r++) {
    const b = bandOf[r];
    for (const id of members[r]) {
      const inBand = along(id) - top[first[b]]; // 0 at the band's first rank
      const a = offset[b] + (reversed(b) ? depth[b] - (inBand + alongSize(id)) : inBand);
      const c = column[b] + across(id) - lo[b];
      pos.set(id, horizontal ? { x: a, y: c } : { x: c, y: a });
    }
  }
  let width = 0, height = 0;
  for (const b of boxes) {
    const p = pos.get(b.id)!;
    width = Math.max(width, p.x + b.w);
    height = Math.max(height, p.y + b.h);
  }
  return { pos, width, height };
}

/** Fit to page: the best of every band count, laid out both ways, for the target shape. */
export function fitLayout(boxes: LayoutBox[], edges: LayoutEdge[], target: FitTarget, opts: LayoutOptions = {}): Placed {
  if (!boxes.length) return new Map();
  const want = Math.log(FIT_RATIO[target]);
  let best: { cost: number; pos: Placed } | null = null;
  for (const base of ['TB', 'LR'] as const) {
    const lay = layeredWithRanks(boxes, edges, base, opts);
    const ranks = new Set(boxes.map((b) => lay.rank.get(b.id))).size;
    for (let k = 1; k <= ranks; k++) {
      const band = bandLayout(lay, boxes, base, k, opts);
      const cost = Math.abs(Math.log(band.width / Math.max(1, band.height)) - want) + FOLD_COST * (k - 1);
      if (!best || cost < best.cost) best = { cost, pos: band.pos };
    }
  }
  return best!.pos;
}

export const isFitTarget = (d: string): d is FitTarget => d === 'landscape' || d === 'portrait' || d === 'square';
