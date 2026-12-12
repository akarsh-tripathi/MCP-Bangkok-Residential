// Planar geometry in local metres. Rings are open (no repeated closing vertex).
import { Clipper, EndType, FillRule, JoinType, type Path64, type Paths64 } from 'clipper2-js';

export type V2 = { x: number; y: number };
export type Ring = V2[];
export type Poly = { outer: Ring; holes: Ring[] };
export type MultiPoly = Poly[];
export type LngLat = [number, number];

// ---- projection: local equirectangular around an origin (error << 1 cm at plot scale)
export type Projection = { fwd: (p: LngLat) => V2; inv: (p: V2) => LngLat; origin: LngLat };
export function makeProjection(origin: LngLat): Projection {
  const [lng0, lat0] = origin;
  const latRad = (lat0 * Math.PI) / 180;
  // WGS84 metres per degree at the origin latitude
  const mLat = 111132.92 - 559.82 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad);
  const mLng = 111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad);
  return {
    origin,
    fwd: ([lng, lat]) => ({ x: (lng - lng0) * mLng, y: (lat - lat0) * mLat }),
    inv: ({ x, y }) => [lng0 + x / mLng, lat0 + y / mLat],
  };
}

// ---- basic vector ops
export const sub = (a: V2, b: V2): V2 => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: V2, b: V2): V2 => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: V2, k: number): V2 => ({ x: a.x * k, y: a.y * k });
export const dot = (a: V2, b: V2) => a.x * b.x + a.y * b.y;
export const cross = (a: V2, b: V2) => a.x * b.y - a.y * b.x;
export const len = (a: V2) => Math.hypot(a.x, a.y);

export function signedArea(r: Ring): number {
  let s = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
export const polyArea = (p: Poly) => Math.abs(signedArea(p.outer)) - p.holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
export const mpArea = (mp: MultiPoly) => mp.reduce((s, p) => s + polyArea(p), 0);

export function centroid(r: Ring): V2 {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n];
    const c = p.x * q.y - q.x * p.y;
    a += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c;
  }
  if (Math.abs(a) < 1e-9) return r[0];
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** Remove duplicate/closing vertices and near-collinear points; return CCW ring. */
export function cleanRing(r: Ring, eps = 1e-3): Ring {
  let out: Ring = [];
  for (const p of r) {
    const last = out[out.length - 1];
    if (!last || len(sub(p, last)) > eps) out.push(p);
  }
  if (out.length > 1 && len(sub(out[0], out[out.length - 1])) <= eps) out.pop();
  // drop collinear
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      if (Math.abs(cross(sub(b, a), sub(c, b))) < eps * Math.max(1, len(sub(c, a)))) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  if (signedArea(out) < 0) out = out.reverse();
  return out;
}

export function segIntersects(a: V2, b: V2, c: V2, d: V2): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 < 0 && d3 * d4 < 0;
}

export function selfIntersects(r: Ring): boolean {
  const n = r.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (segIntersects(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return true;
    }
  }
  return false;
}

export function distPointSeg(p: V2, a: V2, b: V2): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / Math.max(dot(ab, ab), 1e-12)));
  return len(sub(p, add(a, mul(ab, t))));
}
export function distSegSeg(a: V2, b: V2, c: V2, d: V2): number {
  if (segIntersects(a, b, c, d)) return 0;
  return Math.min(distPointSeg(a, c, d), distPointSeg(b, c, d), distPointSeg(c, a, b), distPointSeg(d, a, b));
}
export function ringsOf(mp: MultiPoly): Ring[] {
  return mp.flatMap((p) => [p.outer, ...p.holes]);
}
/** Min distance from a multipolygon's boundary to segment ab. */
export function distMpSeg(mp: MultiPoly, a: V2, b: V2): number {
  let m = Infinity;
  for (const r of ringsOf(mp)) for (let i = 0; i < r.length; i++) m = Math.min(m, distSegSeg(r[i], r[(i + 1) % r.length], a, b));
  return m;
}

export function pointInRing(p: V2, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function pointInMp(p: V2, mp: MultiPoly): boolean {
  return mp.some((poly) => pointInRing(p, poly.outer) && !poly.holes.some((h) => pointInRing(p, h)));
}

// ---- road frame: u along road edge, v = inward distance from road edge line
export type Frame = { o: V2; u: V2; v: V2 };
export function edgeFrame(ring: Ring, i: number): Frame {
  const a = ring[i], b = ring[(i + 1) % ring.length];
  const t = sub(b, a);
  const l = len(t);
  const u = { x: t.x / l, y: t.y / l };
  return { o: a, u, v: { x: -u.y, y: u.x } }; // left normal = inward for CCW ring
}
export const toFrame = (f: Frame, p: V2): V2 => ({ x: dot(sub(p, f.o), f.u), y: dot(sub(p, f.o), f.v) });
export const fromFrame = (f: Frame, q: V2): V2 => add(f.o, add(mul(f.u, q.x), mul(f.v, q.y)));
export const mapMp = (mp: MultiPoly, fn: (p: V2) => V2): MultiPoly =>
  mp.map((p) => ({ outer: p.outer.map(fn), holes: p.holes.map((h) => h.map(fn)) }));

// ---- Clipper2 wrappers (integer mm)
const S = 1000;
const toPath = (r: Ring, ccw: boolean): Path64 => {
  const rr = (signedArea(r) > 0) === ccw ? r : [...r].reverse();
  return rr.map((p) => ({ x: Math.round(p.x * S), y: Math.round(p.y * S) })) as unknown as Path64;
};
const toPaths = (mp: MultiPoly): Paths64 =>
  mp.flatMap((p) => [toPath(p.outer, true), ...p.holes.map((h) => toPath(h, false))]) as unknown as Paths64;

function fromPaths(paths: Paths64, minArea = 0.01): MultiPoly {
  const rings = (paths as unknown as { x: number; y: number }[][]).map((pa) => pa.map((p) => ({ x: p.x / S, y: p.y / S })));
  const outers: Poly[] = [];
  const holes: Ring[] = [];
  for (const r of rings) {
    const a = signedArea(r);
    if (Math.abs(a) < minArea) continue;
    if (a > 0) outers.push({ outer: r, holes: [] });
    else holes.push([...r].reverse());
  }
  for (const h of holes) {
    const host = outers
      .filter((o) => pointInRing(h[0], o.outer))
      .sort((a, b) => Math.abs(signedArea(a.outer)) - Math.abs(signedArea(b.outer)))[0];
    if (host) host.holes.push(h);
  }
  return outers;
}

export const ringToMp = (r: Ring): MultiPoly => [{ outer: r, holes: [] }];

export function difference(a: MultiPoly, b: MultiPoly): MultiPoly {
  if (!b.length) return a;
  return fromPaths(Clipper.Difference(toPaths(a), toPaths(b), FillRule.NonZero));
}
export function intersect(a: MultiPoly, b: MultiPoly): MultiPoly {
  if (!a.length || !b.length) return [];
  return fromPaths(Clipper.Intersect(toPaths(a), toPaths(b), FillRule.NonZero));
}
export function union(a: MultiPoly, b: MultiPoly = []): MultiPoly {
  return fromPaths(Clipper.Union(toPaths([...a, ...b]), undefined, FillRule.NonZero));
}
/** Uniform offset (negative = inset), mitred corners. */
export function offset(mp: MultiPoly, d: number): MultiPoly {
  if (!mp.length) return [];
  return fromPaths(Clipper.InflatePaths(toPaths(mp), d * S, JoinType.Miter, EndType.Polygon, 4));
}
/** Capsule around a segment: all points within d of segment ab. */
export function segmentBuffer(a: V2, b: V2, d: number): MultiPoly {
  const path = [
    { x: Math.round(a.x * S), y: Math.round(a.y * S) },
    { x: Math.round(b.x * S), y: Math.round(b.y * S) },
  ] as unknown as Path64;
  // Clipper2: for open paths delta is the total width, so 2·d gives d on each side
  return fromPaths(Clipper.InflatePaths([path] as unknown as Paths64, 2 * d * S, JoinType.Round, EndType.Round));
}

/**
 * Buildable footprint: points of the plot at least setbacks[i] from edge i.
 * Strip subtraction (not half-plane intersection) — correct for concave plots.
 */
export function insetPerEdge(ring: Ring, setbacks: number[]): MultiPoly {
  let strips: MultiPoly = [];
  for (let i = 0; i < ring.length; i++) {
    const d = setbacks[i];
    if (d > 1e-6) strips = strips.concat(segmentBuffer(ring[i], ring[(i + 1) % ring.length], d));
  }
  return difference(ringToMp(ring), strips.length ? union(strips) : []);
}

/** Half-plane {p : v(p) >= v0} in a frame, as a big polygon. */
export function halfPlane(f: Frame, v0: number, keepAbove: boolean): MultiPoly {
  const B = 1e5;
  const [lo, hi] = keepAbove ? [v0, B] : [-B, v0];
  const r = [
    { x: -B, y: lo }, { x: B, y: lo }, { x: B, y: hi }, { x: -B, y: hi },
  ].map((q) => fromFrame(f, q));
  return ringToMp(r);
}

export function bounds(mp: MultiPoly) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of ringsOf(mp)) for (const p of r) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/** Largest axis-aligned (in frame f) rectangle inside mp, depth ≤ maxDepth, length ≤ maxLen. Grid search. */
export function largestRect(
  mp: MultiPoly, f: Frame, opts: { maxDepth: number; maxLen: number; cell?: number; preferFar?: boolean; maxArea?: number },
): Ring | null {
  const local = mapMp(mp, (p) => toFrame(f, p));
  const bb = bounds(local);
  if (!isFinite(bb.minX)) return null;
  const c = opts.cell ?? Math.max(0.5, Math.min(1.5, Math.sqrt(mpArea(local)) / 60));
  const nx = Math.max(1, Math.floor((bb.maxX - bb.minX) / c));
  const ny = Math.max(1, Math.floor((bb.maxY - bb.minY) / c));
  if (nx * ny > 200000) return null;
  // scanline: x-intervals of the polygon on a horizontal line
  const rs = ringsOf(local);
  const crossings = (y: number) => {
    const xs: number[] = [];
    for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i], b = r[j];
      if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    return xs.sort((p, q) => p - q);
  };
  const covered = (xs: number[], x0: number, x1: number) => {
    for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k] <= x0 && x1 <= xs[k + 1]) return true;
    return false;
  };
  const inside: Uint8Array[] = [];
  const eps = 1e-6;
  for (let j = 0; j < ny; j++) {
    const row = new Uint8Array(nx);
    const y0 = bb.minY + j * c;
    const lines = [crossings(y0 + eps), crossings(y0 + c / 2), crossings(y0 + c - eps)];
    for (let i = 0; i < nx; i++) {
      const x0 = bb.minX + i * c;
      row[i] = lines.every((xs) => covered(xs, x0, x0 + c)) ? 1 : 0;
    }
    inside.push(row);
  }
  const maxH = Math.max(1, Math.floor(opts.maxDepth / c));
  const maxW = Math.max(1, Math.floor(opts.maxLen / c));
  let best = { area: 0, score: -Infinity, i0: 0, j0: 0, w: 0, h: 0 };
  const acc = new Uint8Array(nx);
  for (let j0 = 0; j0 < ny; j0++) {
    acc.fill(1);
    for (let h = 1; h <= maxH && j0 + h - 1 < ny; h++) {
      const row = inside[j0 + h - 1];
      for (let i = 0; i < nx; i++) acc[i] &= row[i];
      let run = 0;
      for (let i = 0; i <= nx; i++) {
        if (i < nx && acc[i]) { run++; continue; }
        if (run > 0) {
          let w = Math.min(run, maxW);
          if (opts.maxArea) w = Math.min(w, Math.max(1, Math.floor(opts.maxArea / (h * c * c))));
          const area = w * h * c * c;
          const score = area + (opts.preferFar ? 0.001 * area * (j0 + h) : 0);
          if (score > best.score) {
            // centre the rectangle in the run
            const i0 = i - run + Math.floor((run - w) / 2);
            best = { area, score, i0, j0, w, h };
          }
        }
        run = 0;
      }
    }
  }
  if (best.area <= 0) return null;
  const x0 = bb.minX + best.i0 * c, y0 = bb.minY + best.j0 * c;
  const x1 = x0 + best.w * c, y1 = y0 + best.h * c;
  return [
    { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
  ].map((q) => fromFrame(f, q));
}
