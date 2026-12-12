import { ShapeUtils, Vector2 } from 'three';
import {
  type Frame, type LngLat, type MultiPoly, type Projection, type Ring, type V2,
  centroid, cleanRing, distMpSeg, distPointSeg, edgeFrame, halfPlane, insetPerEdge, intersect, largestRect, len, makeProjection,
  mapMp, mpArea, offset, pointInMp, ringToMp, ringsOf, selfIntersects, signedArea, sub, toFrame, union,
} from './geo';
import {
  type CiteKey, type Zone, ZONES, Y9, HIGH_RISE_M, EXTRA_LARGE_M2,
  roadSetback, roadSetbackRuleText, sideSetback, parkingRequired,
} from './rules';

export type BuildingType = 'condo' | 'row' | 'twin' | 'detached';
export const BUILDING_TYPES: { id: BuildingType; label: string }[] = [
  { id: 'condo', label: 'Condominium' },
  { id: 'row', label: 'Row house / townhouse' },
  { id: 'twin', label: 'Twin house (duplex)' },
  { id: 'detached', label: 'Detached house' },
];

export type Input = { ring: LngLat[]; roadEdge: number; W: number; type: BuildingType; zoneId: string };

export type Site = {
  proj: Projection;
  ring: Ring; // local metres, CCW, cleaned
  area: number;
  roadEdge: number;
  W: number;
  frame: Frame; // road frame: v = distance from road edge into plot
  frontage: number;
  zone: Zone;
};

export type FloorUse = 'parking' | 'lobby' | 'residential' | 'house';
export type Floor = { level: number; z0: number; z1: number; use: FloorUse; poly: MultiPoly; area: number; parkingArea: number };

export type CheckStatus = 'pass' | 'fail' | 'info';
export type Check = { id: string; label: string; value: string; limit: string; status: CheckStatus; cite: CiteKey[] };

export type Design = {
  id: string;
  name: string;
  tagline: string;
  floors: Floor[];
  height: number;
  gfa: number;
  coverage: number;
  openSpace: number;
  far: number;
  units: number;
  unitLabel: string;
  parkingRequired: number | null;
  parkingProvided: number | null;
  setbacks: { road: number; side: number };
  envelope: { footprint: MultiPoly; Hcap: number };
  binding: string;
  checks: Check[];
  notes: string[];
};

export type Analysis =
  | { ok: false; error: string }
  | { ok: true; site: Site; edges: { i: number; length: number }[]; designs: Design[]; rules: RuleRow[] };

export type RuleRow = { label: string; value: string; cite: CiteKey[] };

const EFF = 0.65; // sellable / gross
const AVG_UNIT = 35; // m²
const STALL_GROSS = 30; // m² per stall incl. aisles

// ---------------------------------------------------------------- site
export function makeSite(input: Input): { site?: Site; error?: string } {
  if (input.ring.length < 3) return { error: 'Draw a plot with at least 3 corners.' };
  const lng = input.ring.reduce((s, p) => s + p[0], 0) / input.ring.length;
  const lat = input.ring.reduce((s, p) => s + p[1], 0) / input.ring.length;
  const proj = makeProjection([lng, lat]);
  const raw = input.ring.map(proj.fwd);
  const ring = cleanRing(raw);
  if (ring.length < 3) return { error: 'Plot is degenerate.' };
  if (selfIntersects(ring)) return { error: 'Plot outline crosses itself — move a corner to fix it.' };
  const area = Math.abs(signedArea(ring));
  if (area < 40) return { error: 'Plot is smaller than 40 m².' };
  if (area > 200000) return { error: 'Plot is larger than 20 ha — this tool is for single development plots.' };
  // map road edge index if the ring was reversed by cleanRing
  const n = ring.length;
  // map the user's road edge onto the cleaned ring geometrically (cleaning may drop/reverse vertices)
  const ri = Math.min(Math.max(0, input.roadEdge), raw.length - 1);
  const ra = raw[ri], rb = raw[(ri + 1) % raw.length];
  const mid = { x: (ra.x + rb.x) / 2, y: (ra.y + rb.y) / 2 };
  let roadEdge = 0, best = Infinity;
  for (let i = 0; i < n; i++) {
    const dd = distPointSeg(mid, ring[i], ring[(i + 1) % n]);
    if (dd < best) { best = dd; roadEdge = i; }
  }
  const zone = ZONES.find((z) => z.id === input.zoneId) ?? Y9;
  const frame = edgeFrame(ring, roadEdge);
  const frontage = len(sub(ring[(roadEdge + 1) % n], ring[roadEdge]));
  return { site: { proj, ring, area, roadEdge, W: input.W, frame, frontage, zone } };
}

/** Converts an edge index in the user's (lng/lat) ring to the cleaned ring and back are identical unless reversed. */
export function vOf(site: Site, p: V2) {
  return toFrame(site.frame, p).y;
}
export const heightLimitAt = (site: Site, p: V2) => Math.max(0, 2 * (site.W + vOf(site, p)));

function minV(site: Site, mp: MultiPoly) {
  let m = Infinity;
  for (const r of ringsOf(mp)) for (const p of r) m = Math.min(m, vOf(site, p));
  return m;
}

/** Part of `base` where a floor whose top is at zTop is under the road height plane. */
export function underPlane(site: Site, base: MultiPoly, zTop: number): MultiPoly {
  const v0 = zTop / 2 - site.W;
  if (!base.length) return base;
  if (minV(site, base) >= v0 - 1e-6) return base;
  return intersect(base, halfPlane(site.frame, v0, true));
}

function setbacksArray(site: Site, road: number, side: number) {
  return site.ring.map((_, i) => (i === site.roadEdge ? road : side));
}

function requiredSetbacks(type: BuildingType, site: Site, H: number, G: number) {
  let road: number;
  if (type === 'condo') road = roadSetback(site.W, H, false);
  else if (type === 'detached') road = roadSetback(site.W, H, H <= 8);
  // twin: cl.41 para 2 lists row/shop houses but not twin houses, so a ≤2-storey, ≤8 m twin
  // uses the small-building rule; cl.37 adds a 3 m front yard. Row houses always use para 2.
  else if (type === 'twin') road = Math.max(3, roadSetback(site.W, H, H <= 8));
  else road = Math.max(3, roadSetback(site.W, H, false));
  if (G >= EXTRA_LARGE_M2) road = Math.max(road, 6);
  const side = sideSetback(H, G);
  return { road, side };
}

function perimeter(mp: MultiPoly) {
  let s = 0;
  for (const r of ringsOf(mp)) for (let i = 0; i < r.length; i++) s += len(sub(r[(i + 1) % r.length], r[i]));
  return s;
}

/** Shrink a footprint uniformly until its area ≤ maxArea (Newton on area(t) ≈ A0 − P·t). */
function shrinkTo(mp: MultiPoly, maxArea: number): MultiPoly {
  if (mpArea(mp) <= maxArea) return mp;
  if (maxArea <= 1) return [];
  const target = maxArea * 0.998;
  let t = 0, cur = mp;
  for (let k = 0; k < 8; k++) {
    const a = mpArea(cur), P = perimeter(cur);
    if (a <= maxArea && a >= target - 1) return cur;
    if (!cur.length || P <= 0) break;
    t += (a - target) / P;
    if (t <= 0) t = 0.01;
    // clip back to the original: Clipper's mitred inset can poke outward at arc-shaped corners
    cur = intersect(offset(mp, -t), mp);
  }
  // fallback: keep shrinking until under the cap
  while (cur.length && mpArea(cur) > maxArea) { t += 0.1; cur = intersect(offset(mp, -t), mp); }
  return cur;
}

// ---------------------------------------------------------------- condo
type Level = { z0: number; z1: number; use: FloorUse };

const planeCache = new WeakMap<MultiPoly, Map<number, MultiPoly>>();
function underPlaneCached(site: Site, base: MultiPoly, zTop: number) {
  let m = planeCache.get(base);
  if (!m) planeCache.set(base, (m = new Map()));
  let r = m.get(zTop);
  if (!r) m.set(zTop, (r = underPlane(site, base, zTop)));
  return r;
}

function stack(site: Site, basePerLevel: (k: number) => MultiPoly, levels: Level[], gfaCap: number, minPlate: number, parkingShareGround = 0.7) {
  const floors: Floor[] = [];
  let gfa = 0;
  let stop = '';
  for (let k = 0; k < levels.length; k++) {
    const L = levels[k];
    const poly = underPlaneCached(site, basePerLevel(k), L.z1);
    const area = mpArea(poly);
    if (area < minPlate) { stop = k === 0 ? 'no buildable area' : 'road height plane (MR55 cl.44)'; break; }
    if (gfa + area > gfaCap + 1e-6) { stop = 'floor area cap'; break; }
    const parkingArea = L.use === 'parking' ? area : L.use === 'lobby' ? area * parkingShareGround : 0;
    floors.push({ level: k + 1, z0: L.z0, z1: L.z1, use: L.use, poly, area, parkingArea });
    gfa += area;
  }
  if (!stop) stop = 'height limit of the type';
  return { floors, gfa, stop };
}

function condoLevels(nPark: number, totalFloors: number): Level[] {
  const out: Level[] = [];
  let z = 0;
  for (let k = 0; k < totalFloors; k++) {
    const h = k === 0 ? 4.5 : 3.0;
    const use: FloorUse = k === 0 ? 'lobby' : k < nPark ? 'parking' : 'residential';
    out.push({ z0: z, z1: z + h, use });
    z += h;
  }
  return out;
}

function finishCondo(
  site: Site, id: string, name: string, tagline: string,
  build: (nPark: number) => { floors: Floor[]; gfa: number; stop: string },
  envelope: { footprint: MultiPoly; Hcap: number }, notes: string[],
): Design {
  let res = build(1), nPark = 1;
  for (; nPark <= 10; nPark++) {
    res = build(nPark);
    const { units, req, prov } = condoNumbers(res.floors, res.gfa);
    void units;
    if (prov >= req) break;
  }
  const { units, req, prov } = condoNumbers(res.floors, res.gfa);
  const d = baseDesign(site, 'condo', id, name, tagline, res.floors, envelope, notes);
  d.units = units;
  d.unitLabel = `units (avg ${AVG_UNIT} m², ${Math.round(EFF * 100)}% efficiency)`;
  d.parkingRequired = req;
  d.parkingProvided = prov;
  d.binding = res.stop;
  d.notes.push(`${Math.min(nPark, 10)} parking level(s) incl. ground floor (70% parking, 30% lobby).`);
  return d;
}

function condoNumbers(floors: Floor[], gfa: number) {
  const res = floors.filter((f) => f.use === 'residential').reduce((s, f) => s + f.area, 0);
  const units = Math.floor((res * EFF) / AVG_UNIT);
  const req = parkingRequired(gfa, units, AVG_UNIT);
  const prov = Math.floor(floors.reduce((s, f) => s + f.parkingArea, 0) / STALL_GROSS);
  return { units, req, prov };
}

function coverageCap(site: Site, gfaTarget: number, highRise: boolean) {
  const A = site.area;
  return Math.max(0, Math.min(A / 1.3, A - site.zone.osr * gfaTarget, highRise ? 0.7 * A : Infinity));
}

function condoDesigns(site: Site): Design[] {
  const A = site.area;
  const farCap = site.zone.far * A;
  const canHigh = site.W >= 10 && site.frontage >= 12;
  const out: Design[] = [];

  // Design A — tower on podium (high-rise) or compact block (low-rise) when the road is too narrow
  if (canHigh) {
    const gfaCap = Math.min(farCap, site.W >= 18 ? Infinity : 30000);
    const sb = requiredSetbacks('condo', site, 100, gfaCap);
    const buildable = insetPerEdge(site.ring, setbacksArray(site, sb.road, sb.side));
    const podium = shrinkTo(buildable, coverageCap(site, gfaCap, true));
    const towerRect = largestRect(podium, site.frame, { maxDepth: 24, maxLen: 48, preferFar: true, maxArea: 1150 });
    const tower: MultiPoly = towerRect ? intersect(ringToMp(towerRect), podium) : [];
    out.push(finishCondo(site, 'A', 'A · Podium + tower', 'High-rise: parking podium with a slender tower set back toward the rear, stepped under the road height plane.',
      (nPark) => stack(site, (k) => (k < nPark ? podium : tower), condoLevels(nPark, 90), gfaCap, 120),
      { footprint: buildable, Hcap: Infinity },
      [`Road ${site.W} m ≥ 10 m and frontage ${site.frontage.toFixed(1)} m ≥ 12 m, so a high-rise is permitted (MR33).`]));
  } else {
    const gfaCap = Math.min(farCap, EXTRA_LARGE_M2 - 1);
    const sb = requiredSetbacks('condo', site, 22.5, gfaCap);
    const buildable = insetPerEdge(site.ring, setbacksArray(site, sb.road, sb.side));
    const foot = shrinkTo(buildable, coverageCap(site, gfaCap, false));
    const r = largestRect(foot, site.frame, { maxDepth: 22, maxLen: 80 });
    const block: MultiPoly = r ? intersect(ringToMp(r), foot) : [];
    out.push(finishCondo(site, 'A', 'A · Compact low-rise block', 'Rectangular 7-storey block under 23 m: the high-rise route is closed on this road.',
      (nPark) => stack(site, () => block, condoLevels(nPark, 7), gfaCap, 60),
      { footprint: buildable, Hcap: HIGH_RISE_M },
      [site.W < 10 ? `Road ${site.W} m < 10 m: high-rise (≥23 m) and ≥10,000 m² buildings are not allowed (MR33 cl.2).` : `Frontage ${site.frontage.toFixed(1)} m < 12 m: high-rise not allowed (MR33 cl.2).`]));
  }

  // Design B — plot-following low-rise slab (<23 m, <10,000 m²): avoids MR33 entirely
  {
    const gfaCap = Math.min(farCap, EXTRA_LARGE_M2 - 1);
    const sb = requiredSetbacks('condo', site, 22.5, gfaCap);
    const buildable = insetPerEdge(site.ring, setbacksArray(site, sb.road, sb.side));
    const foot = shrinkTo(buildable, coverageCap(site, gfaCap, false));
    out.push(finishCondo(site, 'B', 'B · Low-rise slab (<23 m)', 'Follows the plot outline at the minimum setbacks; 7 storeys, under the high-rise and 10,000 m² thresholds (no MR33, faster permit).',
      (nPark) => stack(site, () => foot, condoLevels(nPark, 7), gfaCap, 60),
      { footprint: buildable, Hcap: HIGH_RISE_M },
      ['Low-rise route: 3 m side setbacks instead of 6 m, no 6 m fire lane, no ≥10 m road requirement.']));
  }
  return out;
}

// ---------------------------------------------------------------- houses
type RowParams = {
  unitW: number; unitD: number; maxPerRow: number; rowGap: number; storeys: number; floorH: number;
  bands: number; laneW: number;
};

function placeRows(site: Site, buildable: MultiPoly, p: RowParams) {
  const f = site.frame;
  const local = mapMp(buildable, (q) => toFrame(f, q));
  let vMin = Infinity, vMax = -Infinity, uMin = Infinity, uMax = -Infinity;
  for (const r of ringsOf(local)) for (const q of r) {
    vMin = Math.min(vMin, q.y); vMax = Math.max(vMax, q.y);
    uMin = Math.min(uMin, q.x); uMax = Math.max(uMax, q.x);
  }
  const fits = (u0: number, v0: number) => {
    const pts: V2[] = [];
    const nu = Math.max(2, Math.ceil(p.unitW)), nv = Math.max(2, Math.ceil(p.unitD));
    for (let i = 0; i <= nu; i++) { pts.push({ x: u0 + (p.unitW * i) / nu, y: v0 }); pts.push({ x: u0 + (p.unitW * i) / nu, y: v0 + p.unitD }); }
    for (let j = 0; j <= nv; j++) { pts.push({ x: u0, y: v0 + (p.unitD * j) / nv }); pts.push({ x: u0 + p.unitW, y: v0 + (p.unitD * j) / nv }); }
    return pts.every((q) => pointInMp(q, local));
  };
  const placeBand = (v0: number, b: number) => {
    const out: { rects: Ring[]; band: number }[] = [];
    let u = uMin, lastRowEnd = -Infinity, cur: Ring[] = [];
    const flush = () => { if (cur.length) { out.push({ rects: cur, band: b }); lastRowEnd = u; } cur = []; };
    while (u + p.unitW <= uMax + 1e-6) {
      if (cur.length === 0 && u < lastRowEnd + p.rowGap) { u = lastRowEnd + p.rowGap; continue; }
      if (fits(u, v0)) {
        cur.push([{ x: u, y: v0 }, { x: u + p.unitW, y: v0 }, { x: u + p.unitW, y: v0 + p.unitD }, { x: u, y: v0 + p.unitD }]);
        u += p.unitW;
        if (cur.length >= p.maxPerRow) flush();
      } else {
        if (cur.length) flush();
        u += 0.25;
      }
    }
    flush();
    return out;
  };
  const rows: { rects: Ring[]; band: number }[] = [];
  let vStart = vMin;
  for (let b = 0; b < p.bands && vStart + p.unitD <= vMax + 1e-6; b++) {
    // slide the band back from the front line until it holds the most units (irregular fronts)
    let best: { rects: Ring[]; band: number }[] = [], bestV = vStart, bestN = 0;
    for (let v0 = vStart; v0 <= Math.min(vStart + 20, vMax - p.unitD + 1e-6); v0 += 0.5) {
      const r = placeBand(v0, b);
      const cnt = r.reduce((s2, x) => s2 + x.rects.length, 0);
      if (cnt > bestN) { best = r; bestN = cnt; bestV = v0; }
    }
    if (!bestN) break;
    rows.push(...best);
    // next band: rear yard 2 m + internal lane + front yard 3 m
    vStart = bestV + p.unitD + 2 + p.laneW + 3;
  }
  return rows.map((r) => ({ band: r.band, rects: r.rects.map((rr) => rr.map((q) => ({ x: f.o.x + f.u.x * q.x + f.v.x * q.y, y: f.o.y + f.u.y * q.x + f.v.y * q.y }))) }));
}

function houseDesign(site: Site, type: BuildingType, id: string, name: string, tagline: string, p: RowParams): Design {
  const H = p.storeys * p.floorH;
  const sb = requiredSetbacks(type, site, H, 0);
  const buildable = insetPerEdge(site.ring, setbacksArray(site, sb.road, sb.side));
  let rows = placeRows(site, buildable, p);
  // keep within FAR/OSR & 30%-of-largest-floor open space by dropping rear rows if needed
  const ok = (rs: typeof rows) => {
    const foot = mpArea(union(rs.flatMap((r) => r.rects.map(ringToMp)).flat()));
    const gfa = foot * p.storeys;
    const open = site.area - foot;
    return gfa <= site.zone.far * site.area && open >= site.zone.osr * gfa && open >= 0.3 * foot;
  };
  while (rows.length && !ok(rows)) rows = rows.slice(0, -1);
  const rects = rows.flatMap((r) => r.rects);
  const base: MultiPoly = rects.length ? union(rects.map(ringToMp).flat()) : [];
  const floors: Floor[] = [];
  for (let k = 0; k < p.storeys; k++) {
    const z0 = k * p.floorH, z1 = z0 + p.floorH;
    const poly = underPlane(site, base, z1);
    floors.push({ level: k + 1, z0, z1, use: 'house', poly, area: mpArea(poly), parkingArea: 0 });
  }
  const d = baseDesign(site, type, id, name, tagline, floors.filter((f) => f.area > 0), { footprint: buildable, Hcap: Math.max(9, H) }, []);
  d.units = rects.length;
  d.unitLabel = type === 'detached' ? 'houses' : type === 'twin' ? 'twin-house units' : 'row-house units';
  d.binding = rects.length ? 'plot shape / unit module' : 'no room for a single unit';
  d.notes.push(`Unit ${p.unitW} × ${p.unitD} m, ${p.storeys} storeys (${H} m).`);
  if (p.bands > 1) d.notes.push('Rear rows are served by a 6 m internal lane.');
  (d as Design & { rows: typeof rows }).rows = rows;
  return d;
}

function houseDesigns(site: Site, type: BuildingType): Design[] {
  if (type === 'row') {
    return [
      houseDesign(site, 'row', 'A', 'A · Single row on the road', 'Townhouses 5 m wide fronting the road; rows of ≤8 units (≤40 m) with 4 m gaps.',
        { unitW: 5, unitD: 14, maxPerRow: 8, rowGap: 4, storeys: 3, floorH: 3, bands: 1, laneW: 6 }),
      houseDesign(site, 'row', 'B', 'B · Wide units + internal lane', 'Premium 6.4 m units, more rows behind on a 6 m private lane.',
        { unitW: 6.4, unitD: 12, maxPerRow: 6, rowGap: 4, storeys: 3, floorH: 3, bands: 6, laneW: 6 }),
    ];
  }
  if (type === 'twin') {
    return [
      houseDesign(site, 'twin', 'A', 'A · Twin houses on the road', 'Pairs of 8 m half-houses, 4 m between pairs (2 m each side).',
        { unitW: 8, unitD: 12, maxPerRow: 2, rowGap: 4, storeys: 2, floorH: 3, bands: 1, laneW: 6 }),
      houseDesign(site, 'twin', 'B', 'B · Twin-house estate', 'Pairs on multiple rows served by a 6 m internal lane.',
        { unitW: 7, unitD: 11, maxPerRow: 2, rowGap: 4, storeys: 2, floorH: 3, bands: 6, laneW: 6 }),
    ];
  }
  return [
    villa(site),
    houseDesign(site, 'detached', 'B', 'B · Detached-house estate', '10 × 12 m houses, 4 m apart, rear rows on a 6 m lane.',
      { unitW: 10, unitD: 12, maxPerRow: 1, rowGap: 4, storeys: 2, floorH: 3, bands: 6, laneW: 6 }),
  ];
}

function villa(site: Site): Design {
  const H = 6;
  const sb = requiredSetbacks('detached', site, H, 0);
  const buildable = insetPerEdge(site.ring, setbacksArray(site, sb.road, sb.side));
  const r = largestRect(buildable, site.frame, { maxDepth: 16, maxLen: 18 });
  // largest floor ≤ (A)/1.3 keeps 30%-of-largest-floor open space
  let base: MultiPoly = r ? ringToMp(r) : [];
  base = shrinkTo(base, site.area / 1.3);
  const floors: Floor[] = [0, 1].map((k) => ({ level: k + 1, z0: k * 3, z1: k * 3 + 3, use: 'house' as FloorUse, poly: underPlane(site, base, k * 3 + 3), area: 0, parkingArea: 0 }));
  floors.forEach((f) => (f.area = mpArea(f.poly)));
  const d = baseDesign(site, 'detached', 'A', 'A · Single villa', 'One 2-storey house as large as the setbacks allow (≤18 × 16 m).', floors.filter((f) => f.area > 0), { footprint: buildable, Hcap: 9 }, []);
  d.units = base.length ? 1 : 0;
  d.unitLabel = 'house';
  d.binding = r ? 'house module (18 × 16 m max)' : 'no room for a house';
  return d;
}

// ---------------------------------------------------------------- evaluation
function baseDesign(site: Site, type: BuildingType, id: string, name: string, tagline: string, floors: Floor[], envelope: Design['envelope'], notes: string[]): Design {
  const gfa = floors.reduce((s, f) => s + f.area, 0);
  const height = floors.length ? Math.max(...floors.map((f) => f.z1)) : 0;
  const coverMp = floors.length ? union(floors.flatMap((f) => f.poly)) : [];
  const coverage = mpArea(coverMp);
  const d: Design = {
    id, name, tagline, floors, height, gfa, coverage, openSpace: site.area - coverage, far: gfa / site.area,
    units: 0, unitLabel: 'units', parkingRequired: null, parkingProvided: null,
    setbacks: requiredSetbacks(type, site, height, gfa), envelope, binding: '', checks: [], notes,
  };
  return d;
}

const f1 = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 1 });
const f0 = (x: number) => Math.round(x).toLocaleString('en-US');

export function evaluate(site: Site, type: BuildingType, d: Design): Check[] {
  const C: Check[] = [];
  const A = site.area;
  const add = (id: string, label: string, value: string, limit: string, ok: boolean | null, cite: CiteKey[]) =>
    C.push({ id, label, value, limit, status: ok === null ? 'info' : ok ? 'pass' : 'fail', cite });

  if (!d.floors.length) {
    add('build', 'Something can be built', 'nothing fits', '≥1 floor', false, ['roadSetback', 'sideSetback']);
    return C;
  }
  add('use', `Use permitted in ${site.zone.id}`, BUILDING_TYPES.find((b) => b.id === type)!.label, 'not in cl.16 prohibited list', true, ['y9Purpose']);
  // floors add up
  const sum = d.floors.reduce((s, f) => s + f.area, 0);
  add('sum', 'Floor areas add up', `${f0(sum)} m²`, `= GFA ${f0(d.gfa)} m²`, Math.abs(sum - d.gfa) < 0.5, []);
  add('far', 'Floor area ratio (FAR)', `${d.far.toFixed(2)} (${f0(d.gfa)} m²)`, `≤ ${site.zone.far} (${f0(site.zone.far * A)} m²)`, d.far <= site.zone.far + 1e-6, ['y9Far']);
  const osrNeed = site.zone.osr * d.gfa;
  add('osr', 'Open space ratio (OSR)', `${f0(d.openSpace)} m² (${((d.openSpace / d.gfa) * 100).toFixed(1)}% of GFA)`, `≥ ${(site.zone.osr * 100).toFixed(1)}% → ${f0(osrNeed)} m²`, d.openSpace >= osrNeed - 0.5, ['y9Osr']);
  add('perm', 'Permeable planted area', `${f0(0.5 * osrNeed)} m² to be planted`, `≥50% of OSR open space; ${f0(d.openSpace)} m² available`, d.openSpace >= 0.5 * osrNeed, ['y9Permeable']);
  const maxFloor = Math.max(...d.floors.map((f) => f.area));
  add('os30', 'Open space ≥30% of largest floor', `${f0(d.openSpace)} m²`, `≥ ${f0(0.3 * maxFloor)} m²`, d.openSpace >= 0.3 * maxFloor - 0.5, ['openSpace30']);

  // setbacks measured from geometry
  const req = requiredSetbacks(type, site, d.height, d.gfa);
  const n = site.ring.length;
  let roadMin = Infinity, sideMin = Infinity;
  for (const fl of d.floors) {
    for (let i = 0; i < n; i++) {
      const dist = distMpSeg(fl.poly, site.ring[i], site.ring[(i + 1) % n]);
      if (i === site.roadEdge) roadMin = Math.min(roadMin, dist);
      else sideMin = Math.min(sideMin, dist);
    }
  }
  add('sbRoad', 'Setback from road edge', `${f1(roadMin)} m`, `≥ ${f1(req.road)} m (${roadSetbackRuleText(site.W, d.height, (type === 'detached' || type === 'twin') && d.height <= 8)})`, roadMin >= req.road - 0.01, d.height >= HIGH_RISE_M ? ['roadSetback', 'hrSetback'] : ['roadSetback']);
  if (n > 1) add('sbSide', 'Setback from other boundaries', `${f1(sideMin)} m`, `≥ ${f1(req.side)} m (height ${f1(d.height)} m${d.gfa >= EXTRA_LARGE_M2 ? ', ≥10,000 m²' : ''})`, sideMin >= req.side - 0.01, d.height >= HIGH_RISE_M || d.gfa >= EXTRA_LARGE_M2 ? ['hrSetback'] : ['sideSetback']);

  // height plane: every floor top ≤ 2(W + d) at its nearest point to the road
  let worst = Infinity, worstFloor = 0;
  for (const fl of d.floors) {
    const lim = 2 * (site.W + minV(site, fl.poly));
    if (lim - fl.z1 < worst) { worst = lim - fl.z1; worstFloor = fl.level; }
  }
  add('plane', 'Road height plane (H ≤ 2 × distance to far side of road)', `tightest margin ${f1(worst)} m (floor ${worstFloor})`, '≥ 0 m', worst >= -0.01, ['heightPlane']);

  const hr = d.height >= HIGH_RISE_M, xl = d.gfa >= EXTRA_LARGE_M2;
  add('hrClass', 'Building class', `${f1(d.height)} m, ${f0(d.gfa)} m²`, hr || xl ? `${hr ? 'high-rise' : ''}${hr && xl ? ' + ' : ''}${xl ? 'extra-large' : ''} → MR33 applies` : 'below 23 m and 10,000 m² → MR33 not triggered', null, ['hrAccess']);
  if (hr || xl) {
    const needW = d.gfa > 30000 ? 18 : 10;
    add('hrRoad', 'Access road width (high-rise / extra-large)', `${site.W} m`, `≥ ${needW} m`, site.W >= needW, ['hrAccess']);
    add('hrFront', 'Road frontage', `${f1(site.frontage)} m`, '≥ 12 m', site.frontage >= 12, ['hrAccess']);
    add('hrOpen', 'High-rise open space (30% of site)', `${f0(d.openSpace)} m²`, `≥ ${f0(0.3 * A)} m²`, d.openSpace >= 0.3 * A - 0.5, ['hrOpen']);
  }
  if (type === 'condo') {
    add('park', 'Parking stalls', `${d.parkingProvided} provided`, `≥ ${d.parkingRequired} required`, (d.parkingProvided ?? 0) >= (d.parkingRequired ?? 0), ['parking']);
    const eia = d.units >= 80 || d.gfa >= 4000;
    add('eia', 'EIA report', eia ? 'required' : 'not required', '≥80 units or ≥4,000 m²', null, ['eia']);
  }
  if (type === 'row' || type === 'twin' || type === 'detached') {
    const rows = (d as Design & { rows?: { rects: Ring[] }[] }).rows ?? [];
    if (type === 'row') {
      const maxRow = Math.max(0, ...rows.map((r) => r.rects.length));
      const rowLen = Math.max(0, ...rows.map((r) => r.rects.length * len(sub(r.rects[0][1], r.rects[0][0]))));
      add('rowLen', 'Row length', `${maxRow} units, ${f1(rowLen)} m`, '≤10 units and ≤40 m', maxRow <= 10 && rowLen <= 40 + 1e-6, ['rowHouse']);
      add('rowStoreys', 'Storeys', `${d.floors.length}`, '≤ 3', d.floors.length <= 3, ['rowHouse']);
    }
    if (type === 'twin') {
      const maxRow = Math.max(0, ...rows.map((r) => r.rects.length));
      add('twinPair', 'Units per building', `${maxRow}`, '= 2 (twin)', maxRow <= 2, ['twinHouse']);
    }
  }
  return C;
}

// ---------------------------------------------------------------- envelope mesh
export type Mesh = { tris: number[]; lines: number[] };
export function envelopeMesh(site: Site, footprint: MultiPoly, Hcap: number): Mesh {
  const tris: number[] = [], lines: number[] = [];
  const H = (p: V2) => Math.max(0, Math.min(Hcap, 2 * (site.W + vOf(site, p))));
  const dStar = Hcap / 2 - site.W;
  const pieces: MultiPoly = isFinite(Hcap)
    ? [...intersect(footprint, halfPlane(site.frame, dStar, false)), ...intersect(footprint, halfPlane(site.frame, dStar, true))]
    : footprint;
  for (const poly of pieces) {
    const outer = poly.outer.map((p) => new Vector2(p.x, p.y));
    const holes = poly.holes.map((h) => h.map((p) => new Vector2(p.x, p.y)));
    const all = [...outer, ...holes.flat()];
    for (const [a, b, c] of ShapeUtils.triangulateShape(outer, holes)) {
      for (const v of [all[a], all[b], all[c]]) tris.push(v.x, v.y, H(v));
    }
  }
  for (const r of ringsOf(footprint)) {
    // split edges where they cross the cap line so wall tops stay straight
    const pts: V2[] = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      pts.push(a);
      if (isFinite(Hcap)) {
        const va = vOf(site, a), vb = vOf(site, b);
        if ((va - dStar) * (vb - dStar) < 0) {
          const t = (dStar - va) / (vb - va);
          pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
      }
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const ha = H(a), hb = H(b);
      tris.push(a.x, a.y, 0, b.x, b.y, 0, b.x, b.y, hb, a.x, a.y, 0, b.x, b.y, hb, a.x, a.y, ha);
      lines.push(a.x, a.y, ha, b.x, b.y, hb, a.x, a.y, 0, b.x, b.y, 0);
      // vertical edge only at real corners (skip the many vertices of rounded setback arcs)
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const d1 = sub(a, prev), d2 = sub(b, a);
      const turn = Math.abs(Math.atan2(d1.x * d2.y - d1.y * d2.x, d1.x * d2.x + d1.y * d2.y));
      if (turn > 0.35) lines.push(a.x, a.y, 0, a.x, a.y, ha);
    }
  }
  return { tris, lines };
}

// ---------------------------------------------------------------- entry
export function analyze(input: Input): Analysis {
  const { site, error } = makeSite(input);
  if (!site) return { ok: false, error: error! };
  const designs = input.type === 'condo'
    ? condoDesigns(site)
    : houseDesigns(site, input.type);
  for (const d of designs) d.checks = evaluate(site, input.type, d);
  const n = site.ring.length;
  const edges = site.ring.map((p, i) => ({ i, length: len(sub(site.ring[(i + 1) % n], p)) }));
  return { ok: true, site, edges, designs, rules: ruleRows(site, input.type) };
}

function ruleRows(site: Site, type: BuildingType): RuleRow[] {
  const z = site.zone, A = site.area, W = site.W;
  const rows: RuleRow[] = [
    { label: 'Zone', value: `${z.id} — ${z.nameEn}`, cite: ['y9Purpose'] },
    { label: 'Max floor area (FAR)', value: `${z.far} : 1 → ${f0(z.far * A)} m² on ${f0(A)} m²`, cite: ['y9Far'] },
    { label: 'Min open space (OSR)', value: `${(z.osr * 100).toFixed(1)}% of total floor area, half of it planted`, cite: ['y9Osr', 'y9Permeable'] },
    { label: 'Open space (building control)', value: '≥30% of the largest floor', cite: ['openSpace30'] },
    { label: 'Height plane', value: `H ≤ 2 × (${W} m + distance from road edge) → ${f0(2 * W)} m at the road line`, cite: ['heightPlane'] },
    { label: 'Road setback', value: `low-rise: ${f1(roadSetback(W, 20, false))} m · high-rise: ${f1(roadSetback(W, 30, false))} m`, cite: ['roadSetback'] },
    { label: 'Side / rear setback', value: '≤9 m: 2 m · 9–23 m: 3 m · ≥23 m or ≥10,000 m²: 6 m', cite: ['sideSetback', 'hrSetback'] },
    {
      label: 'High-rise (≥23 m) / ≥10,000 m²',
      value: W >= 10 && site.frontage >= 12 ? `allowed: road ${W} m ≥ 10 m, frontage ${f1(site.frontage)} m ≥ 12 m` : `NOT allowed: needs road ≥10 m and frontage ≥12 m (have ${W} m, ${f1(site.frontage)} m)`,
      cite: ['hrAccess'],
    },
  ];
  if (type === 'condo') {
    rows.push({ label: 'Parking', value: '1 stall / 120 m² floor area (>2,000 m²) or 1 / unit ≥60 m²', cite: ['parking'] });
    rows.push({ label: 'EIA', value: 'required for ≥80 units or ≥4,000 m²', cite: ['eia'] });
  }
  if (type === 'row') rows.push({ label: 'Row houses', value: 'width ≥4 m, depth ≤24 m, ≤3 storeys, front 3 m / rear 2 m, ≤10 units & ≤40 m per row', cite: ['rowHouse'] });
  if (type === 'twin') rows.push({ label: 'Twin houses', value: 'front 3 m, rear 2 m, side 2 m', cite: ['twinHouse'] });
  return rows;
}

export { centroid };
