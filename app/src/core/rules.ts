// Rule data for Bangkok, zone ย.9, encoded from primary texts.
// Every number used by the engine lives here, with its citation.
// Conventions: W = right-of-way width (m) of the public road the plot fronts.

export type Citation = {
  doc: string; // short doc id
  clause: string;
  url?: string;
  th?: string; // original Thai wording (where verified)
  confidence: 'verified' | 'secondary' | 'assumption';
  note?: string;
};

export const DOCS = {
  CP2556: {
    name: 'Bangkok Comprehensive Plan B.E. 2556 (2013) — Ministerial Regulation',
    url: 'https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf',
  },
  MR55: {
    name: 'Ministerial Regulation No. 55 B.E. 2543 (2000), Building Control Act',
    url: 'https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf',
  },
  MR33: {
    name: 'Ministerial Regulation No. 33 B.E. 2535 (1992) — high-rise / extra-large buildings',
    url: 'https://download.asa.or.th/03media/04law/cba/mr/mr35-33.pdf',
  },
  MR50: {
    name: 'Ministerial Regulation No. 50 B.E. 2540 (1997) — amends MR33 cl.1–8',
    url: 'https://download.asa.or.th/03media/04law/cba/mr/mr40-50.pdf',
  },
  MR7: {
    name: 'Ministerial Regulation No. 7 B.E. 2517, as amended by No. 41 — parking',
    url: 'https://www.autospinn.com/2022/05/condo-car-parking-law-89798',
  },
  BMA2544: {
    name: 'Bangkok Building Control Bylaw B.E. 2544 (2001)',
    url: 'https://www.sanook.com/women/229021/',
  },
  EIA: {
    name: 'MoNRE notification on projects requiring EIA (condominiums)',
    url: 'https://www.checkraka.com/condo/article/111264',
  },
} as const;

export type ZoneId = string;
export type Zone = {
  id: ZoneId;
  nameEn: string;
  color: string;
  far: number;
  osr: number; // min open space as fraction of total floor area
  clause: string;
  supported: boolean;
};

// Full 2013 zone table (cl. 8–33). Only ย.9 is supported end-to-end.
export const ZONES: Zone[] = [
  ['ย.1', 'Low-density residential', '#f7e94b', 1, 0.4, '8'],
  ['ย.2', 'Low-density residential', '#f7e94b', 1.5, 0.2, '9'],
  ['ย.3', 'Low-density residential', '#f7e94b', 2.5, 0.125, '10'],
  ['ย.4', 'Low-density residential', '#f7e94b', 3, 0.1, '11'],
  ['ย.5', 'Medium-density residential', '#f39c33', 4, 0.075, '12'],
  ['ย.6', 'Medium-density residential', '#f39c33', 4.5, 0.065, '13'],
  ['ย.7', 'Medium-density residential', '#f39c33', 5, 0.06, '14'],
  ['ย.8', 'High-density residential', '#9a5b2e', 6, 0.05, '15'],
  ['ย.9', 'High-density residential', '#9a5b2e', 7, 0.045, '16'],
  ['ย.10', 'High-density residential', '#9a5b2e', 8, 0.04, '17'],
  ['พ.1', 'Commercial', '#e8413c', 5, 0.06, '18'],
  ['พ.2', 'Commercial', '#e8413c', 6, 0.05, '19'],
  ['พ.3', 'Commercial', '#e8413c', 7, 0.045, '20'],
  ['พ.4', 'Commercial', '#e8413c', 8, 0.04, '21'],
  ['พ.5', 'Commercial (CBD)', '#e8413c', 10, 0.03, '22'],
].map(([id, nameEn, color, far, osr, clause]) => ({
  id: id as string,
  nameEn: nameEn as string,
  color: color as string,
  far: far as number,
  osr: osr as number,
  clause: clause as string,
  supported: id === 'ย.9',
}));

export const Y9 = ZONES.find((z) => z.id === 'ย.9')!;

export const CITE = {
  y9Purpose: {
    doc: 'CP2556', clause: 'cl.16', confidence: 'verified',
    th: 'ที่ดินประเภท ย. 9 เป็นที่ดินประเภทที่อยู่อาศัยหนาแน่นมาก…',
    note: 'Prohibited-use list (factories, fuel depots, large hotels/markets/offices off wide roads…) does not include detached, twin, row houses or multi-family residential.',
  },
  y9Far: {
    doc: 'CP2556', clause: 'cl.16 para.(1)', confidence: 'verified',
    th: 'มีอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินไม่เกิน 7 : 1',
  },
  y9Osr: {
    doc: 'CP2556', clause: 'cl.16 para.(2)', confidence: 'verified',
    th: 'มีอัตราส่วนของที่ว่างต่อพื้นที่อาคารรวมไม่น้อยกว่าร้อยละสี่จุดห้า',
  },
  y9Permeable: {
    doc: 'CP2556', clause: 'cl.16 para.(2)', confidence: 'verified',
    th: 'ให้มีพื้นที่น้ำซึมผ่านได้เพื่อปลูกต้นไม้ไม่น้อยกว่าร้อยละห้าสิบของพื้นที่ว่าง',
  },
  roadSetback: {
    doc: 'MR55', clause: 'cl.41', confidence: 'verified',
    th: 'อาคารที่สูงเกินสองชั้นหรือเกิน 8 เมตร ห้องแถว ตึกแถว บ้านแถว … (1) ถ้าถนนสาธารณะนั้นมีความกว้างน้อยกว่า 10 เมตร ให้ร่นแนวอาคารห่างจากกึ่งกลางถนนสาธารณะอย่างน้อย 6 เมตร (2) … ตั้งแต่ 10 เมตรขึ้นไป แต่ไม่เกิน 20 เมตร … อย่างน้อย 1 ใน 10 ของความกว้างของถนนสาธารณะ (3) … เกิน 20 เมตรขึ้นไป … อย่างน้อย 2 เมตร',
    note: 'Buildings >2 storeys or >8 m, and row/shop houses: road <10 m → ≥6 m from road centreline; 10–20 m → ≥W/10 from the road edge; >20 m → ≥2 m. Any building on a road <6 m: ≥3 m from centreline.',
  },
  heightPlane: {
    doc: 'MR55', clause: 'cl.44', confidence: 'verified',
    th: 'ความสูงของอาคารไม่ว่าจากจุดหนึ่งจุดใด ต้องไม่เกินสองเท่าของระยะราบ วัดจากจุดนั้นไปตั้งฉากกับแนวเขตด้านตรงข้ามของถนนสาธารณะที่อยู่ใกล้อาคารนั้นที่สุด',
    note: 'Height at any point ≤ 2 × horizontal distance from that point to the far boundary of the nearest public road.',
  },
  sideSetback: {
    doc: 'MR55', clause: 'cl.50', confidence: 'verified',
    th: 'อาคารที่มีความสูงไม่เกิน 9 เมตร ผนังหรือระเบียงต้องอยู่ห่างเขตที่ดินไม่น้อยกว่า 2 เมตร อาคารที่มีความสูงเกิน 9 เมตร แต่ไม่ถึง 23 เมตร … ไม่น้อยกว่า 3 เมตร',
    note: 'Walls with windows/doors/vents or balconies: ≥2 m from the boundary if height ≤9 m; ≥3 m if 9–23 m. (Blind walls may be closer — not used.)',
  },
  openSpace30: {
    doc: 'MR55', clause: 'cl.33(1)', confidence: 'verified',
    th: 'อาคารอยู่อาศัย และอาคารอยู่อาศัยรวม ต้องมีที่ว่างไม่น้อยกว่า 30 ใน 100 ส่วนของพื้นที่ชั้นใดชั้นหนึ่งที่มากที่สุดของอาคาร',
    note: 'Houses and condominiums: open space ≥30% of the largest floor.',
  },
  rowHouse: {
    doc: 'MR55', clause: 'cl.3, 4, 36', confidence: 'verified',
    th: 'บ้านแถวต้องมีที่ว่างด้านหน้า … ไม่น้อยกว่า 3 เมตร และ … ด้านหลัง … ไม่น้อยกว่า 2 เมตร',
    note: 'Row house: unit width ≥4 m, depth 4–24 m, ≤3 storeys; ≤10 units and ≤40 m per row (cl.4); front yard ≥3 m, rear ≥2 m, ≥4 m between rows (cl.36).',
  },
  twinHouse: {
    doc: 'MR55', clause: 'cl.37', confidence: 'verified',
    th: 'บ้านแฝดต้องมีที่ว่างด้านหน้าและด้านหลัง … ไม่น้อยกว่า 3 เมตรและ 2 เมตรตามลำดับ และมีที่ว่างด้านข้างกว้างไม่น้อยกว่า 2 เมตร',
    note: 'Twin house: front ≥3 m, rear ≥2 m, side ≥2 m.',
  },
  hrAccess: {
    doc: 'MR50', clause: 'cl.5 (replaces MR33 cl.2)', confidence: 'verified',
    th: 'ต้องมีด้านหนึ่งด้านใดของที่ดินนั้นยาวไม่น้อยกว่า 12.00 เมตร ติดถนนสาธารณะที่มีเขตทางกว้างไม่น้อยกว่า 10.00 เมตร … มากกว่า 30,000 ตารางเมตร … ไม่น้อยกว่า 18.00 เมตร',
    note: 'High-rise (≥23 m to roof deck) or extra-large (≥10,000 m² total or on one floor, MR33 cl.1): one side ≥12 m long on a public road with right-of-way ≥10 m (≥18 m if total floor area >30,000 m²), and that road must stay that wide until it joins another such road.',
  },
  hrSetback: {
    doc: 'MR50', clause: 'cl.7 (replaces MR33 cl.3–4)', confidence: 'verified',
    th: 'ส่วนที่เป็นขอบเขตนอกสุดของอาคารสูงหรืออาคารขนาดใหญ่พิเศษ ไม่ว่าจะอยู่ในระดับเหนือพื้นดินหรือต่ำกว่าระดับพื้นดินต้องห่างจากเขตที่ดินของผู้อื่นหรือถนนสาธารณะไม่น้อยกว่า 6.00 เมตร',
    note: 'Outermost edge, above or below ground, ≥6 m from neighbouring land and from the public road; plus a 6 m clear fire-engine route around the building (cl.3).',
  },
  hrOpen: {
    doc: 'MR50', clause: 'cl.7 (replaces MR33 cl.6(1))', confidence: 'verified',
    th: 'อาคารที่อยู่อาศัยต้องมีที่ว่างไม่น้อยกว่าร้อยละ 30 ของพื้นที่ดินที่ใช้เป็นที่ตั้งอาคาร',
    note: 'Residential high-rise / extra-large: open space ≥30% of the site area. (MR33 also caps FAR at 10:1; ย.9\'s 7:1 is stricter.)',
  },
  parking: {
    doc: 'MR7', clause: 'as am. MR41', confidence: 'secondary',
    note: 'Bangkok condo: 1 stall per unit ≥60 m², or 1 per 120 m² floor area for large buildings (>2,000 m²); higher governs. Stall 2.4 × 5.0 m.',
  },
  eia: {
    doc: 'EIA', clause: 'condominium ≥80 units or ≥4,000 m²', confidence: 'secondary',
  },
  bmaClear: {
    doc: 'BMA2544', clause: 'cl.52', confidence: 'secondary',
    note: 'Buildings >15 m: ≥2 m clear around the building.',
  },
} satisfies Record<string, Citation>;

export type CiteKey = keyof typeof CITE;

export const ASSUMPTIONS = [
  'Plot boundary on the road side is the road\'s right-of-way line (no planned widening).',
  'Parking floor area counts toward FAR (conservative; exclusions not verified).',
  'No FAR bonuses applied (cl.51–57 bonuses up to +20% are listed, not modelled).',
  'Floor-to-floor 3.0 m, ground floor 4.5 m (condo); efficiency 65%; average unit 35 m².',
  'Parking needs ~30 m² of floor per stall including aisles.',
  'Zone is chosen by the user; no official vector zoning map is published.',
  'Side walls have windows (MR55 cl.50 distances); blind party walls could sit closer.',
  'The fronting road keeps its right-of-way until it meets another road of that width (MR33 access rule).',
];

// ---------- derived rule functions ----------

export type HeightClass = 'low' | 'mid' | 'high'; // ≤9 m, 9–23 m, ≥23 m

export const HIGH_RISE_M = 23;
export const EXTRA_LARGE_M2 = 10000;

/** Setback from plot's road edge (m), MR55 cl.41 (+ MR33 6 m for high-rise). */
export function roadSetback(W: number, height: number, isSmallHouse: boolean): number {
  let s: number;
  if (isSmallHouse && height <= 8) {
    s = W < 6 ? Math.max(0, 3 - W / 2) : 0;
  } else if (W < 10) s = Math.max(0, 6 - W / 2);
  else if (W <= 20) s = W / 10;
  else s = 2;
  if (height >= HIGH_RISE_M) s = Math.max(s, 6);
  return s;
}

export function roadSetbackRuleText(W: number, height: number, isSmallHouse: boolean): string {
  if (isSmallHouse && height <= 8) return W < 6 ? `3 m from centreline of a ${W} m road` : 'no road setback for ≤2-storey house on ≥6 m road';
  const base = W < 10 ? `6 m from centreline (road ${W} m)` : W <= 20 ? `W/10 = ${(W / 10).toFixed(1)} m` : '2 m (road >20 m)';
  return height >= HIGH_RISE_M ? `max(${base}, 6 m high-rise)` : base;
}

/** Setback from non-road boundaries (m) for walls with openings. */
export function sideSetback(height: number, totalFloor: number): number {
  if (height >= HIGH_RISE_M || totalFloor >= EXTRA_LARGE_M2) return 6;
  if (height > 9) return 3;
  return 2;
}

export function maxHeightAt(W: number, d: number): number {
  return 2 * (W + d);
}

export function parkingRequired(gfa: number, units: number, avgUnit: number): number {
  const byUnits = avgUnit >= 60 ? units : 0;
  const byArea = gfa > 2000 ? Math.ceil(gfa / 120) : 0;
  return Math.max(byUnits, byArea);
}
