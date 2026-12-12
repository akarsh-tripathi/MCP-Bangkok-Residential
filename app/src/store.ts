import { create } from 'zustand';
import type { LngLat } from './core/geo';
import type { BuildingType } from './core/engine';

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
