// Find the public road a plot faces, from the basemap's OpenStreetMap road lines.
// OSM rarely records right-of-way width in Bangkok, so width is a class-based default the user can override.
import type { Map as MLMap } from 'maplibre-gl';
import { type LngLat, makeProjection, distPointSeg, sub, len, dot, type V2 } from '../core/geo';
import type { RoadInfo } from '../store';

// Typical Bangkok right-of-way widths by OSM class (m). Defaults only — always editable.
export const CLASS_WIDTH: Record<string, number> = {
  motorway: 40, trunk: 40, primary: 30, secondary: 24, tertiary: 16, minor: 8, service: 6,
};
const SKIP = new Set(['path', 'rail', 'transit', 'ferry', 'aerialway', 'track', 'busway', 'raceway', 'bridge', 'pier']);

type Seg = { a: V2; b: V2; cls: string; name: string };

export function detectRoad(map: MLMap, ring: LngLat[]): { edge: number; info: NonNullable<RoadInfo> } | null {
  if (ring.length < 3) return null;
  const proj = makeProjection(ring[0]);
  const local = ring.map(proj.fwd);
  const segs: Seg[] = [];
  const names: Seg[] = [];
  const collect = (layer: string, out: Seg[]) => {
    for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: layer })) {
      const p = f.properties as Record<string, string>;
      if (SKIP.has(p.class) || p.brunnel === 'tunnel') continue;
      const g = f.geometry;
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      for (const l of lines) for (let i = 0; i + 1 < l.length; i++) {
        const a = proj.fwd(l[i] as LngLat), b = proj.fwd(l[i + 1] as LngLat);
        if (Math.min(len(a), len(b)) > 400) continue;
        out.push({ a, b, cls: p.class, name: p['name:en'] || p.name_en || p['name:latin'] || p.name || '' });
      }
    }
  };
  collect('transportation', segs);
  collect('transportation_name', names);
  let best: { edge: number; seg: Seg; d: number } | null = null;
  for (let i = 0; i < local.length; i++) {
    const p = local[i], q = local[(i + 1) % local.length];
    const e = sub(q, p), el = len(e);
    if (el < 2) continue;
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    for (const s of segs) {
      const sd = sub(s.b, s.a), sl = len(sd);
      if (sl < 0.5) continue;
      const cos = Math.abs(dot(e, sd)) / (el * sl);
      if (cos < 0.8) continue; // roughly parallel only
      const d = distPointSeg(mid, s.a, s.b);
      // OSM lines are centrelines (or carriageways): a plot edge sits about W/2 from them.
      // Score by distance past the expected road edge, with a bonus for wider roads.
      const w = CLASS_WIDTH[s.cls] ?? 8;
      const score = Math.max(0, d - w / 2) - 0.1 * w;
      if (d < w / 2 + 15 && (!best || score < best.d)) best = { edge: i, seg: s, d: score };
    }
  }
  if (!best) return null;
  const p = local[best.edge], q = local[(best.edge + 1) % local.length];
  const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  let name = best.seg.name;
  if (!name) {
    let nd = 25;
    for (const s of names) {
      const d = distPointSeg(mid, s.a, s.b);
      if (d < nd && s.name) { nd = d; name = s.name; }
    }
  }
  return {
    edge: best.edge,
    info: { name: name || 'unnamed road', cls: best.seg.cls, dist: distPointSeg(mid, best.seg.a, best.seg.b), width: CLASS_WIDTH[best.seg.cls] ?? 8 },
  };
}
