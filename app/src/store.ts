import { create } from 'zustand';
import type { LngLat } from './core/geo';
import type { BuildingType } from './core/engine';

/** Existing OSM buildings under the drawn plot. */
export type SiteBuildings = { inside: number; insideArea: number; cut: number; cutArea: number };

export type RoadInfo = { name: string; cls: string; dist: number; width: number } | null;

type State = {
  ring: LngLat[];
  roadEdge: number;
  W: number;
  roadManual: boolean; // user picked edge/width themselves → stop auto-detect
  detected: RoadInfo;
  type: BuildingType;
  zoneId: string;
  design: number;
  showEnvelope: boolean;
  drawing: boolean;
  siteBuildings: SiteBuildings | null;
  setSiteBuildings: (b: SiteBuildings | null) => void;
  setRing: (r: LngLat[]) => void;
  setRoadEdge: (i: number) => void;
  setW: (w: number) => void;
  setDetected: (d: RoadInfo, edge: number | null) => void;
  setType: (t: BuildingType) => void;
  setZone: (z: string) => void;
  setDesign: (i: number) => void;
  toggleEnvelope: () => void;
  setDrawing: (b: boolean) => void;
  resetAuto: () => void;
};

// Demo plot: an irregular ~2,600 m² lot on the west side of Thong Lo (Sukhumvit 55), Watthana (zone assumed ย.9; verify on the BMA map).
export const DEMO_RING: LngLat[] = [
  [100.58089, 13.72955],
  [100.58107, 13.7301],
  [100.58066, 13.73018],
  [100.58046, 13.72985],
  [100.58055, 13.72948],
];

export const useStore = create<State>((set) => ({
  ring: DEMO_RING,
  roadEdge: 0,
  W: 20,
  roadManual: false,
  detected: null,
  type: 'condo',
  zoneId: 'ย.9',
  design: 0,
  showEnvelope: true,
  drawing: false,
  siteBuildings: null,
  setSiteBuildings: (siteBuildings) => set((s) => (JSON.stringify(s.siteBuildings) === JSON.stringify(siteBuildings) ? s : { siteBuildings })),
  setRing: (ring) => set((s) => ({ ring, roadEdge: Math.min(s.roadEdge, ring.length - 1) })),
  setRoadEdge: (roadEdge) => set({ roadEdge, roadManual: true }),
  setW: (W) => set({ W: Math.max(1, Math.min(100, W || 1)), roadManual: true }),
  setDetected: (detected, edge) =>
    set((s) => (s.roadManual ? { detected } : { detected, ...(detected ? { W: detected.width } : {}), ...(edge !== null ? { roadEdge: edge } : {}) })),
  setType: (type) => set({ type, design: 0 }),
  setZone: (zoneId) => set({ zoneId }),
  setDesign: (design) => set({ design }),
  toggleEnvelope: () => set((s) => ({ showEnvelope: !s.showEnvelope })),
  setDrawing: (drawing) => set({ drawing }),
  resetAuto: () => set({ roadManual: false }),
}));

export function siteWarningText(b: SiteBuildings): string[] {
  const out: string[] = [];
  const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (b.cut) out.push(`The plot boundary cuts through ${pl(b.cut, 'existing building')} (${b.cutArea.toLocaleString()} m² of ${b.cut === 1 ? 'it' : 'them'} inside the plot). Lot lines usually follow walls or fences, so check the outline against the title deed.`);
  if (b.inside) out.push(`${pl(b.inside, 'existing building')} (${b.insideArea.toLocaleString()} m²) stand${b.inside === 1 ? 's' : ''} on this plot. The designs assume ${b.inside === 1 ? 'it is' : 'they are'} demolished.`);
  return out;
}
