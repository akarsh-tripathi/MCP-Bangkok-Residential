import { describe, it, expect } from 'vitest';
import { analyze, makeSite, envelopeMesh, type Input } from '../src/core/engine';
import { insetPerEdge, mpArea, makeProjection, type LngLat } from '../src/core/geo';

// Build lng/lat rings from local metre coordinates near Thonglor.
const O: LngLat = [100.5830, 13.7305];
const P = makeProjection(O);
const ll = (pts: [number, number][]): LngLat[] => pts.map(([x, y]) => P.inv({ x, y }));

const rect = ll([[0, 0], [40, 0], [40, 50], [0, 50]]); // 2,000 m², road on edge 0 (y=0)
const lShape = ll([[0, 0], [60, 0], [60, 30], [25, 30], [25, 70], [0, 70]]); // concave
const weird = ll([[0, 0], [45, -5], [70, 20], [52, 48], [30, 35], [8, 60], [-10, 25]]);

const run = (ring: LngLat[], over: Partial<Input> = {}) =>
  analyze({ ring, roadEdge: 0, W: 20, type: 'condo', zoneId: 'ย.9', ...over });

describe('geometry', () => {
  it('projects with < 1 cm round-trip error', () => {
    const q = P.fwd(P.inv({ x: 123.4, y: -56.7 }));
    expect(Math.abs(q.x - 123.4)).toBeLessThan(0.01);
    expect(Math.abs(q.y + 56.7)).toBeLessThan(0.01);
  });
  it('per-edge inset of a rectangle has exact area', () => {
    const { site } = makeSite({ ring: rect, roadEdge: 0, W: 20, type: 'condo', zoneId: 'ย.9' });
    const mp = insetPerEdge(site!.ring, [2, 3, 3, 3]);
    expect(mpArea(mp)).toBeCloseTo((40 - 6) * (50 - 5), 0);
  });
  it('inset of a concave L keeps the re-entrant corner area', () => {
    const { site } = makeSite({ ring: lShape, roadEdge: 0, W: 20, type: 'condo', zoneId: 'ya' });
    const mp = insetPerEdge(site!.ring, site!.ring.map(() => 3));
    // arms 54×24 + 19×40, plus the 3×3 corner square at the re-entrant vertex minus its quarter disc
    const expected = 54 * 24 + 19 * 40 + (9 - (Math.PI * 9) / 4);
    expect(mpArea(mp)).toBeCloseTo(expected, 1);
  });
});

describe('condo', () => {
  for (const [name, ring] of [['rect', rect], ['L', lShape], ['irregular', weird]] as const) {
    for (const W of [6, 12, 30]) {
      it(`${name} plot, road ${W} m: two designs, all checks pass`, () => {
        const a = run(ring, { W });
        expect(a.ok).toBe(true);
        if (!a.ok) return;
        expect(a.designs.length).toBe(2);
        for (const d of a.designs) {
          const fails = d.checks.filter((c) => c.status === 'fail');
          expect(fails, `${d.name}: ${JSON.stringify(fails)}`).toEqual([]);
          expect(d.gfa).toBeGreaterThan(0);
          expect(Math.abs(d.floors.reduce((s, f) => s + f.area, 0) - d.gfa)).toBeLessThan(0.5);
        }
      });
    }
  }
  it('narrow road forbids high-rise', () => {
    const a = run(rect, { W: 8 });
    if (!a.ok) throw new Error();
    for (const d of a.designs) expect(d.height).toBeLessThan(23);
  });
  it('wide road allows a tower taller than 23 m', () => {
    const a = run(ll([[0, 0], [70, 0], [70, 80], [0, 80]]), { W: 30 });
    if (!a.ok) throw new Error();
    expect(a.designs[0].height).toBeGreaterThan(23);
  });
  it('road edge choice changes the result', () => {
    const a = run(weird, { roadEdge: 0, W: 12 }), b = run(weird, { roadEdge: 3, W: 12 });
    if (!a.ok || !b.ok) throw new Error();
    expect(a.designs[0].gfa).not.toBeCloseTo(b.designs[0].gfa, 0);
  });
  it('clockwise input is handled', () => {
    const a = run([...rect].reverse(), { roadEdge: 2 }); // reversed: edge 2 is the original edge 0
    if (!a.ok) throw new Error();
    expect(a.site.frontage).toBeCloseTo(40, 0);
  });
  it('rejects self-intersecting plot', () => {
    const a = run(ll([[0, 0], [40, 40], [40, 0], [0, 40]]));
    expect(a.ok).toBe(false);
  });
});

describe('houses', () => {
  for (const type of ['row', 'twin', 'detached'] as const) {
    for (const [name, ring] of [['rect', rect], ['L', lShape], ['irregular', weird]] as const) {
      it(`${type} on ${name}: designs pass`, () => {
        const a = run(ring, { type, W: 8 });
        if (!a.ok) throw new Error(a.error);
        expect(a.designs.length).toBe(2);
        for (const d of a.designs) {
          expect(d.units).toBeGreaterThan(0);
          expect(d.checks.filter((c) => c.status === 'fail'), d.name).toEqual([]);
        }
      });
    }
  }
});

describe('envelope mesh', () => {
  it('produces triangles with heights under the plane', () => {
    const a = run(weird, { W: 12 });
    if (!a.ok) throw new Error();
    const d = a.designs[1];
    const m = envelopeMesh(a.site, d.envelope.footprint, d.envelope.Hcap);
    expect(m.tris.length % 9).toBe(0);
    expect(m.tris.length).toBeGreaterThan(9);
    for (let i = 2; i < m.tris.length; i += 3) expect(m.tris[i]).toBeLessThanOrEqual(23 + 1e-6);
  });
  it('analysis is fast enough for live editing', () => {
    const t = performance.now();
    for (let i = 0; i < 10; i++) run(weird, { W: 12 + i });
    expect((performance.now() - t) / 10).toBeLessThan(30);
  });
});

describe('verified rule details (MR55 / MR50 text)', () => {
  it('2-storey twin on a 4 m soi: small-building road setback + 3 m front yard, not 6 m from centreline', async () => {
    const { roadSetback } = await import('../src/core/rules');
    expect(Math.max(3, roadSetback(4, 7.5, true))).toBe(3); // cl.41 para 1 → 1 m, cl.37 → 3 m
    expect(roadSetback(4, 9, false)).toBe(4);               // >8 m: 6 m from centreline − 2 m
    expect(roadSetback(15, 9, false)).toBeCloseTo(1.5);     // W/10
    expect(roadSetback(30, 30, false)).toBe(6);             // MR50: high-rise ≥6 m from the road
  });
});
